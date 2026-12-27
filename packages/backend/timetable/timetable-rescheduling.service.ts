import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, Role, TimetableStatus } from '@universe/database';
import { MS_PER_DAY } from '@universe/core/constants/date';
import {
  MIN_EXAM_FREE_DAYS,
  TIMETABLE_SOFT_PENALTY_CODE,
} from '@universe/core/constants/timetable';
import type {
  ConflictReport,
  ReschedulePreviewResponse,
  RescheduleProposalInput,
  SoftPenalty,
} from '@universe/core/types/timetable';
import { getSemesterEndMs } from '@universe/core/utils/timetable/calendar';
import { checkTimetableConflicts } from '@universe/core/utils/timetable/conflicts';
import { buildRescheduleChanges } from '@universe/core/utils/timetable/rescheduling';
import { PrismaService } from '../prisma/prisma.service';
import {
  dateWindowWhere,
  EVENT_ASSIGNMENT_INCLUDE,
  loadConfirmedUnavailability,
  parseMakeupSaturdayDates,
  parseMakeupSaturdays,
  toIsoDateString,
  toScheduledEvent,
} from './timetable.helpers';
import {
  lockTimetableWrites,
  runSerializableTransaction,
} from './timetable-write-lock';

const EVENT_CONTEXT_INCLUDE = {
  ...EVENT_ASSIGNMENT_INCLUDE,
  timetableVersion: { include: { semesterCalendar: true } },
} as const;

type ReschedulingActorRole = typeof Role.INSTRUCTOR | typeof Role.ADMIN;

type EventContextRecord = Prisma.TimetableEventGetPayload<{
  include: typeof EVENT_CONTEXT_INCLUDE;
}>;

function getExamSpacingWindow(dateMs: number): number[] {
  return Array.from(
    { length: MIN_EXAM_FREE_DAYS * 2 + 1 },
    (_, index) => dateMs + (index - MIN_EXAM_FREE_DAYS) * MS_PER_DAY,
  );
}

function filterPrecedencePenalties(report: ConflictReport): SoftPenalty[] {
  return report.softPenalties.filter(
    (penalty) =>
      penalty.code === TIMETABLE_SOFT_PENALTY_CODE.PRACTICE_BEFORE_LECTURE,
  );
}

@Injectable()
export class TimetableReschedulingService {
  constructor(private readonly prisma: PrismaService) {}

  async reschedule(
    input: RescheduleProposalInput,
    actorId: string,
  ): Promise<ReschedulePreviewResponse> {
    return runSerializableTransaction(
      this.prisma,
      async (tx) => {
        await lockTimetableWrites(tx);

        const proposal = await this.buildProposal({
          tx,
          input,
          actorId,
          actorRole: Role.ADMIN,
        });

        await this.apply({ tx, proposal, actorId, reason: input.reason });

        return proposal;
      },
      {
        conflictMessage: 'Timetable changed concurrently; retry the operation',
      },
    );
  }

  async apply({
    tx,
    proposal,
    actorId,
    reason,
    requestId,
  }: {
    tx: Prisma.TransactionClient;
    proposal: ReschedulePreviewResponse;
    actorId: string;
    reason: string;
    requestId?: string;
  }): Promise<void> {
    await Promise.all(
      proposal.changes.map((change) =>
        tx.timetableEvent.update({
          where: { id: change.eventId },
          data: { date: new Date(change.newDate), pair: change.newPair },
        }),
      ),
    );

    await tx.timetableRescheduleAudit.createMany({
      data: proposal.changes.map((change) => ({
        ...change,
        oldDate: new Date(change.oldDate),
        newDate: new Date(change.newDate),
        actorId,
        reason,
        requestId,
      })),
    });
  }

