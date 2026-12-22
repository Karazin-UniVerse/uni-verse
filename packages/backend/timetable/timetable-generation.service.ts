import crypto from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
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
  ADJUST_SLOT_ERROR,
  TIMETABLE_WEEKDAY,
} from '@universe/core/constants/timetable';
import type {
  AdjustDraftSlotResponse,
  ConflictReport,
  GenerateTimetableDraftResult,
  ScheduledEvent,
  SemesterCalendarConfig,
  TeachingDemand,
  TimetableDemandDeficit,
  TimetableVersionResponse,
} from '@universe/core/types/timetable';
import {
  getPairsFromAcademicHours,
  getSemesterEndMs,
  moveWithinTeachingWeek,
} from '@universe/core/utils/timetable/calendar';
import {
  checkTimetableConflicts,
  getPrecedenceConflicts,
} from '@universe/core/utils/timetable/conflicts';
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
  SLOT_PREFERENCE_SELECT,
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

type EventWithCalendarAndAssignment = Prisma.TimetableEventGetPayload<{
  include: typeof EVENT_ASSIGNMENT_INCLUDE & {
    timetableVersion: { include: { semesterCalendar: true } };
  };
}>;

type DraftEventWithAssignment = Prisma.TimetableEventGetPayload<{
  include: typeof EVENT_ASSIGNMENT_INCLUDE;
}>;

type DraftVersionWithEvents = Prisma.TimetableVersionGetPayload<{
  include: {
    semesterCalendar: true;
    events: { include: typeof EVENT_ASSIGNMENT_INCLUDE };
  };
}>;

type SlotChange = { date: Date; pair: number };

type DateWindow = { gte: Date; lt: Date };

function getSemesterDateWindow(calendar: SemesterCalendar): DateWindow {
  return dateWindowWhere(
    calendar.startDate,
    new Date(
      getSemesterEndMs(calendar.startDate.getTime(), calendar.teachingWeeks),
    ),
  );
}

function collectPlanIds(events: DraftEventWithAssignment[]): string[] {
  return [
    ...new Set(
      events.map((event) => event.teachingAssignment.curriculumPlanId),
    ),
  ];
}

function isOutsideCalendar(calendar: SemesterCalendar, date: Date): boolean {
  const { gte, lt } = getSemesterDateWindow(calendar);

  return (
    date < gte ||
    date >= lt ||
    calendar.excludedDates.includes(toIsoDateString(date))
  );
}

// An assignment can move to a plan of another semester while its draft keeps the old calendar.
function assertPlansMatchCalendar(
  calendar: SemesterCalendar,
  events: DraftEventWithAssignment[],
): void {
  const hasMismatch = events.some(({ teachingAssignment }) => {
    const { academicYear, semester } = teachingAssignment.curriculumPlan;

    return (
      academicYear !== calendar.academicYear || semester !== calendar.semester
    );
  });

  if (hasMismatch) {
    throw new ConflictException(
      'Assignment semester changed; regenerate the draft',
    );
  }
}

function findAdjustableEvents(
  version: DraftVersionWithEvents,
  dto: AdjustDraftSlotDto,
): DraftEventWithAssignment[] {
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
    matchingEvents.some((event) => event.teachingAssignment.deletedAt !== null)
  ) {
    throw new ConflictException(
      'Draft contains an archived assignment; regenerate before adjusting',
    );
  }

  if (
    dto.toWeekday !== TIMETABLE_WEEKDAY.SATURDAY &&
    matchingEvents.some((event) => event.teachingAssignment.isSaturdayOnly)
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
    throw new ConflictException(
      ADJUST_SLOT_ERROR.SOURCE_DAY_REGENERATION_REQUIRED,
    );
  }

  return matchingEvents;
}

function buildSlotChanges(
  calendar: SemesterCalendar,
  matchingEvents: DraftEventWithAssignment[],
  dto: AdjustDraftSlotDto,
): Map<string, SlotChange> {
  return new Map(
    matchingEvents.map((event) => {
      const date = new Date(
        moveWithinTeachingWeek(
          calendar.startDate.getTime(),
          event.date.getTime(),
          dto.toWeekday,
        ),
      );

      if (isOutsideCalendar(calendar, date)) {
        throw new ConflictException(
          'Target date is outside or excluded from the semester calendar',
        );
      }

      return [event.id, { date, pair: dto.toPair }];
    }),
  );
}

function getPublishableEvents(
  version: DraftVersionWithEvents,
  versionId: string,
): DraftEventWithAssignment[] {
  if (version.status !== TimetableStatus.DRAFT) {
    throw new ConflictException(
      `Timetable version '${versionId}' is already ${version.status}`,
    );
  }

  const activeEvents = version.events.filter((event) => !event.isCancelled);

  if (activeEvents.length === 0) {
    throw new ConflictException('Cannot publish an empty timetable version');
  }

  if (activeEvents.some((event) => event.teachingAssignment.deletedAt)) {
    throw new ConflictException(
      'Draft contains an archived assignment; regenerate before publishing',
    );
  }

  return activeEvents;
}

