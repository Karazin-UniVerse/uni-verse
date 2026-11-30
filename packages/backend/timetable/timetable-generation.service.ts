import crypto from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  Prisma,
  TimetableStatus,
  type SemesterCalendar,
  type TeachingType,
} from '@universe/database';
import {
  ACADEMIC_HOURS_PER_PAIR,
  MAX_SOLVER_CANDIDATES,
  MAX_SOLVER_TIMEOUT_MS,
  TIMETABLE_WEEKDAY,
} from '@universe/core/constants/timetable';
import type {
  AdjustDraftSlotResponse,
  GeneratedCandidateSummary,
  GenerateTimetableDraftResult,
  ScheduledEvent,
  SemesterCalendarConfig,
  TeachingDemand,
  TimetableCandidate,
  TimetableDemandDeficit,
  TimetableVersionResponse,
} from '@universe/core/types/timetable';
import {
  getPairsFromAcademicHours,
  getSemesterEndMs,
  moveWithinTeachingWeek,
} from '@universe/core/utils/timetable-calendar';
import {
  checkTimetableConflicts,
  getPrecedenceConflicts,
} from '@universe/core/utils/timetable-conflicts';
import { PRISMA_ERROR_CODE } from '../constants/prisma';
import { PrismaService } from '../prisma/prisma.service';
import { getPrismaErrorCode } from '../utils/prisma-error';
import type { AdjustDraftSlotDto, GenerateTimetableDto } from './dto';
import {
  buildGroupIds,
  dateWindowWhere,
  EVENT_ASSIGNMENT_INCLUDE,
  loadConfirmedUnavailability,
  parseAutomaticMakeupDays,
  parseMakeupSaturdayDates,
  parseMakeupSaturdays,
  TEACHER_SAFE_SELECT,
  toIsoDateString,
  toScheduledEvent,
} from './timetable.helpers';
import { TimetableSolverService } from './timetable-solver';
import {
  lockTimetableWrites,
  runSerializableTransaction,
} from './timetable-write-lock';

export const MAX_SOLVER_DEMANDS = 200;

const SLOT_PREFERENCE_SELECT = {
  teacherId: true,
  semesterCalendarId: true,
  weekday: true,
  pair: true,
  preference: true,
} as const;

type EventWithCalendarAndAssignment = Prisma.TimetableEventGetPayload<{
  include: typeof EVENT_ASSIGNMENT_INCLUDE & {
    timetableVersion: { include: { semesterCalendar: true } };
  };
}>;

type DraftEventWithAssignment = Prisma.TimetableEventGetPayload<{
  include: typeof EVENT_ASSIGNMENT_INCLUDE;
}>;

function mapPublishedEventsToScheduled(
  records: EventWithCalendarAndAssignment[],
  fallbackCalendar?: SemesterCalendar | null,
): ScheduledEvent[] {
  const makeupDatesByVersion = new Map<string, Set<string>>();

  return records.map((event) => {
    let makeupDates = makeupDatesByVersion.get(event.timetableVersionId);

    if (!makeupDates) {
      makeupDates = parseMakeupSaturdayDates(
        event.timetableVersion?.semesterCalendar ?? fallbackCalendar,
        event.timetableVersion?.automaticMakeupDates,
      );
      makeupDatesByVersion.set(event.timetableVersionId, makeupDates);
    }

    return toScheduledEvent(event, makeupDates);
  });
}

