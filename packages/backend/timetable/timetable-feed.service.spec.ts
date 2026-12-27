import crypto from 'node:crypto';
import { ConflictException, NotFoundException } from '@nestjs/common';
import { Role, TeachingType } from '@universe/database';
import type { PrismaService } from '../prisma/prisma.service';
import { TimetableFeedService } from './timetable-feed.service';

describe('TimetableFeedService', () => {
  const mockPrisma = {
    $transaction: jest.fn(),
    user: { findUnique: jest.fn(), findMany: jest.fn() },
    semesterCalendar: { findMany: jest.fn() },
    timetableEvent: { findMany: jest.fn() },
    calendarSubscriptionToken: {
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
  };

  const service = new TimetableFeedService(
    mockPrisma as unknown as PrismaService,
  );

  beforeEach(() => {
    jest.clearAllMocks();
    mockPrisma.$transaction.mockImplementation(async (callback) =>
      callback(mockPrisma),
    );
    mockPrisma.user.findMany.mockResolvedValue([]);
    mockPrisma.semesterCalendar.findMany.mockResolvedValue([
      {
        id: 'cal-current',
        startDate: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000),
        teachingWeeks: 16,
      },
    ]);
    mockPrisma.timetableEvent.findMany.mockResolvedValue([]);
  });

  describe('getMyScheduleEvents', () => {
    it('throws NotFoundException when user does not exist', async () => {
      mockPrisma.user.findUnique.mockResolvedValue(null);

      await expect(service.getMyScheduleEvents('missing')).rejects.toThrow(
        NotFoundException,
      );
    });

    it('projects only membership columns on User and scopes findMany where to group, stream, and own subgroup', async () => {
      mockPrisma.user.findUnique.mockResolvedValue({
        id: 'student-1',
        academicGroupId: 'group-1',
        academicSubgroupId: 'sub-1',
      });
      mockPrisma.timetableEvent.findMany.mockResolvedValue([
        {
          id: 'evt-group',
          teachingAssignmentId: 'assign-1',
          stableKey: 'assign-1:2026-09-07:1',
          date: new Date('2026-09-07'),
          pair: 1,
          pairSpan: 1,
          meetingUrlOverride: 'https://meet.google.com/group',
          disciplineTitleSnapshot: 'Calculus',
          teachingTypeSnapshot: TeachingType.LECTURE,
          teacherIdSnapshot: 'teacher-1',
          isCancelled: false,
          teachingAssignment: {
            teacherId: 'teacher-1',
            subgroupId: null,
            meetingUrl: null,
            teacher: { id: 'teacher-1', name: 'Dr. Smith', roles: [] },
            group: { code: 'CS-101' },
            subgroup: null,
            stream: { groups: [{ code: 'CS-102' }] },
          },
        },
      ]);

      const events = await service.getMyScheduleEvents('student-1');

      expect(mockPrisma.user.findUnique).toHaveBeenCalledWith({
        where: { id: 'student-1' },
        select: {
          id: true,
          academicGroupId: true,
          academicSubgroupId: true,
          roles: true,
        },
      });
      expect(mockPrisma.timetableEvent.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            timetableVersion: {
              status: 'PUBLISHED',
              semesterCalendarId: 'cal-current',
            },
            OR: [
              { teacherIdSnapshot: 'student-1' },
              {
                teachingAssignment: {
                  OR: [
                    { groupId: 'group-1', subgroupId: null },
                    { stream: { groups: { some: { id: 'group-1' } } } },
                    { subgroupId: 'sub-1' },
                  ],
                },
              },
            ],
          },
          select: expect.objectContaining({
            teachingAssignment: {
              select: expect.objectContaining({
                teacher: { select: { name: true } },
                group: { select: { code: true } },
                stream: { select: { groups: { select: { code: true } } } },
              }),
            },
          }),
        }),
      );
      expect(events).toEqual([
        expect.objectContaining({
          id: 'evt-group',
          teachingAssignmentId: 'assign-1',
          groupCodes: ['CS-101', 'CS-102'],
          teacherName: 'Dr. Smith',
        }),
      ]);
    });

    it.each([
      {
        viewer: 'the class teacher',
        user: { id: 'teacher-1', roles: [Role.INSTRUCTOR] },
        permissions: { canEditMeetingUrl: true, canReschedule: true },
      },
      {
        viewer: 'an instructor who only attends the class',
        user: { id: 'teacher-2', roles: [Role.INSTRUCTOR] },
        permissions: { canEditMeetingUrl: false, canReschedule: false },
      },
      {
        viewer: 'an admin',
        user: { id: 'admin-1', roles: [Role.ADMIN] },
        permissions: { canEditMeetingUrl: true, canReschedule: true },
      },
      {
        viewer: 'the published teacher after a reassignment',
        user: { id: 'teacher-old', roles: [Role.INSTRUCTOR] },
        teacherIdSnapshot: 'teacher-old',
        permissions: { canEditMeetingUrl: false, canReschedule: true },
      },
    ])(
      'tells $viewer what they may change',
      async ({ user, permissions, teacherIdSnapshot = 'teacher-1' }) => {
        mockPrisma.user.findUnique.mockResolvedValue({
          ...user,
          academicGroupId: 'group-1',
          academicSubgroupId: null,
        });
        mockPrisma.semesterCalendar.findMany.mockResolvedValueOnce([
          { id: 'cal-1', startDate: new Date(), teachingWeeks: 16 },
        ]);
        mockPrisma.user.findMany.mockResolvedValue([]);
        mockPrisma.timetableEvent.findMany.mockResolvedValue([
          {
            id: 'evt-1',
            teachingAssignmentId: 'assign-1',
            stableKey: 'assign-1:2026-09-07:1',
            date: new Date('2026-09-07'),
            pair: 1,
            pairSpan: 1,
            meetingUrlOverride: null,
            disciplineTitleSnapshot: 'Calculus',
            teachingTypeSnapshot: TeachingType.LECTURE,
            teacherIdSnapshot,
            isCancelled: false,
            teachingAssignment: {
              teacherId: 'teacher-1',
              meetingUrl: null,
              teacher: { name: 'Dr. Smith' },
              group: { code: 'CS-101' },
              stream: null,
            },
          },
        ]);

        const events = await service.getMyScheduleEvents(user.id);

        expect(events).toEqual([expect.objectContaining(permissions)]);
      },
    );

    it('scopes feed to the active semester over past and future published semesters', async () => {
      const now = Date.now();
      const dayMs = 24 * 60 * 60 * 1000;

      mockPrisma.user.findUnique.mockResolvedValue({
        id: 'student-1',
        academicGroupId: 'group-1',
        academicSubgroupId: null,
      });
      mockPrisma.semesterCalendar.findMany.mockResolvedValueOnce([
        {
          id: 'cal-future',
          startDate: new Date(now + 120 * dayMs),
          teachingWeeks: 16,
        },
        {
          id: 'cal-active',
          startDate: new Date(now - 14 * dayMs),
          teachingWeeks: 16,
        },
        {
          id: 'cal-past',
          startDate: new Date(now - 200 * dayMs),
          teachingWeeks: 16,
        },
      ]);

      await service.getMyScheduleEvents('student-1');

      expect(mockPrisma.timetableEvent.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            timetableVersion: {
              status: 'PUBLISHED',
              semesterCalendarId: 'cal-active',
            },
          }),
        }),
      );
    });

    it('picks the earliest upcoming published semester when none is active yet', async () => {
      const now = Date.now();
      const dayMs = 24 * 60 * 60 * 1000;

      mockPrisma.user.findUnique.mockResolvedValue({
        id: 'student-1',
        academicGroupId: 'group-1',
        academicSubgroupId: null,
      });
      mockPrisma.semesterCalendar.findMany.mockResolvedValueOnce([
        {
          id: 'cal-next-2',
          startDate: new Date(now + 200 * dayMs),
          teachingWeeks: 16,
        },
        {
          id: 'cal-next-1',
          startDate: new Date(now + 30 * dayMs),
          teachingWeeks: 16,
        },
        {
          id: 'cal-past',
          startDate: new Date(now - 200 * dayMs),
          teachingWeeks: 16,
        },
      ]);

      await service.getMyScheduleEvents('student-1');

      expect(mockPrisma.timetableEvent.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            timetableVersion: {
              status: 'PUBLISHED',
              semesterCalendarId: 'cal-next-1',
            },
          }),
        }),
      );
    });

    it('returns empty list without querying events when no published semester exists', async () => {
      mockPrisma.user.findUnique.mockResolvedValue({
        id: 'student-1',
        academicGroupId: 'group-1',
        academicSubgroupId: null,
      });
      mockPrisma.semesterCalendar.findMany.mockResolvedValueOnce([]);

      await expect(service.getMyScheduleEvents('student-1')).resolves.toEqual(
        [],
      );
      expect(mockPrisma.timetableEvent.findMany).not.toHaveBeenCalled();
    });
  });

  describe('getIcsFeed', () => {
    it('throws NotFoundException when token is missing or inactive', async () => {
      mockPrisma.calendarSubscriptionToken.findUnique.mockResolvedValueOnce(
        null,
      );
      await expect(service.getIcsFeed('missing-token')).rejects.toThrow(
        NotFoundException,
      );

      mockPrisma.calendarSubscriptionToken.findUnique.mockResolvedValueOnce({
        id: 'tok-1',
        isActive: false,
      });
      await expect(service.getIcsFeed('inactive-token')).rejects.toThrow(
        NotFoundException,
      );
    });

    it('throttles lastAccessedAt updates to >15 minutes and generates ICS with stableKey', async () => {
      const recentAccess = new Date(Date.now() - 5 * 60_000);
      const staleAccess = new Date(Date.now() - 20 * 60_000);

      mockPrisma.calendarSubscriptionToken.findUnique.mockResolvedValueOnce({
        id: 'tok-1',
        isActive: true,
        lastAccessedAt: recentAccess,
        user: {
          id: 'teacher-1',
          academicGroupId: null,
          academicSubgroupId: null,
        },
      });
      mockPrisma.timetableEvent.findMany.mockResolvedValue([
        {
          id: 'evt-1',
          teachingAssignmentId: 'assign-1',
          stableKey: 'assign-1:2026-09-07:1',
          date: new Date('2026-09-07'),
          pair: 1,
          pairSpan: 2,
          meetingUrlOverride: null,
          disciplineTitleSnapshot: 'Algorithms',
          teachingTypeSnapshot: TeachingType.LECTURE,
          teacherIdSnapshot: 'teacher-1',
          isCancelled: false,
          teachingAssignment: {
            teacherId: 'teacher-1',
            subgroupId: null,
            meetingUrl: 'https://meet.google.com/algo',
            teacher: { id: 'teacher-1', name: 'Dr. Ada', roles: [] },
            group: { code: 'CS-101' },
            subgroup: null,
            stream: null,
          },
        },
      ]);

      const freshFeed = await service.getIcsFeed('recent-token');

      expect(
        mockPrisma.calendarSubscriptionToken.findUnique,
      ).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            tokenHash: crypto
              .createHash('sha256')
              .update('recent-token')
              .digest('hex'),
          },
        }),
      );
      expect(freshFeed).toContain(
        'UID:assign-1:2026-09-07:1@timetable.universe.karazin.ua',
      );
      expect(
        mockPrisma.calendarSubscriptionToken.update,
      ).not.toHaveBeenCalled();

      mockPrisma.calendarSubscriptionToken.findUnique.mockResolvedValueOnce({
        id: 'tok-1',
        isActive: true,
        lastAccessedAt: staleAccess,
        user: {
          id: 'teacher-1',
          academicGroupId: null,
          academicSubgroupId: null,
        },
      });

      await service.getIcsFeed('stale-token');
      expect(mockPrisma.calendarSubscriptionToken.update).toHaveBeenCalledWith({
        where: { id: 'tok-1' },
        data: { lastAccessedAt: expect.any(Date) },
      });
    });
  });

  describe('subscription token lifecycle', () => {
    it('returns null token when active subscription exists or creates a new hashed 32-byte base64url token', async () => {
      const createdAt = new Date('2026-09-01T10:00:00Z');

      mockPrisma.calendarSubscriptionToken.findFirst.mockResolvedValueOnce({
        id: 'tok-existing',
        userId: 'user-1',
        tokenHash: 'existing-token-hash',
        isActive: true,
        createdAt,
      });

      await expect(service.createSubscriptionToken('user-1')).resolves.toEqual({
        id: 'tok-existing',
        userId: 'user-1',
        token: null,
        createdAt: '2026-09-01T10:00:00.000Z',
      });
      expect(
        mockPrisma.calendarSubscriptionToken.create,
      ).not.toHaveBeenCalled();

      mockPrisma.calendarSubscriptionToken.findFirst.mockResolvedValueOnce(
        null,
      );
      mockPrisma.calendarSubscriptionToken.create.mockImplementation(
        async ({ data }) => ({
          id: 'tok-new',
          ...data,
          createdAt,
        }),
      );

      const created = await service.createSubscriptionToken('user-1');

      expect(created.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(mockPrisma.calendarSubscriptionToken.create).toHaveBeenCalledWith({
        data: {
          userId: 'user-1',
          tokenHash: crypto
            .createHash('sha256')
            .update(created.token as string)
            .digest('hex'),
          isActive: true,
        },
      });
    });

    it('rotates with hashed storage, revokes tokens, and translates P2034 conflicts', async () => {
      const createdAt = new Date('2026-09-01T10:00:00Z');

      mockPrisma.calendarSubscriptionToken.updateMany.mockResolvedValue({
        count: 1,
      });
      mockPrisma.calendarSubscriptionToken.create.mockImplementation(
        async ({ data }) => ({
          id: 'tok-rotated',
          ...data,
          createdAt,
        }),
      );

      const rotated = await service.rotateSubscriptionToken('user-1');

      expect(rotated.id).toBe('tok-rotated');
      expect(rotated.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(mockPrisma.calendarSubscriptionToken.create).toHaveBeenCalledWith({
        data: {
          userId: 'user-1',
          tokenHash: crypto
            .createHash('sha256')
            .update(rotated.token as string)
            .digest('hex'),
          isActive: true,
        },
      });
      expect(
        mockPrisma.calendarSubscriptionToken.updateMany,
      ).toHaveBeenCalledWith({
        where: { userId: 'user-1', isActive: true },
        data: { isActive: false },
      });

      await expect(service.revokeSubscriptionTokens('user-1')).resolves.toEqual(
        { count: 1 },
      );
      expect(
        mockPrisma.calendarSubscriptionToken.updateMany,
      ).toHaveBeenLastCalledWith({
        where: { userId: 'user-1', isActive: true },
        data: { isActive: false },
      });

      mockPrisma.$transaction
        .mockRejectedValueOnce({ code: 'P2034' })
        .mockRejectedValueOnce({ code: 'P2034' })
        .mockRejectedValueOnce({ code: 'P2034' });
      await expect(service.rotateSubscriptionToken('user-1')).rejects.toThrow(
        ConflictException,
      );
    });
  });
});
