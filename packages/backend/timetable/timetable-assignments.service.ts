import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  Prisma,
  Role,
  TimetableStatus,
  type TeachingAssignment,
} from '@universe/database';
import { MS_PER_DAY } from '@universe/core/constants/date';
import type {
  ArchiveTeachingAssignmentResponse,
  HardConflict,
  TeachingAssignmentResponse,
} from '@universe/core/types/timetable';
import { getPairInstants } from '@universe/core/utils/timetable/calendar';
import { checkTimetableConflicts } from '@universe/core/utils/timetable/conflicts';
import { PRISMA_ERROR_CODE } from '../constants/prisma';
import { PrismaService } from '../prisma/prisma.service';
import { getPrismaErrorCode } from '../utils/prisma-error';
import type {
  CreateTeachingAssignmentDto,
  UpdateTeachingAssignmentDto,
} from './dto';
import {
  EVENT_ASSIGNMENT_INCLUDE,
  loadConfirmedUnavailability,
  parseMakeupSaturdayDates,
  resolveSubgroupTarget,
  TEACHING_ASSIGNMENT_INCLUDE,
  toIsoDateString,
  toScheduledEvent,
  toTeachingAssignmentResponse,
} from './timetable.helpers';
import {
  lockTimetableWrites,
  runSerializableTransaction,
} from './timetable-write-lock';

const MISSING_REFERENCE_MESSAGE = 'Referenced record does not exist';

type ResolvedTargets = {
  groupId: string | null;
  subgroupId: string | null;
  streamId: string | null;
};

type UpcomingEvent = { id: string; date: Date; pair: number };

type ReassignTeacherEventsParams = {
  tx: Prisma.TransactionClient;
  assignmentId: string;
  teacherId: string | null;
  curriculumPlanId: string;
  now: Date;
};

type AssertReassignmentConflictFreeParams = {
  tx: Prisma.TransactionClient;
  assignmentId: string;
  teacherId: string;
  curriculumPlanId: string;
  upcomingFrom: Date;
  affected: { id: string; date: Date }[];
};

// Teacher and occupancy label are part of the key: unavailability lists only eventId,
// and Saturday capacity conflicts for a group vs. a teacher can share the same eventIds.
function getConflictKey({ code, eventIds, details }: HardConflict): string {
  const sortedEventIds = [...eventIds].sort((left, right) =>
    left.localeCompare(right),
  );

  return `${code}|${String(details?.teacherId ?? '')}|${String(details?.label ?? '')}|${sortedEventIds.join(',')}`;
}

async function findUpcomingEvents(
  tx: Prisma.TransactionClient,
  assignmentId: string,
  now: Date,
): Promise<UpcomingEvent[]> {
  const events = await tx.timetableEvent.findMany({
    where: {
      teachingAssignmentId: assignmentId,
      isCancelled: false,
      // The extra day absorbs timezone offsets; the pair start below decides.
      date: { gte: new Date(now.getTime() - MS_PER_DAY) },
      timetableVersion: {
        status: { in: [TimetableStatus.PUBLISHED, TimetableStatus.DRAFT] },
      },
    },
    select: { id: true, date: true, pair: true },
  });

  return events.filter((event) => {
    const instants = getPairInstants(toIsoDateString(event.date), event.pair);

    return instants.ok && instants.start > now;
  });
}

function rethrowMissingReference(error: unknown): never {
  if (getPrismaErrorCode(error) === PRISMA_ERROR_CODE.FOREIGN_KEY) {
    throw new BadRequestException(MISSING_REFERENCE_MESSAGE);
  }

  throw error;
}

async function assertActiveCurriculumPlan(
  db: Prisma.TransactionClient,
  curriculumPlanId: string,
): Promise<void> {
  const plan = await db.curriculumPlan.findUnique({
    where: { id: curriculumPlanId },
    select: { id: true, isArchived: true },
  });

  if (!plan) {
    throw new BadRequestException(MISSING_REFERENCE_MESSAGE);
  }

  if (plan.isArchived) {
    throw new ConflictException(
      'Cannot add assignments to an archived curriculum plan',
    );
  }
}