function buildSortedDemands(
  assignments: Array<
    Prisma.TeachingAssignmentGetPayload<{
      include: {
        teacher: { select: typeof TEACHER_SAFE_SELECT };
        group: true;
        subgroup: true;
        stream: { include: { groups: true } };
      };
    }>
  >,
  studySemester: number | null,
): TeachingDemand[] {
  return assignments
    .map((assignment) => ({
      id: assignment.id,
      disciplineTitle: assignment.disciplineTitle,
      teachingType: assignment.teachingType,
      teacherId: assignment.teacherId ?? undefined,
      groupIds: buildGroupIds(assignment),
      academicHours: assignment.academicHours,
      subgroupId: assignment.subgroupId ?? undefined,
      streamId: assignment.streamId ?? undefined,
      isSaturdayOnly: assignment.isSaturdayOnly,
      hasLateSlotAuthorization: assignment.hasLateSlotAuthorization,
      studySemester: studySemester ?? undefined,
    }))
    .sort((first, second) => {
      const firstIsLecture = first.teachingType === 'LECTURE';
      const secondIsLecture = second.teachingType === 'LECTURE';

      if (firstIsLecture !== secondIsLecture) {
        return firstIsLecture ? -1 : 1;
      }

      return first.disciplineTitle.localeCompare(second.disciplineTitle);
    });
}

function validateGenerateOptions(options?: GenerateTimetableDto): void {
  if (
    options?.maxCandidates !== undefined &&
    (!Number.isInteger(options.maxCandidates) ||
      options.maxCandidates < 1 ||
      options.maxCandidates > MAX_SOLVER_CANDIDATES)
  ) {
    throw new BadRequestException(
      `maxCandidates must be between 1 and ${MAX_SOLVER_CANDIDATES}`,
    );
  }

  if (
    options?.timeoutMs !== undefined &&
    (!Number.isInteger(options.timeoutMs) ||
      options.timeoutMs < 1 ||
      options.timeoutMs > MAX_SOLVER_TIMEOUT_MS)
  ) {
    throw new BadRequestException(
      `timeoutMs must be between 1 and ${MAX_SOLVER_TIMEOUT_MS}`,
    );
  }
}

async function assertWorkloadComplete({
  tx,
  activeEvents,
  planIds,
}: {
  tx: Prisma.TransactionClient;
  activeEvents: DraftEventWithAssignment[];
  planIds: string[];
}): Promise<void> {
  const planAssignments =
    planIds.length > 0
      ? await tx.teachingAssignment.findMany({
          where: { curriculumPlanId: { in: planIds }, deletedAt: null },
        })
      : [];
  const assignmentRecords = new Map<
    string,
    { id: string; academicHours?: number }
  >();

  for (const assignment of planAssignments) {
    assignmentRecords.set(assignment.id, assignment);
  }

  for (const event of activeEvents) {
    if (
      event.teachingAssignment &&
      !assignmentRecords.has(event.teachingAssignmentId)
    ) {
      assignmentRecords.set(event.teachingAssignmentId, {
        id: event.teachingAssignmentId,
        academicHours: event.teachingAssignment.academicHours,
      });
    }
  }

  const deficits: TimetableDemandDeficit[] = [];

  for (const [assignmentId, assignment] of assignmentRecords) {
    if (assignment.academicHours === undefined) {
      continue;
    }

    const pairsResult = getPairsFromAcademicHours(assignment.academicHours);
    const requiredPairs = pairsResult.ok
      ? pairsResult.pairs
      : Math.ceil(assignment.academicHours / ACADEMIC_HOURS_PER_PAIR);
    const scheduledPairs = activeEvents
      .filter((event) => event.teachingAssignmentId === assignmentId)
      .reduce((sum, event) => sum + (event.pairSpan ?? 1), 0);

    if (scheduledPairs !== requiredPairs) {
      deficits.push({
        demandId: assignmentId,
        required: requiredPairs,
        scheduled: scheduledPairs,
      });
    }
  }

  if (deficits.length > 0) {
    throw new ConflictException({
      message:
        'Timetable version has incomplete workload and cannot be published',
      deficits,
    });
  }
}

