import crypto from 'node:crypto';
import { Injectable, NotFoundException } from '@nestjs/common';
import {
  Prisma,
  Role,
  TimetableStatus,
  type CalendarSubscriptionToken,
} from '@universe/database';
import { MS_PER_MINUTE } from '@universe/core/constants/date';
import { ICS_DEFAULT_CALENDAR_NAME } from '@universe/core/constants/timetable';
import type {
  CalendarSubscriptionTokenResponse,
  IcsCalendarEvent,
} from '@universe/core/types/timetable';
import { getSemesterEndMs } from '@universe/core/utils/timetable/calendar';
import { generateIcsCalendar } from '@universe/core/utils/timetable/ics';
import { PrismaService } from '../prisma/prisma.service';
import { sha256Hex } from '../utils/crypto';
import { toIsoDateString } from './timetable.helpers';
import { runSerializableTransaction } from './timetable-write-lock';

const LAST_ACCESSED_STALE_MS = 15 * MS_PER_MINUTE;
const SUBSCRIPTION_CONFLICT_MESSAGE =
  'Calendar subscription changed concurrently; retry the request';

type ScheduleUserTarget = {
  id: string;
  academicGroupId: string | null;
  academicSubgroupId: string | null;
  roles?: Role[];
};

const SCHEDULE_EVENT_SELECT = {
  id: true,
  teachingAssignmentId: true,
  stableKey: true,
  date: true,
  pair: true,
  pairSpan: true,
  meetingUrlOverride: true,
  disciplineTitleSnapshot: true,
  teachingTypeSnapshot: true,
  teacherIdSnapshot: true,
  isCancelled: true,
  teachingAssignment: {
    select: {
      teacherId: true,
      disciplineTitle: true,
      teachingType: true,
      meetingUrl: true,
      teacher: { select: { name: true } },
      group: { select: { code: true } },
      stream: { select: { groups: { select: { code: true } } } },
    },
  },
} as const satisfies Prisma.TimetableEventSelect;

type ScheduleEventRecord = Prisma.TimetableEventGetPayload<{
  select: typeof SCHEDULE_EVENT_SELECT;
}>;

type PublishedSemesterCalendar = {
  id: string;
  startDate: Date;
  teachingWeeks: number;
};

function resolveCurrentSemesterId(
  calendars: PublishedSemesterCalendar[],
  nowMs: number,
): string | null {
  if (calendars.length === 0) {
    return null;
  }

  const active = calendars.find((calendar) => {
    const startMs = calendar.startDate.getTime();

    return (
      startMs <= nowMs &&
      nowMs < getSemesterEndMs(startMs, calendar.teachingWeeks)
    );
  });

  if (active) {
    return active.id;
  }

  // `calendars` is sorted by startDate desc, so the last future entry is the earliest upcoming one.
  const upcoming = calendars.findLast(
    (calendar) => calendar.startDate.getTime() > nowMs,
  );

  return (upcoming ?? calendars[0]).id;
}

function toSubscriptionTokenResponse(
  record: CalendarSubscriptionToken,
  token: string | null,
): CalendarSubscriptionTokenResponse {
  return {
    id: record.id,
    userId: record.userId,
    token,
    createdAt: record.createdAt.toISOString(),
  };
}

function resolveGroupCodes(
  assignment: ScheduleEventRecord['teachingAssignment'],
): string[] {
  const groupCodes: string[] = [];

  if (assignment.group?.code) {
    groupCodes.push(assignment.group.code);
  }

  if (assignment.stream?.groups) {
    for (const group of assignment.stream.groups) {
      if (!groupCodes.includes(group.code)) {
        groupCodes.push(group.code);
      }
    }
  }

  return groupCodes;
}

function resolveEventId(
  event: ScheduleEventRecord,
  useStableId: boolean,
): string {
  return useStableId ? event.stableKey : event.id;
}

@Injectable()
export class TimetableFeedService {
  constructor(private readonly prisma: PrismaService) {}

  private async getHistoricalTeachers(
    events: ScheduleEventRecord[],
  ): Promise<Map<string, string | null>> {
    const ids = [
      ...new Set(
        events.flatMap((event) =>
          event.teacherIdSnapshot &&
          event.teacherIdSnapshot !== event.teachingAssignment.teacherId
            ? [event.teacherIdSnapshot]
            : [],
        ),
      ),
    ];

    if (ids.length === 0) {
      return new Map();
    }

    const teachers = await this.prisma.user.findMany({
      where: { id: { in: ids } },
      select: { id: true, name: true },
    });

    return new Map(teachers.map((teacher) => [teacher.id, teacher.name]));
  }

