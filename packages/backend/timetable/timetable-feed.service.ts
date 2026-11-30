import crypto from 'node:crypto';
import { Injectable, NotFoundException } from '@nestjs/common';
import {
  Prisma,
  TimetableStatus,
  type CalendarSubscriptionToken,
} from '@universe/database';
import { MS_PER_MINUTE } from '@universe/core/constants/timetable';
import type {
  CalendarSubscriptionTokenResponse,
  IcsCalendarEvent,
} from '@universe/core/types/timetable';
import { generateIcsCalendar } from '@universe/core/utils/timetable-ics';
import { PrismaService } from '../prisma/prisma.service';
import { TEACHER_SAFE_SELECT, toIsoDateString } from './timetable.helpers';
import { runSerializableTransaction } from './timetable-write-lock';

const LAST_ACCESSED_STALE_MS = 15 * MS_PER_MINUTE;

type ScheduleUserTarget = {
  id: string;
  academicGroupId: string | null;
  academicSubgroupId: string | null;
};

type ScheduleEventRecord = Prisma.TimetableEventGetPayload<{
  include: {
    teachingAssignment: {
      include: {
        teacher: { select: typeof TEACHER_SAFE_SELECT };
        group: true;
        subgroup: true;
        stream: { include: { groups: true } };
      };
    };
  };
}>;

function hashSubscriptionToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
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
  assignment: ScheduleEventRecord['teachingAssignment'] | null | undefined,
): string[] {
  const groupCodes: string[] = [];

  if (assignment?.group?.code) {
    groupCodes.push(assignment.group.code);
  }

  if (assignment?.stream?.groups) {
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
  dateStr: string,
  useStableId: boolean,
): string {
  if (!useStableId) {
    return event.id;
  }

  if (event.stableKey) {
    return event.stableKey;
  }

  return event.teachingAssignmentId
    ? `${event.teachingAssignmentId}:${dateStr}:${event.pair}`
    : event.id;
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
          event.teacherIdSnapshot !== event.teachingAssignment?.teacherId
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
    const userGroupId = user.academicGroupId;
    const userSubgroupId = user.academicSubgroupId;
    const orConditions: Prisma.TeachingAssignmentWhereInput[] = [];

    if (userGroupId) {
      orConditions.push({ groupId: userGroupId, subgroupId: null });
      orConditions.push({
        stream: { groups: { some: { id: userGroupId } } },
      });
    }

    if (userSubgroupId) {
      orConditions.push({ subgroupId: userSubgroupId });
    }

    const events = await this.prisma.timetableEvent.findMany({
      where: {
        timetableVersion: { status: TimetableStatus.PUBLISHED },
        OR: [
          { teacherIdSnapshot: user.id },
          ...(orConditions.length > 0
            ? [{ teachingAssignment: { OR: orConditions } }]
            : []),
        ],
      },
      include: {
        teachingAssignment: {
          include: {
            teacher: { select: TEACHER_SAFE_SELECT },
            group: true,
            subgroup: true,
            stream: { include: { groups: true } },
          },
        },
      },
      orderBy: [{ date: 'asc' }, { pair: 'asc' }],
    });

    const filteredEvents = events.filter((event) => {
      const assignment = event.teachingAssignment;

      if (!assignment || event.teacherIdSnapshot === user.id) {
        return true;
      }

      if (assignment.subgroupId) {
        return Boolean(
          userSubgroupId && assignment.subgroupId === userSubgroupId,
        );
      }

      return true;
    });

    const historicalTeachers = await this.getHistoricalTeachers(filteredEvents);

    return filteredEvents.map((event) => {
      const assignment = event.teachingAssignment;
      const groupCodes = resolveGroupCodes(assignment);
      const dateStr = toIsoDateString(event.date);
      const teachingType =
        event.teachingTypeSnapshot ?? assignment?.teachingType ?? undefined;
      let teacherName: string | undefined;

      if (
        event.teacherIdSnapshot &&
        event.teacherIdSnapshot !== assignment?.teacherId
      ) {
        teacherName =
          historicalTeachers.get(event.teacherIdSnapshot) ?? undefined;
      } else if (event.teacherIdSnapshot) {
        teacherName = assignment?.teacher?.name ?? undefined;
      }

      return {
        id: resolveEventId(event, dateStr, useStableId),
        ...(useStableId
          ? {}
          : { teachingAssignmentId: event.teachingAssignmentId }),
        disciplineTitle:
          event.disciplineTitleSnapshot ??
          assignment?.disciplineTitle ??
          'Untitled',
        teachingType,
        date: dateStr,
        pair: event.pair,
        pairSpan: event.pairSpan,
        meetingUrl:
          event.meetingUrlOverride ?? assignment?.meetingUrl ?? undefined,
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
      },
    });

    if (!user) {
      throw new NotFoundException('User not found');
    }

    return this.loadPublishedScheduleForUser(user, { useStableId: false });
  }

  async getIcsFeed(token: string): Promise<string> {
    const tokenRecord = await this.prisma.calendarSubscriptionToken.findUnique({
      where: { tokenHash: hashSubscriptionToken(token) },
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

    if (!tokenRecord || !tokenRecord.isActive) {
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
      calendarName: 'UniVerse Timetable',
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
            tokenHash: hashSubscriptionToken(plaintext),
            isActive: true,
          },
        });

        return toSubscriptionTokenResponse(created, plaintext);
      },
      {
        conflictMessage:
          'Calendar subscription changed concurrently; retry the request',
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
            tokenHash: hashSubscriptionToken(plaintext),
            isActive: true,
          },
        });

        return toSubscriptionTokenResponse(created, plaintext);
      },
      {
        conflictMessage:
          'Calendar subscription changed concurrently; retry the request',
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
        conflictMessage:
          'Calendar subscription changed concurrently; retry the request',
      },
    );
  }
}