function assertCalendarAndCompensationValid({
  calendar,
  activeEvents,
  automaticMakeupDates,
  automaticMakeupDaysRaw,
}: {
  calendar: SemesterCalendar | null;
  activeEvents: DraftEventWithAssignment[];
  automaticMakeupDates: string[];
  automaticMakeupDaysRaw: Prisma.JsonValue;
}): void {
  if (calendar) {
    const start = calendar.startDate.getTime();
    const end = getSemesterEndMs(start, calendar.teachingWeeks);
    const outOfCalendar = activeEvents.some(
      (event) =>
        event.date.getTime() < start ||
        event.date.getTime() >= end ||
        calendar.excludedDates.includes(toIsoDateString(event.date)),
    );

    if (outOfCalendar) {
      throw new ConflictException(
        'Calendar changed; regenerate the draft before publishing',
      );
    }
  }

  const automaticMakeupDays = parseAutomaticMakeupDays(automaticMakeupDaysRaw);

  if (automaticMakeupDays.length === 0) {
    return;
  }

  const mappedDates = new Set(automaticMakeupDays.map((entry) => entry.date));
  const authorizedDates = new Set(automaticMakeupDates);
  const mismatch =
    mappedDates.size !== authorizedDates.size ||
    [...mappedDates].some((date) => !authorizedDates.has(date)) ||
    automaticMakeupDays.some(
      (entry) =>
        !activeEvents.some(
          (event) => toIsoDateString(event.date) === entry.date,
        ),
    );

  if (mismatch) {
    throw new ConflictException(
      'Source-day compensation dates do not match the saved timetable',
    );
  }
}