async function assertInstructor(
  db: Prisma.TransactionClient,
  teacherId: string,
): Promise<void> {
  const instructor = await db.user.findFirst({
    where: { id: teacherId, roles: { has: Role.INSTRUCTOR } },
    select: { id: true },
  });

  if (!instructor) {
    throw new BadRequestException(MISSING_REFERENCE_MESSAGE);
  }
}

function assertHasParticipant({
  groupId,
  subgroupId,
  streamId,
}: Partial<ResolvedTargets>): void {
  if (!groupId && !subgroupId && !streamId) {
    throw new BadRequestException(
      'Teaching assignment must specify at least one of groupId, subgroupId, or streamId',
    );
  }
}

function assertExclusiveParticipants(
  groupId: string | null | undefined,
  subgroupId: string | null | undefined,
  streamId: string | null | undefined,
): void {
  if (streamId && (groupId || subgroupId)) {
    throw new BadRequestException(
      'Stream assignments cannot specify groupId or subgroupId',
    );
  }
}

async function resolveUpdateTargets(
  tx: Prisma.TransactionClient,
  existing: TeachingAssignment,
  dto: UpdateTeachingAssignmentDto,
): Promise<ResolvedTargets> {
  const hasStreamInput = dto.streamId !== undefined && dto.streamId !== null;
  const hasGroupInput =
    (dto.groupId !== undefined && dto.groupId !== null) ||
    (dto.subgroupId !== undefined && dto.subgroupId !== null);

  assertExclusiveParticipants(dto.groupId, dto.subgroupId, dto.streamId);

  let nextGroupId =
    dto.groupId !== undefined ? dto.groupId || null : existing.groupId;
  let nextSubgroupId =
    dto.subgroupId !== undefined ? dto.subgroupId || null : existing.subgroupId;
  let nextStreamId =
    dto.streamId !== undefined ? dto.streamId || null : existing.streamId;

  if (hasStreamInput) {
    nextGroupId = null;
    nextSubgroupId = null;
  } else if (hasGroupInput) {
    nextStreamId = null;
  }

  nextGroupId = await resolveSubgroupTarget({
    db: tx,
    subgroupId: nextSubgroupId,
    groupId: nextGroupId,
  });

  assertHasParticipant({
    groupId: nextGroupId,
    subgroupId: nextSubgroupId,
    streamId: nextStreamId,
  });

  return {
    groupId: nextGroupId,
    subgroupId: nextSubgroupId,
    streamId: nextStreamId,
  };
}

function buildAssignmentUpdateData(
  dto: UpdateTeachingAssignmentDto,
  targets: ResolvedTargets,
): Prisma.TeachingAssignmentUncheckedUpdateInput {
  const data: Prisma.TeachingAssignmentUncheckedUpdateInput = {
    groupId: targets.groupId,
    subgroupId: targets.subgroupId,
    streamId: targets.streamId,
  };

  if (dto.curriculumPlanId !== undefined) {
    data.curriculumPlanId = dto.curriculumPlanId;
  }

  if (dto.disciplineTitle !== undefined) {
    data.disciplineTitle = dto.disciplineTitle;
  }

  if (dto.teachingType !== undefined) {
    data.teachingType = dto.teachingType;
  }

  if (dto.academicHours !== undefined) {
    data.academicHours = dto.academicHours;
  }

  if (dto.teacherId !== undefined) {
    data.teacherId = dto.teacherId;
  }

  if (dto.isSaturdayOnly !== undefined) {
    data.isSaturdayOnly = dto.isSaturdayOnly;
  }

  if (dto.hasLateSlotAuthorization !== undefined) {
    data.hasLateSlotAuthorization = dto.hasLateSlotAuthorization;
  }

  if (dto.meetingUrl !== undefined) {
    data.meetingUrl = dto.meetingUrl || null;
  }

  return data;
}

@Injectable()
export class TimetableAssignmentsService {
  constructor(private readonly prisma: PrismaService) {}