function mapPublishedEventsToScheduled(
  records: EventWithCalendarAndAssignment[],
  fallbackCalendar?: SemesterCalendar,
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

function haveAssignmentsChanged(
  snapshot: Array<{ id: string; updatedAt: Date }>,
  current: Array<{ id: string; updatedAt: Date }>,
): boolean {
  const snapshotTimes = new Map(
    snapshot.map((assignment) => [
      assignment.id,
      assignment.updatedAt.getTime(),
    ]),
  );

  return (
    current.length !== snapshot.length ||
    current.some(
      (assignment) =>
        snapshotTimes.get(assignment.id) !== assignment.updatedAt.getTime(),
    )
  );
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

async function assertWorkloadComplete({
  tx,
  activeEvents,
  planIds,
}: {
  tx: Prisma.TransactionClient;
  activeEvents: DraftEventWithAssignment[];
  planIds: string[];
}): Promise<void> {
  const planAssignments = await tx.teachingAssignment.findMany({
    where: { curriculumPlanId: { in: planIds }, deletedAt: null },
  });
  const assignmentRecords = new Map<
    string,
    { id: string; academicHours?: number }
  >();

  for (const assignment of planAssignments) {
    assignmentRecords.set(assignment.id, assignment);
  }

  for (const event of activeEvents) {
    if (!assignmentRecords.has(event.teachingAssignmentId)) {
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
  calendar: SemesterCalendar;
  activeEvents: DraftEventWithAssignment[];
  automaticMakeupDates: string[];
  automaticMakeupDaysRaw: Prisma.JsonValue;
}): void {
  const outOfCalendar = activeEvents.some((event) =>
    isOutsideCalendar(calendar, event.date),
  );

  if (outOfCalendar) {
    throw new ConflictException(
      'Calendar changed; regenerate the draft before publishing',
    );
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

    if (assignments.length === 0) {
      throw new BadRequestException(
        'Curriculum plan has no teaching assignments to schedule',
      );
    }

    if (assignments.length > MAX_SOLVER_DEMANDS) {
      throw new BadRequestException(
        `Curriculum plan exceeds the maximum allowed demands (${MAX_SOLVER_DEMANDS})`,
      );
    }

    const dateWindow = getSemesterDateWindow(calendar);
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
    const { versionIds, candidateSummaries, persistedCandidates } =
      await runSerializableTransaction(
        this.prisma,
        async (tx) => {
          await lockTimetableWrites(tx, `plan:${planId}`);

          // The solver ran on a snapshot; an assignment edited meanwhile would be saved stale.
          const currentAssignments = await tx.teachingAssignment.findMany({
            where: { curriculumPlanId: planId, deletedAt: null },
            select: { id: true, updatedAt: true },
          });

          if (haveAssignmentsChanged(assignments, currentAssignments)) {
            throw new ConflictException(
              'Teaching assignments changed during generation; generate the timetable again',
            );
          }

          const currentCalendar = await tx.semesterCalendar.findUnique({
            where: { id: calendar.id },
            select: { updatedAt: true },
          });

          if (
            currentCalendar?.updatedAt.getTime() !==
            calendar.updatedAt.getTime()
          ) {
            throw new ConflictException(
              'Semester calendar changed during generation; generate the timetable again',
            );
          }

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

          const candidateVersions = result.candidates.map(
            (candidate, candidateIndex) => ({
              versionId: crypto.randomUUID(),
              candidate,
              candidateIndex,
            }),
          );

          await tx.timetableVersion.createMany({
            data: candidateVersions.map(
              ({ versionId, candidate, candidateIndex }) => ({
                id: versionId,
                semesterCalendarId: calendar.id,
                status: TimetableStatus.DRAFT,
                candidateIndex,
                generationId,
                automaticMakeupDates: candidate.automaticMakeupDates ?? [],
                automaticMakeupDays: candidate.automaticMakeupDays ?? [],
                createdById: userId,
              }),
            ),
          });

          const eventsCreate = candidateVersions.flatMap(
            ({ versionId, candidate }) =>
              candidate.events.map((event) => {
                const assignment = assignmentMap.get(
                  event.teachingAssignmentId,
                );

                return {
                  timetableVersionId: versionId,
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
              }),
          );

          if (eventsCreate.length > 0) {
            await tx.timetableEvent.createMany({ data: eventsCreate });
          }

          return {
            versionIds: candidateVersions.map(({ versionId }) => versionId),
            candidateSummaries: candidateVersions.map(
              ({ versionId, candidate, candidateIndex }) => ({
                versionId,
                candidateIndex,
                penaltyScore: candidate.penaltyScore,
                eventCount: candidate.events.length,
              }),
            ),
            persistedCandidates: candidateVersions.map(
              ({ versionId, candidate, candidateIndex }) => ({
                ...candidate,
                versionId,
                candidateIndex,
              }),
            ),
          };
        },
        {
          conflictMessage:
            'Timetable changed concurrently; retry generating drafts',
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

        const matchingEvents = findAdjustableEvents(version, dto);
        const changes = buildSlotChanges(
          version.semesterCalendar,
          matchingEvents,
          dto,
        );
        const projected = version.events.map((event) => ({
          ...event,
          ...changes.get(event.id),
        }));
        const makeupDates = parseMakeupSaturdayDates(
          version.semesterCalendar,
          version.automaticMakeupDates,
        );
        const activeProjected = projected.filter((event) => !event.isCancelled);

        assertPlansMatchCalendar(version.semesterCalendar, activeProjected);

        const report = await this.assertNoPublishedConflicts({
          tx,
          versionId,
          semesterCalendarId: version.semesterCalendarId,
          calendar: version.semesterCalendar,
          planIds: collectPlanIds(activeProjected),
          dateWindow: getSemesterDateWindow(version.semesterCalendar),
          draftEvents: activeProjected,
          makeupDates,
          conflictMessage: 'Adjusting slot creates conflicts',
        });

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

        const activeEvents = getPublishableEvents(version, versionId);
        const planIds = collectPlanIds(activeEvents);
        const calendar = version.semesterCalendar;

        assertPlansMatchCalendar(calendar, activeEvents);
        await assertWorkloadComplete({ tx, activeEvents, planIds });

        assertCalendarAndCompensationValid({
          calendar,
          activeEvents,
          automaticMakeupDates: version.automaticMakeupDates,
          automaticMakeupDaysRaw: version.automaticMakeupDays,
        });

        const makeupDates = parseMakeupSaturdayDates(
          calendar,
          version.automaticMakeupDates,
        );

        await this.assertNoPublishedConflicts({
          tx,
          versionId,
          semesterCalendarId: version.semesterCalendarId,
          calendar,
          planIds,
          dateWindow: getSemesterDateWindow(calendar),
          draftEvents: activeEvents,
          makeupDates,
          conflictMessage:
            'Timetable version has conflicts and cannot be published',
        });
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

          return {
            id: published.id,
            curriculumPlanId: planIds[0],
            status: published.status,
            versionNumber: (published.candidateIndex ?? 0) + 1,
            events: published.events.map((event) =>
              toScheduledEvent(event, makeupDates),
            ),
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

  private async assertNoPublishedConflicts({
    tx,
    versionId,
    semesterCalendarId,
    calendar,
    planIds,
    draftEvents,
    makeupDates,
    conflictMessage,
    dateWindow,
  }: {
    tx: Prisma.TransactionClient;
    versionId: string;
    semesterCalendarId: string;
    calendar: SemesterCalendar;
    planIds: string[];
    draftEvents: DraftEventWithAssignment[];
    makeupDates: Set<string>;
    conflictMessage: string;
    dateWindow?: DateWindow;
  }): Promise<ConflictReport> {
    const unavailability = await loadConfirmedUnavailability(tx, dateWindow);
    const otherPublishedRecords = await tx.timetableEvent.findMany({
      where: this.buildOtherPublishedWhere({
        versionId,
        semesterCalendarId,
        planIds,
        dateWindow,
      }),
      include: {
        timetableVersion: { include: { semesterCalendar: true } },
        ...EVENT_ASSIGNMENT_INCLUDE,
      },
    });
    const report = checkTimetableConflicts({
      events: [
        ...mapPublishedEventsToScheduled(otherPublishedRecords, calendar),
        ...draftEvents.map((event) => toScheduledEvent(event, makeupDates)),
      ],
      unavailability,
      fixedEventIds: new Set(otherPublishedRecords.map((event) => event.id)),
    });
    const precedence = getPrecedenceConflicts(
      report,
      new Set(draftEvents.map((event) => event.id)),
    );

    if (!report.isValid || precedence.length > 0) {
      throw new ConflictException({
        message: conflictMessage,
        conflicts: report.hardConflicts,
        precedence,
      });
    }

    return report;
  }

  private buildOtherPublishedWhere({
    versionId,
    semesterCalendarId,
    planIds,
    dateWindow,
  }: {
    versionId: string;
    semesterCalendarId: string;
    planIds: string[];
    dateWindow?: { gte: Date; lt: Date };
  }): Prisma.TimetableEventWhereInput {
    return {
      isCancelled: false,
      timetableVersionId: { not: versionId },
      timetableVersion: { status: TimetableStatus.PUBLISHED },
      ...(dateWindow ? { date: dateWindow } : {}),
      NOT: {
        timetableVersion: { semesterCalendarId },
        teachingAssignment: { curriculumPlanId: { in: planIds } },
      },
    };
  }

  private async archivePreviouslyPublishedVersions({
    tx,
    versionId,
    semesterCalendarId,
    planIds,
  }: {
    tx: Prisma.TransactionClient;
    versionId: string;
    semesterCalendarId: string;
    planIds: string[];
  }): Promise<void> {
    await tx.timetableVersion.updateMany({
      where: {
        semesterCalendarId,
        status: TimetableStatus.PUBLISHED,
        id: { not: versionId },
        events: {
          some: {
            teachingAssignment: { curriculumPlanId: { in: planIds } },
          },
        },
      },
      data: { status: TimetableStatus.ARCHIVED },
    });
  }
}