@Injectable()
export class TimetableGenerationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly solverService: TimetableSolverService,
  ) {}

  async generateTimetableDraft(
    planId: string,
    options: GenerateTimetableDto,
    userId: string,
  ): Promise<GenerateTimetableDraftResult> {
    if (!userId) {
      throw new ForbiddenException('Authenticated user required');
    }

    validateGenerateOptions(options);

    const plan = await this.prisma.curriculumPlan.findUnique({
      where: { id: planId },
      include: {
        teachingAssignments: {
          where: { deletedAt: null },
          include: {
            teacher: { select: TEACHER_SAFE_SELECT },
            group: true,
            subgroup: true,
            stream: { include: { groups: true } },
          },
        },
      },
    });

    if (!plan) {
      throw new NotFoundException(
        `Curriculum plan with ID '${planId}' not found`,
      );
    }

    if (plan.isArchived) {
      throw new ConflictException(
        'Cannot generate timetable for an archived curriculum plan',
      );
    }

    const calendar = await this.prisma.semesterCalendar.findUnique({
      where: {
        academicYear_semester: {
          academicYear: plan.academicYear,
          semester: plan.semester,
        },
      },
    });

    if (!calendar) {
      throw new NotFoundException(
        `Semester calendar not found for academic year '${plan.academicYear}' and semester ${plan.semester}`,
      );
    }

    const assignments = plan.teachingAssignments;

    if (assignments.length > MAX_SOLVER_DEMANDS) {
      throw new BadRequestException(
        `Curriculum plan exceeds the maximum allowed demands (${MAX_SOLVER_DEMANDS})`,
      );
    }

    const endDate = new Date(
      getSemesterEndMs(calendar.startDate.getTime(), calendar.teachingWeeks),
    );
    const dateWindow = dateWindowWhere(calendar.startDate, endDate);
    const unavailabilityList = await loadConfirmedUnavailability(
      this.prisma,
      dateWindow,
    );
    const publishedEventsRecords = await this.prisma.timetableEvent.findMany({
      where: {
        isCancelled: false,
        date: dateWindow,
        timetableVersion: { status: TimetableStatus.PUBLISHED },
        NOT: {
          timetableVersion: { semesterCalendarId: calendar.id },
          teachingAssignment: { curriculumPlanId: planId },
        },
      },
      include: {
        timetableVersion: { include: { semesterCalendar: true } },
        ...EVENT_ASSIGNMENT_INCLUDE,
      },
    });
    const fixedEvents = mapPublishedEventsToScheduled(
      publishedEventsRecords,
      calendar,
    );
    const demands = buildSortedDemands(assignments, plan.studySemester);
    const calendarConfig: SemesterCalendarConfig = {
      startDate: toIsoDateString(calendar.startDate),
      teachingWeeks: calendar.teachingWeeks,
      excludedDates: calendar.excludedDates,
      makeupSaturdays: parseMakeupSaturdays(calendar),
    };
    const teacherIds = [
      ...new Set(
        demands.flatMap((demand) =>
          demand.teacherId ? [demand.teacherId] : [],
        ),
      ),
    ];
    const preferences =
      teacherIds.length > 0
        ? await this.prisma.teacherSlotPreference.findMany({
            where: {
              semesterCalendarId: calendar.id,
              teacherId: { in: teacherIds },
            },
            select: SLOT_PREFERENCE_SELECT,
          })
        : [];
    const result = await this.solverService.run(
      {
        preferences,
        demands,
        calendar: calendarConfig,
        unavailability: unavailabilityList,
        fixedEvents,
        options: {
          maxCandidates: options?.maxCandidates,
          timeoutMs: options?.timeoutMs,
        },
      },
      options?.compactSaturdays ?? false,
    );

    if (!result.ok) {
      throw new BadRequestException(
        `Failed to generate timetable draft: ${result.error}`,
      );
    }

    const assignmentMap = new Map(
      assignments.map((assignment) => [assignment.id, assignment]),
    );
    const generationId = crypto.randomUUID();
    const versionIds: string[] = [];
    const candidateSummaries: GeneratedCandidateSummary[] = [];
    const persistedCandidates: TimetableCandidate[] = [];

    await runSerializableTransaction(
      this.prisma,
      async (tx) => {
        await lockTimetableWrites(tx, `plan:${planId}`);

        // Older drafts of this plan are replaced by the new ones; published versions stay.
        await tx.timetableVersion.deleteMany({
          where: {
            status: TimetableStatus.DRAFT,
            semesterCalendarId: calendar.id,
            events: {
              some: { teachingAssignment: { curriculumPlanId: planId } },
            },
          },
        });

        for (const [candidateIndex, candidate] of result.candidates.entries()) {
          const version = await tx.timetableVersion.create({
            data: {
              semesterCalendarId: calendar.id,
              status: TimetableStatus.DRAFT,
              candidateIndex,
              generationId,
              automaticMakeupDates: candidate.automaticMakeupDates ?? [],
              automaticMakeupDays: candidate.automaticMakeupDays ?? [],
              createdById: userId,
            },
          });

          const eventsCreate = candidate.events.map((event) => {
            const assignment = assignmentMap.get(event.teachingAssignmentId);

            return {
              timetableVersionId: version.id,
              teachingAssignmentId: event.teachingAssignmentId,
              stableKey: `${event.teachingAssignmentId}:${event.date}:${event.pair}`,
              date: new Date(event.date),
              pair: event.pair,
              pairSpan: event.pairSpan ?? 1,
              meetingUrlOverride: null,
              disciplineTitleSnapshot:
                assignment?.disciplineTitle ?? event.disciplineTitle,
              teachingTypeSnapshot: (assignment?.teachingType ??
                event.teachingType) as TeachingType,
              teacherIdSnapshot:
                assignment?.teacherId ?? event.teacherId ?? null,
              isCancelled: false,
            };
          });

          if (eventsCreate.length > 0) {
            await tx.timetableEvent.createMany({ data: eventsCreate });
          }

          versionIds.push(version.id);
          candidateSummaries.push({
            versionId: version.id,
            candidateIndex,
            penaltyScore: candidate.penaltyScore,
            eventCount: candidate.events.length,
          });
          persistedCandidates.push({
            ...candidate,
            versionId: version.id,
            candidateIndex,
          });
        }
      },
      {
        conflictMessage:
          'Timetable changed concurrently; retry generating drafts',
        timeout: 15_000,
      },
    );

    return {
      generationId,
      versionId: versionIds[0] ?? '',
      versionIds,
      candidateSummaries,
      candidates: persistedCandidates,
      diagnostics: result.diagnostics,
    };
  }

  async adjustDraftSlot(
    versionId: string,
    dto: AdjustDraftSlotDto,
  ): Promise<AdjustDraftSlotResponse> {
    return runSerializableTransaction(
      this.prisma,
      async (tx) => {
        await lockTimetableWrites(tx);

        const version = await tx.timetableVersion.findUnique({
          where: { id: versionId },
          include: {
            semesterCalendar: true,
            events: { include: EVENT_ASSIGNMENT_INCLUDE },
          },
        });

        if (!version) {
          throw new NotFoundException('Timetable version not found');
        }

        if (version.status !== TimetableStatus.DRAFT) {
          throw new BadRequestException(
            'Only draft timetable slots can be adjusted',
          );
        }

        const matchingEvents = version.events.filter(
          (event) =>
            !event.isCancelled &&
            event.teachingAssignmentId === dto.teachingAssignmentId &&
            event.date.getUTCDay() === dto.fromWeekday &&
            event.pair === dto.fromPair,
        );

        if (matchingEvents.length === 0) {
          throw new NotFoundException('Draft timetable slot not found');
        }

        if (
          matchingEvents.some(
            (event) => event.teachingAssignment?.deletedAt !== null,
          )
        ) {
          throw new ConflictException(
            'Draft contains an archived assignment; regenerate before adjusting',
          );
        }

        if (
          dto.toWeekday !== TIMETABLE_WEEKDAY.SATURDAY &&
          matchingEvents.some(
            (event) => event.teachingAssignment?.isSaturdayOnly,
          )
        ) {
          throw new BadRequestException(
            'Saturday-only assignments must remain on Saturday',
          );
        }

        const mappedDates = new Set(
          parseAutomaticMakeupDays(version.automaticMakeupDays).map(
            (entry) => entry.date,
          ),
        );

        if (
          version.events.some(
            (event) =>
              !event.isCancelled &&
              event.teachingAssignmentId === dto.teachingAssignmentId &&
              mappedDates.has(toIsoDateString(event.date)),
          )
        ) {
          throw new ConflictException('SOURCE_DAY_REGENERATION_REQUIRED');
        }

        const changes = new Map(
          matchingEvents.map((event) => {
            const date = new Date(
              moveWithinTeachingWeek(
                version.semesterCalendar.startDate.getTime(),
                event.date.getTime(),
                dto.toWeekday,
              ),
            );

            if (
              version.semesterCalendar.excludedDates.includes(
                toIsoDateString(date),
              )
            ) {
              throw new ConflictException(
                'Target date is excluded from the semester calendar',
              );
            }

            return [
              event.id,
              {
                date,
                pair: dto.toPair,
                stableKey: `${event.teachingAssignmentId}:${toIsoDateString(date)}:${dto.toPair}`,
              },
            ];
          }),
        );
        const projected = version.events.map((event) => ({
          ...event,
          ...changes.get(event.id),
        }));
        const makeupDates = parseMakeupSaturdayDates(
          version.semesterCalendar,
          version.automaticMakeupDates,
        );
        const endDate = new Date(
          getSemesterEndMs(
            version.semesterCalendar.startDate.getTime(),
            version.semesterCalendar.teachingWeeks,
          ),
        );
        const dateWindow = dateWindowWhere(
          version.semesterCalendar.startDate,
          endDate,
        );
        const unavailability = await loadConfirmedUnavailability(
          tx,
          dateWindow,
        );
        const otherPublishedRecords = await tx.timetableEvent.findMany({
          where: {
            isCancelled: false,
            timetableVersionId: { not: versionId },
            date: dateWindow,
            timetableVersion: { status: TimetableStatus.PUBLISHED },
          },
          include: {
            timetableVersion: { include: { semesterCalendar: true } },
            ...EVENT_ASSIGNMENT_INCLUDE,
          },
        });
        const externalPublished = mapPublishedEventsToScheduled(
          otherPublishedRecords,
          version.semesterCalendar,
        );
        const activeProjected = projected.filter((event) => !event.isCancelled);
        const draftScheduled = activeProjected.map((event) =>
          toScheduledEvent(event, makeupDates),
        );
        const report = checkTimetableConflicts({
          events: [...externalPublished, ...draftScheduled],
          unavailability,
          fixedEventIds: new Set(externalPublished.map((event) => event.id)),
        });
        const precedence = getPrecedenceConflicts(
          report,
          new Set(activeProjected.map((event) => event.id)),
        );

        if (!report.isValid || precedence.length > 0) {
          throw new ConflictException({
            message: 'Adjusting slot creates conflicts',
            conflicts: report.hardConflicts,
            precedence,
          });
        }

        try {
          await Promise.all(
            [...changes.entries()].map(([id, data]) =>
              tx.timetableEvent.update({ where: { id }, data }),
            ),
          );
        } catch (error) {
          if (
            getPrismaErrorCode(error) === PRISMA_ERROR_CODE.RECORD_NOT_FOUND
          ) {
            throw new ConflictException(
              'Draft slot changed concurrently; retry adjusting',
            );
          }

          throw error;
        }

        return {
          id: version.id,
          status: version.status,
          events: projected.map((event) =>
            toScheduledEvent(event, makeupDates),
          ),
          penaltyScore: report.totalPenaltyScore,
        };
      },
      {
        conflictMessage: 'Timetable changed concurrently; retry adjusting slot',
      },
    );
  }

  async publishTimetableVersion(
    versionId: string,
  ): Promise<TimetableVersionResponse> {
    return runSerializableTransaction(
      this.prisma,
      async (tx) => {
        await lockTimetableWrites(tx);

        const version = await tx.timetableVersion.findUnique({
          where: { id: versionId },
          include: {
            semesterCalendar: true,
            events: { include: EVENT_ASSIGNMENT_INCLUDE },
          },
        });

        if (!version) {
          throw new NotFoundException(
            `Timetable version with ID '${versionId}' not found`,
          );
        }

        if (version.status !== TimetableStatus.DRAFT) {
          throw new ConflictException(
            `Timetable version '${versionId}' is already ${version.status}`,
          );
        }

        const activeEvents = version.events.filter(
          (event) => !event.isCancelled,
        );

        if (activeEvents.length === 0) {
          throw new ConflictException(
            'Cannot publish an empty timetable version',
          );
        }

        if (activeEvents.some((event) => event.teachingAssignment?.deletedAt)) {
          throw new ConflictException(
            'Draft contains an archived assignment; regenerate before publishing',
          );
        }

        const planIds = [
          ...new Set(
            activeEvents
              .map((event) => event.teachingAssignment?.curriculumPlanId)
              .filter((id): id is string => Boolean(id)),
          ),
        ];

        await assertWorkloadComplete({ tx, activeEvents, planIds });

        const calendar =
          version.semesterCalendar ??
          (version.semesterCalendarId
            ? await tx.semesterCalendar.findUnique({
                where: { id: version.semesterCalendarId },
              })
            : null);

        assertCalendarAndCompensationValid({
          calendar,
          activeEvents,
          automaticMakeupDates: version.automaticMakeupDates,
          automaticMakeupDaysRaw: version.automaticMakeupDays,
        });

        const dateWindow = calendar
          ? dateWindowWhere(
              calendar.startDate,
              new Date(
                getSemesterEndMs(
                  calendar.startDate.getTime(),
                  calendar.teachingWeeks,
                ),
              ),
            )
          : undefined;
        const unavailabilityList = await loadConfirmedUnavailability(
          tx,
          dateWindow,
        );
        const makeupDates = parseMakeupSaturdayDates(
          calendar,
          version.automaticMakeupDates,
        );
        const otherPublishedWhere = this.buildOtherPublishedWhere({
          versionId,
          semesterCalendarId: version.semesterCalendarId,
          planIds,
          dateWindow,
        });
        const otherPublishedEventsRecords = await tx.timetableEvent.findMany({
          where: otherPublishedWhere,
          include: {
            timetableVersion: { include: { semesterCalendar: true } },
            ...EVENT_ASSIGNMENT_INCLUDE,
          },
        });
        const scheduledEvents: ScheduledEvent[] = [
          ...mapPublishedEventsToScheduled(
            otherPublishedEventsRecords,
            calendar,
          ),
          ...activeEvents.map((event) => toScheduledEvent(event, makeupDates)),
        ];
        const conflictReport = checkTimetableConflicts({
          events: scheduledEvents,
          unavailability: unavailabilityList,
          fixedEventIds: new Set(
            otherPublishedEventsRecords.map((event) => event.id),
          ),
        });
        const precedence = getPrecedenceConflicts(
          conflictReport,
          new Set(activeEvents.map((event) => event.id)),
        );

        if (!conflictReport.isValid || precedence.length > 0) {
          throw new ConflictException({
            message: 'Timetable version has conflicts and cannot be published',
            conflicts: conflictReport.hardConflicts,
            precedence,
          });
        }

        await this.archivePreviouslyPublishedVersions({
          tx,
          versionId,
          semesterCalendarId: version.semesterCalendarId,
          planIds,
        });

        try {
          const published = await tx.timetableVersion.update({
            where: { id: versionId, status: TimetableStatus.DRAFT },
            data: {
              status: TimetableStatus.PUBLISHED,
              publishedAt: new Date(),
            },
            include: { events: { include: EVENT_ASSIGNMENT_INCLUDE } },
          });
          const eventsById = new Map(
            version.events.map((event) => [event.id, event]),
          );

          return {
            id: published.id,
            curriculumPlanId: planIds[0] ?? '',
            status: published.status,
            versionNumber: published.candidateIndex ?? 1,
            events: published.events.map((event) => {
              const enriched =
                event.teachingAssignment !== undefined
                  ? event
                  : {
                      ...event,
                      teachingAssignment: eventsById.get(event.id)
                        ?.teachingAssignment,
                    };

              return toScheduledEvent(enriched, makeupDates);
            }),
          };
        } catch (error) {
          if (
            getPrismaErrorCode(error) === PRISMA_ERROR_CODE.RECORD_NOT_FOUND
          ) {
            throw new ConflictException(
              `Timetable version '${versionId}' could not be published because it is no longer a draft`,
            );
          }

          throw error;
        }
      },
      { conflictMessage: 'Timetable changed concurrently; retry publishing' },
    );
  }

  private buildOtherPublishedWhere({
    versionId,
    semesterCalendarId,
    planIds,
    dateWindow,
  }: {
    versionId: string;
    semesterCalendarId: string | null;
    planIds: string[];
    dateWindow?: { gte: Date; lt: Date };
  }): Prisma.TimetableEventWhereInput {
    const where: Prisma.TimetableEventWhereInput = {
      isCancelled: false,
      timetableVersionId: { not: versionId },
      timetableVersion: { status: TimetableStatus.PUBLISHED },
      ...(dateWindow ? { date: dateWindow } : {}),
    };

    if (semesterCalendarId && planIds.length > 0) {
      where.NOT = {
        timetableVersion: { semesterCalendarId },
        teachingAssignment: { curriculumPlanId: { in: planIds } },
      };
    } else if (semesterCalendarId) {
      where.timetableVersion = {
        status: TimetableStatus.PUBLISHED,
        semesterCalendarId: { not: semesterCalendarId },
      };
    }

    return where;
  }

  private async archivePreviouslyPublishedVersions({
    tx,
    versionId,
    semesterCalendarId,
    planIds,
  }: {
    tx: Prisma.TransactionClient;
    versionId: string;
    semesterCalendarId: string | null;
    planIds: string[];
  }): Promise<void> {
    if (!semesterCalendarId) {
      return;
    }

    await tx.timetableVersion.updateMany({
      where: {
        semesterCalendarId,
        status: TimetableStatus.PUBLISHED,
        id: { not: versionId },
        ...(planIds.length > 0
          ? {
              events: {
                some: {
                  teachingAssignment: {
                    curriculumPlanId:
                      planIds.length === 1 ? planIds[0] : { in: planIds },
                  },
                },
              },
            }
          : {}),
      },
      data: { status: TimetableStatus.ARCHIVED },
    });
  }
}