  async createTeachingAssignment(
    dto: CreateTeachingAssignmentDto,
  ): Promise<TeachingAssignmentResponse> {
    assertHasParticipant(dto);
    assertExclusiveParticipants(dto.groupId, dto.subgroupId, dto.streamId);

    return runSerializableTransaction(
      this.prisma,
      async (tx) => {
        await lockTimetableWrites(tx);
        await assertActiveCurriculumPlan(tx, dto.curriculumPlanId);

        if (dto.teacherId) {
          await assertInstructor(tx, dto.teacherId);
        }

        const resolvedGroupId = await resolveSubgroupTarget({
          db: tx,
          subgroupId: dto.subgroupId,
          groupId: dto.groupId,
        });

        const created = await tx.teachingAssignment
          .create({
            data: {
              curriculumPlanId: dto.curriculumPlanId,
              disciplineTitle: dto.disciplineTitle,
              teachingType: dto.teachingType,
              academicHours: dto.academicHours,
              teacherId: dto.teacherId ?? null,
              groupId: resolvedGroupId,
              subgroupId: dto.subgroupId ?? null,
              streamId: dto.streamId ?? null,
              isSaturdayOnly: dto.isSaturdayOnly ?? false,
              hasLateSlotAuthorization: dto.hasLateSlotAuthorization ?? false,
              meetingUrl: dto.meetingUrl ?? null,
            },
            include: TEACHING_ASSIGNMENT_INCLUDE,
          })
          .catch(rethrowMissingReference);

        return toTeachingAssignmentResponse(created);
      },
      {
        conflictMessage:
          'Timetable changed concurrently; retry creating the assignment',
      },
    );
  }

  async updateTeachingAssignment(
    id: string,
    dto: UpdateTeachingAssignmentDto,
  ): Promise<TeachingAssignmentResponse> {
    return runSerializableTransaction(
      this.prisma,
      async (tx) => {
        await lockTimetableWrites(tx);

        const existing = await tx.teachingAssignment.findUnique({
          where: { id, deletedAt: null },
        });

        if (!existing) {
          throw new NotFoundException(
            `Teaching assignment with ID '${id}' not found`,
          );
        }

        if (
          dto.curriculumPlanId !== undefined &&
          dto.curriculumPlanId !== existing.curriculumPlanId
        ) {
          await assertActiveCurriculumPlan(tx, dto.curriculumPlanId);
        }

        if (dto.teacherId && dto.teacherId !== existing.teacherId) {
          await assertInstructor(tx, dto.teacherId);
        }

        const targets = await resolveUpdateTargets(tx, existing, dto);

        await this.assertPublishedLayoutUnchanged({
          tx,
          assignmentId: id,
          existing,
          targets,
          dto,
        });

        const now = new Date();

        if (
          dto.teacherId !== undefined &&
          dto.teacherId !== existing.teacherId
        ) {
          await this.reassignTeacherEvents({
            tx,
            assignmentId: id,
            teacherId: dto.teacherId,
            curriculumPlanId: dto.curriculumPlanId ?? existing.curriculumPlanId,
            now,
          });
        }

        const nextTitle = dto.disciplineTitle;

        // Like a teacher change, a new title reaches only upcoming classes; past ones keep theirs.
        if (nextTitle !== undefined && nextTitle !== existing.disciplineTitle) {
          const upcoming = await findUpcomingEvents(tx, id, now);

          if (upcoming.length > 0) {
            await tx.timetableEvent.updateMany({
              where: { id: { in: upcoming.map((event) => event.id) } },
              data: { disciplineTitleSnapshot: nextTitle },
            });
          }
        }

        // The published-layout guard let the type change through, so only drafts hold the old type.
        if (
          dto.teachingType !== undefined &&
          dto.teachingType !== existing.teachingType
        ) {
          await tx.timetableEvent.updateMany({
            where: {
              teachingAssignmentId: id,
              timetableVersion: { status: TimetableStatus.DRAFT },
            },
            data: { teachingTypeSnapshot: dto.teachingType },
          });
        }

        const updated = await tx.teachingAssignment
          .update({
            where: { id },
            data: buildAssignmentUpdateData(dto, targets),
            include: TEACHING_ASSIGNMENT_INCLUDE,
          })
          .catch(rethrowMissingReference);

        return toTeachingAssignmentResponse(updated);
      },
      {
        conflictMessage:
          'Timetable changed concurrently; retry updating the assignment',
      },
    );
  }