  async preview(
    input: RescheduleProposalInput,
    actorId: string,
    actorRole: ReschedulingActorRole,
  ): Promise<ReschedulePreviewResponse> {
    return this.prisma.$transaction(
      async (tx) => this.buildProposal({ tx, input, actorId, actorRole }),
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }

  async buildProposal({
    tx,
    input,
    actorId,
    actorRole,
  }: {
    tx: Prisma.TransactionClient;
    input: RescheduleProposalInput;
    actorId: string;
    actorRole: ReschedulingActorRole;
  }): Promise<ReschedulePreviewResponse> {
    await this.assertActorRole(tx, actorId, actorRole);

    const selected = await tx.timetableEvent.findUnique({
      where: { id: input.eventId },
      include: EVENT_CONTEXT_INCLUDE,
    });

    if (!selected) {
      throw new NotFoundException('Timetable event not found');
    }

    if (
      actorRole === Role.INSTRUCTOR &&
      selected.teacherIdSnapshot !== actorId
    ) {
      throw new ForbiddenException(
        'Only the assigned instructor can request rescheduling',
      );
    }

    if (
      selected.isCancelled ||
      selected.timetableVersion.status !== TimetableStatus.PUBLISHED
    ) {
      throw new BadRequestException(
        'Only active published events can be rescheduled',
      );
    }

    const calendar = selected.timetableVersion.semesterCalendar;
    const versionEvents = await tx.timetableEvent.findMany({
      where: {
        timetableVersionId: selected.timetableVersionId,
        teachingAssignmentId: selected.teachingAssignmentId,
        isCancelled: false,
      },
      include: EVENT_CONTEXT_INCLUDE,
    });
    const makeupSaturdays = parseMakeupSaturdays(calendar);
    const automaticMakeupDates = selected.timetableVersion.automaticMakeupDates;
    const makeupDates = parseMakeupSaturdayDates(
      calendar,
      automaticMakeupDates,
    );
    const scheduledEvents = versionEvents.map((event) =>
      toScheduledEvent(event, makeupDates),
    );
    const result = buildRescheduleChanges({
      eventId: selected.id,
      events: scheduledEvents,
      newDate: input.newDate,
      newPair: input.newPair,
      scope: input.scope,
      calendar: {
        startDate: toIsoDateString(calendar.startDate),
        teachingWeeks: calendar.teachingWeeks,
        excludedDates: calendar.excludedDates,
        makeupSaturdays,
        automaticMakeupDates,
      },
      now: new Date(),
    });

    if (!result.ok) {
      throw new BadRequestException({
        message: 'Invalid rescheduling proposal',
        code: result.error,
      });
    }

    const changedIds = new Set(result.changes.map((change) => change.eventId));

    await this.assertProposalConflictFree({
      tx,
      selected,
      changesList: result.changes,
      makeupDates,
      disciplineTitles: [
        ...new Set(
          scheduledEvents
            .filter((event) => changedIds.has(event.id))
            .map((event) => event.disciplineTitle),
        ),
      ],
    });

    return { changes: result.changes };
  }

  private async assertActorRole(
    tx: Prisma.TransactionClient,
    actorId: string,
    actorRole: ReschedulingActorRole,
  ): Promise<void> {
    const actor = await tx.user.findUnique({
      where: { id: actorId },
      select: { roles: true },
    });

    if (!actor?.roles.includes(actorRole)) {
      throw new ForbiddenException('Insufficient rescheduling permissions');
    }
  }

  private async assertProposalConflictFree({
    tx,
    selected,
    changesList,
    makeupDates,
    disciplineTitles,
  }: {
    tx: Prisma.TransactionClient;
    selected: EventContextRecord;
    changesList: ReschedulePreviewResponse['changes'];
    makeupDates: Set<string>;
    disciplineTitles: string[];
  }): Promise<void> {
    const changes = new Map(
      changesList.map((change) => [change.eventId, change]),
    );
    const { semesterCalendar } = selected.timetableVersion;
    const semesterWindow = dateWindowWhere(
      semesterCalendar.startDate,
      new Date(
        getSemesterEndMs(
          semesterCalendar.startDate.getTime(),
          semesterCalendar.teachingWeeks,
        ),
      ),
    );
    // Other calendars' events are loaded by date only, so take the exam-spacing days around each
    // new date too; otherwise an adjacent exam from another calendar is never seen.
    const affectedDates = [
      ...new Set(
        changesList.flatMap((change) => [
          new Date(change.oldDate).getTime(),
          ...getExamSpacingWindow(new Date(change.newDate).getTime()),
        ]),
      ),
    ].map((dateMs) => new Date(dateMs));
    const occupancy = await tx.timetableEvent.findMany({
      where: {
        isCancelled: false,
        timetableVersion: { status: TimetableStatus.PUBLISHED },
        OR: [
          { date: { in: affectedDates } },
          // Hard rules are per day (exams: the spacing window above); practice-before-lecture
          // spans the semester, so load matching-discipline events across overlapping published
          // calendars in the semester window (keyed by discipline title and group).
          {
            date: semesterWindow,
            OR: [
              { disciplineTitleSnapshot: { in: disciplineTitles } },
              {
                disciplineTitleSnapshot: null,
                teachingAssignment: {
                  disciplineTitle: { in: disciplineTitles },
                },
              },
            ],
          },
        ],
      },
      include: EVENT_CONTEXT_INCLUDE,
    });
    const makeupDatesByVersion = new Map<string, Set<string>>();
    const baselineEvents = occupancy.map((event) => {
      let versionMakeupDates = makeupDatesByVersion.get(
        event.timetableVersionId,
      );

      if (!versionMakeupDates) {
        versionMakeupDates = parseMakeupSaturdayDates(
          event.timetableVersion.semesterCalendar,
          event.timetableVersion.automaticMakeupDates,
        );
        makeupDatesByVersion.set(event.timetableVersionId, versionMakeupDates);
      }

      return toScheduledEvent(event, versionMakeupDates);
    });
    const proposed = baselineEvents.map((scheduled) => {
      const change = changes.get(scheduled.id);

      return change
        ? {
            ...scheduled,
            date: change.newDate,
            pair: change.newPair,
            isMakeupSaturday: makeupDates.has(change.newDate),
          }
        : scheduled;
    });
    const unavailability = await loadConfirmedUnavailability(
      tx,
      semesterWindow,
    );
    const report = checkTimetableConflicts({
      events: proposed,
      unavailability,
    });
    const conflicts = report.hardConflicts.filter((conflict) =>
      conflict.eventIds.some((id) => changes.has(id)),
    );
    const baseline = checkTimetableConflicts({ events: baselineEvents });
    // Penalties list the practice first. A practice that already precedes its lectures does not block
    // the move, even when the move makes another lecture the earliest one.
    const earlyPracticeIds = new Set(
      filterPrecedencePenalties(baseline).map(({ eventIds }) => eventIds[0]),
    );
    const precedence = filterPrecedencePenalties(report).filter(
      ({ eventIds }) => !earlyPracticeIds.has(eventIds[0]),
    );

    if (conflicts.length > 0 || precedence.length > 0) {
      throw new ConflictException({
        message: 'Rescheduling creates timetable conflicts',
        conflicts,
        precedence,
      });
    }
  }
}