  private async loadPublishedScheduleForUser(
    user: ScheduleUserTarget,
    { useStableId }: { useStableId: boolean },
  ): Promise<IcsCalendarEvent[]> {
    const isAdmin = user.roles?.includes(Role.ADMIN) ?? false;
    const isInstructor = user.roles?.includes(Role.INSTRUCTOR) ?? false;
    const userGroupId = user.academicGroupId;
    const userSubgroupId = user.academicSubgroupId;
    const orConditions: Prisma.TeachingAssignmentWhereInput[] = [];

    if (userGroupId) {
      orConditions.push(
        { groupId: userGroupId, subgroupId: null },
        { stream: { groups: { some: { id: userGroupId } } } },
      );
    }

    if (userSubgroupId) {
      orConditions.push({ subgroupId: userSubgroupId });
    }

    const calendars = await this.prisma.semesterCalendar.findMany({
      where: {
        timetableVersions: { some: { status: TimetableStatus.PUBLISHED } },
      },
      select: { id: true, startDate: true, teachingWeeks: true },
      orderBy: { startDate: 'desc' },
    });
    const currentSemesterId = resolveCurrentSemesterId(calendars, Date.now());

    if (!currentSemesterId) {
      return [];
    }

    const events = await this.prisma.timetableEvent.findMany({
      where: {
        timetableVersion: {
          status: TimetableStatus.PUBLISHED,
          semesterCalendarId: currentSemesterId,
        },
        OR: [
          { teacherIdSnapshot: user.id },
          ...(orConditions.length > 0
            ? [{ teachingAssignment: { OR: orConditions } }]
            : []),
        ],
      },
      select: SCHEDULE_EVENT_SELECT,
      orderBy: [{ date: 'asc' }, { pair: 'asc' }],
    });

    const historicalTeachers = await this.getHistoricalTeachers(events);

    return events.map((event) => {
      const assignment = event.teachingAssignment;
      const groupCodes = resolveGroupCodes(assignment);
      const dateStr = toIsoDateString(event.date);
      const teachingType =
        event.teachingTypeSnapshot ?? assignment.teachingType;
      let teacherName: string | undefined;

      if (
        event.teacherIdSnapshot &&
        event.teacherIdSnapshot !== assignment.teacherId
      ) {
        teacherName =
          historicalTeachers.get(event.teacherIdSnapshot) ?? undefined;
      } else if (event.teacherIdSnapshot) {
        teacherName = assignment.teacher?.name ?? undefined;
      }

      return {
        id: resolveEventId(event, useStableId),
        ...(useStableId
          ? {}
          : {
              teachingAssignmentId: event.teachingAssignmentId,
              // Same rules as updateMeetingUrl (current teacher) and buildProposal (published teacher).
              canEditMeetingUrl:
                isAdmin || (isInstructor && assignment.teacherId === user.id),
              canReschedule:
                isAdmin ||
                (isInstructor && event.teacherIdSnapshot === user.id),
            }),
        disciplineTitle:
          event.disciplineTitleSnapshot ?? assignment.disciplineTitle,
        teachingType,
        date: dateStr,
        pair: event.pair,
        pairSpan: event.pairSpan,
        meetingUrl:
          event.meetingUrlOverride ?? assignment.meetingUrl ?? undefined,
        groupCodes: groupCodes.length > 0 ? groupCodes : undefined,
        teacherName,
        isCancelled: event.isCancelled,
      };
    });
  }

  async getMyScheduleEvents(userId: string): Promise<IcsCalendarEvent[]> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        academicGroupId: true,
        academicSubgroupId: true,
        roles: true,
      },
    });

    if (!user) {
      throw new NotFoundException('User not found');
    }

    return this.loadPublishedScheduleForUser(user, { useStableId: false });
  }

  async getIcsFeed(token: string): Promise<string> {
    const tokenRecord = await this.prisma.calendarSubscriptionToken.findUnique({
      where: { tokenHash: sha256Hex(token) },
      include: {
        user: {
          select: {
            id: true,
            academicGroupId: true,
            academicSubgroupId: true,
          },
        },
      },
    });

    if (!tokenRecord?.isActive) {
      throw new NotFoundException(
        'Calendar subscription token not found or inactive',
      );
    }

    const now = Date.now();
    const isAccessStale =
      !tokenRecord.lastAccessedAt ||
      now - tokenRecord.lastAccessedAt.getTime() > LAST_ACCESSED_STALE_MS;

    if (isAccessStale) {
      await this.prisma.calendarSubscriptionToken.update({
        where: { id: tokenRecord.id },
        data: { lastAccessedAt: new Date(now) },
      });
    }

    const icsEvents = await this.loadPublishedScheduleForUser(
      tokenRecord.user,
      { useStableId: true },
    );

    return generateIcsCalendar({
      events: icsEvents,
      calendarName: ICS_DEFAULT_CALENDAR_NAME,
    });
  }

  async createSubscriptionToken(
    userId: string,
  ): Promise<CalendarSubscriptionTokenResponse> {
    return runSerializableTransaction(
      this.prisma,
      async (tx) => {
        const existing = await tx.calendarSubscriptionToken.findFirst({
          where: { userId, isActive: true },
          orderBy: { createdAt: 'desc' },
        });

        if (existing) {
          return toSubscriptionTokenResponse(existing, null);
        }

        const plaintext = crypto.randomBytes(32).toString('base64url');
        const created = await tx.calendarSubscriptionToken.create({
          data: {
            userId,
            tokenHash: sha256Hex(plaintext),
            isActive: true,
          },
        });

        return toSubscriptionTokenResponse(created, plaintext);
      },
      {
        conflictMessage: SUBSCRIPTION_CONFLICT_MESSAGE,
      },
    );
  }

  async rotateSubscriptionToken(
    userId: string,
  ): Promise<CalendarSubscriptionTokenResponse> {
    const plaintext = crypto.randomBytes(32).toString('base64url');

    return runSerializableTransaction(
      this.prisma,
      async (tx) => {
        await tx.calendarSubscriptionToken.updateMany({
          where: { userId, isActive: true },
          data: { isActive: false },
        });

        const created = await tx.calendarSubscriptionToken.create({
          data: {
            userId,
            tokenHash: sha256Hex(plaintext),
            isActive: true,
          },
        });

        return toSubscriptionTokenResponse(created, plaintext);
      },
      {
        conflictMessage: SUBSCRIPTION_CONFLICT_MESSAGE,
      },
    );
  }

  async revokeSubscriptionTokens(userId: string): Promise<{ count: number }> {
    return runSerializableTransaction(
      this.prisma,
      async (tx) => {
        const result = await tx.calendarSubscriptionToken.updateMany({
          where: { userId, isActive: true },
          data: { isActive: false },
        });

        return { count: result.count };
      },
      {
        conflictMessage: SUBSCRIPTION_CONFLICT_MESSAGE,
      },
    );
  }
}