  private async assertPublishedLayoutUnchanged({
    tx,
    assignmentId,
    existing,
    targets,
    dto,
  }: {
    tx: Prisma.TransactionClient;
    assignmentId: string;
    existing: TeachingAssignment;
    targets: ResolvedTargets;
    dto: UpdateTeachingAssignmentDto;
  }): Promise<void> {
    const layoutKeys = [
      'curriculumPlanId',
      'teachingType',
      'academicHours',
      'isSaturdayOnly',
      'hasLateSlotAuthorization',
    ] as const;

    const changesPublishedLayout =
      layoutKeys.some(
        (key) => dto[key] !== undefined && dto[key] !== existing[key],
      ) ||
      targets.groupId !== existing.groupId ||
      targets.subgroupId !== existing.subgroupId ||
      targets.streamId !== existing.streamId;

    if (!changesPublishedLayout) {
      return;
    }

    const publishedCount = await tx.timetableEvent.count({
      where: {
        teachingAssignmentId: assignmentId,
        isCancelled: false,
        timetableVersion: { status: TimetableStatus.PUBLISHED },
      },
    });

    if (publishedCount > 0) {
      throw new ConflictException(
        'Assignment already has published classes; only the teacher, title and meeting link can change',
      );
    }
  }

  private async reassignTeacherEvents({
    tx,
    assignmentId,
    teacherId,
    curriculumPlanId,
    now,
  }: ReassignTeacherEventsParams): Promise<void> {
    const upcomingFrom = new Date(now.getTime() - MS_PER_DAY);
    const affected = await findUpcomingEvents(tx, assignmentId, now);

    if (affected.length === 0) {
      return;
    }

    // Unassigning the teacher cannot add teacher overlaps or unavailability conflicts.
    if (teacherId !== null) {
      await this.assertReassignmentConflictFree({
        tx,
        assignmentId,
        teacherId,
        curriculumPlanId,
        upcomingFrom,
        affected,
      });
    }

    await tx.timetableEvent.updateMany({
      where: { id: { in: affected.map((event) => event.id) } },
      data: { teacherIdSnapshot: teacherId },
    });
  }

  private async assertReassignmentConflictFree({
    tx,
    assignmentId,
    teacherId,
    curriculumPlanId,
    upcomingFrom,
    affected,
  }: AssertReassignmentConflictFreeParams): Promise<void> {
    const records = await tx.timetableEvent.findMany({
      where: {
        isCancelled: false,
        date: { gte: upcomingFrom },
        OR: [
          { timetableVersion: { status: TimetableStatus.PUBLISHED } },
          {
            timetableVersion: {
              status: TimetableStatus.DRAFT,
              events: { some: { teachingAssignmentId: assignmentId } },
            },
          },
        ],
      },
      include: {
        ...EVENT_ASSIGNMENT_INCLUDE,
        timetableVersion: { include: { semesterCalendar: true } },
      },
    });
    const changedIds = new Set(affected.map((event) => event.id));
    const affectedTimes = affected.map((event) => event.date.getTime());
    const unavailabilityRange = {
      gte: new Date(Math.min(...affectedTimes)),
      lt: new Date(Math.max(...affectedTimes) + MS_PER_DAY),
    };
    const unavailability = await loadConfirmedUnavailability(
      tx,
      unavailabilityRange,
    );
    const makeupCache = new Map<string, Set<string>>();
    const versions = new Map(
      records
        .filter((event) => changedIds.has(event.id))
        .map((event) => [event.timetableVersionId, event]),
    );

    for (const [versionId, representative] of versions) {
      // For a draft, exclude published events of the same calendar and curriculum plan (this draft
      // replaces them); for a published version, every other published event counts as occupancy.
      const occupancy = records.filter((event) => {
        if (event.timetableVersionId === versionId) {
          return true;
        }

        if (event.timetableVersion.status !== TimetableStatus.PUBLISHED) {
          return false;
        }

        return (
          representative.timetableVersion.status ===
            TimetableStatus.PUBLISHED ||
          event.timetableVersion.semesterCalendarId !==
            representative.timetableVersion.semesterCalendarId ||
          event.teachingAssignment.curriculumPlanId !== curriculumPlanId
        );
      });
      const currentEvents = occupancy.map((event) => {
        let makeupDates = makeupCache.get(event.timetableVersionId);

        if (!makeupDates) {
          makeupDates = parseMakeupSaturdayDates(
            event.timetableVersion.semesterCalendar,
            event.timetableVersion.automaticMakeupDates,
          );
          makeupCache.set(event.timetableVersionId, makeupDates);
        }

        return toScheduledEvent(event, makeupDates);
      });
      const replacedEvents = currentEvents.map((event) =>
        changedIds.has(event.id) ? { ...event, teacherId } : event,
      );
      // Only conflicts the new teacher brings block the change; ones already in the layout stay.
      const existingConflicts = new Set(
        checkTimetableConflicts({
          events: currentEvents,
          unavailability,
        }).hardConflicts.map(getConflictKey),
      );
      const report = checkTimetableConflicts({
        events: replacedEvents,
        unavailability,
      });

      if (
        report.hardConflicts.some(
          (conflict) =>
            conflict.eventIds.some((eventId) => changedIds.has(eventId)) &&
            !existingConflicts.has(getConflictKey(conflict)),
        )
      ) {
        throw new ConflictException(
          'Replacing the teacher creates timetable conflicts',
        );
      }
    }
  }

  async deleteTeachingAssignment(
    id: string,
  ): Promise<ArchiveTeachingAssignmentResponse> {
    return runSerializableTransaction(
      this.prisma,
      async (tx) => {
        await lockTimetableWrites(tx);

        const result = await tx.teachingAssignment.updateMany({
          where: { id, deletedAt: null },
          data: { deletedAt: new Date() },
        });

        return { count: result.count };
      },
      {
        conflictMessage:
          'Timetable changed concurrently; retry archiving the assignment',
      },
    );
  }

  async listTeachingAssignments(
    planId: string,
  ): Promise<TeachingAssignmentResponse[]> {
    const assignments = await this.prisma.teachingAssignment.findMany({
      where: { curriculumPlanId: planId, deletedAt: null },
      include: TEACHING_ASSIGNMENT_INCLUDE,
      orderBy: { disciplineTitle: 'asc' },
    });

    return assignments.map(toTeachingAssignmentResponse);
  }

  async listTeacherAssignments(
    teacherId: string,
  ): Promise<TeachingAssignmentResponse[]> {
    const assignments = await this.prisma.teachingAssignment.findMany({
      where: { teacherId, deletedAt: null },
      include: TEACHING_ASSIGNMENT_INCLUDE,
      orderBy: { disciplineTitle: 'asc' },
    });

    return assignments.map(toTeachingAssignmentResponse);
  }

  async updateMeetingUrl({
    assignmentId,
    meetingUrl,
    userId,
    roles = [],
  }: {
    assignmentId: string;
    meetingUrl: string | null;
    userId: string;
    roles?: string[];
  }): Promise<TeachingAssignmentResponse> {
    const isAdmin = roles.includes(Role.ADMIN);

    if (!isAdmin && !roles.includes(Role.INSTRUCTOR)) {
      const existing = await this.prisma.teachingAssignment.findUnique({
        where: { id: assignmentId, deletedAt: null },
        select: { id: true },
      });

      if (!existing) {
        throw new NotFoundException(
          `Teaching assignment with ID '${assignmentId}' not found`,
        );
      }

      throw new ForbiddenException(
        'You are not authorized to update meeting URL for this assignment',
      );
    }

    const where: Prisma.TeachingAssignmentWhereUniqueInput = isAdmin
      ? { id: assignmentId, deletedAt: null }
      : { id: assignmentId, deletedAt: null, teacherId: userId };

    try {
      const updated = await this.prisma.teachingAssignment.update({
        where,
        data: { meetingUrl },
        include: TEACHING_ASSIGNMENT_INCLUDE,
      });

      return toTeachingAssignmentResponse(updated);
    } catch (error) {
      if (getPrismaErrorCode(error) !== PRISMA_ERROR_CODE.RECORD_NOT_FOUND) {
        throw error;
      }

      const current = await this.prisma.teachingAssignment.findUnique({
        where: { id: assignmentId, deletedAt: null },
        select: { teacherId: true },
      });

      if (!current) {
        throw new NotFoundException(
          `Teaching assignment with ID '${assignmentId}' not found`,
        );
      }

      throw new ForbiddenException(
        'You are not authorized to update meeting URL for this assignment',
      );
    }
  }
}
