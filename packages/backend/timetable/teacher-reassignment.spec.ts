import { ConflictException } from '@nestjs/common';
import type { PrismaService } from '../prisma/prisma.service';
import { TimetableAssignmentsService } from './timetable-assignments.service';
import { TimetableFeedService } from './timetable-feed.service';

describe('teacher reassignment and title sync', () => {
  const assignment = {
    id: 'a',
    teacherId: 'old',
    disciplineTitle: 'Original Title',
    groupId: 'g',
    subgroupId: null,
    streamId: null,
    curriculumPlanId: 'p',
    academicHours: 2,
    deletedAt: null,
  };
  const event = {
    id: 'e',
    timetableVersionId: 'version',
    teachingAssignmentId: 'a',
    stableKey: 'a:2035-09-03:1',
    teacherIdSnapshot: 'old',
    date: new Date('2035-09-03'),
    pair: 1,
    pairSpan: 1,
    teachingTypeSnapshot: 'LECTURE',
    disciplineTitleSnapshot: 'Original Title',
    teachingAssignment: assignment,
    timetableVersion: {
      status: 'PUBLISHED',
      automaticMakeupDates: [],
      semesterCalendar: { makeupSaturdays: [] },
    },
  };
  const prisma = {
    $executeRaw: jest.fn(),
    $transaction: jest.fn(),
    academicSubgroup: { findUnique: jest.fn() },
    teachingAssignment: { findUnique: jest.fn(), update: jest.fn() },
    timetableEvent: {
      count: jest.fn(),
      findMany: jest.fn(),
      updateMany: jest.fn(),
    },
    teacherUnavailability: { findMany: jest.fn() },
    semesterCalendar: { findMany: jest.fn() },
    user: { findFirst: jest.fn(), findUnique: jest.fn(), findMany: jest.fn() },
    calendarSubscriptionToken: { findUnique: jest.fn(), update: jest.fn() },
  };
  const assignmentsService = new TimetableAssignmentsService(
    prisma as unknown as PrismaService,
  );
  const feedService = new TimetableFeedService(
    prisma as unknown as PrismaService,
  );

  beforeEach(() => {
    jest.clearAllMocks();
    prisma.$transaction.mockImplementation(async (callback) =>
      callback(prisma),
    );
    prisma.teachingAssignment.findUnique.mockResolvedValue(assignment);
    prisma.teachingAssignment.update.mockResolvedValue(assignment);
    prisma.timetableEvent.findMany.mockResolvedValue([event]);
    prisma.teacherUnavailability.findMany.mockResolvedValue([]);
    prisma.semesterCalendar.findMany.mockResolvedValue([
      {
        id: 'cal-1',
        startDate: new Date('2035-09-01'),
        teachingWeeks: 16,
      },
    ]);
    prisma.user.findFirst.mockResolvedValue({ id: 'new' });
    prisma.user.findUnique.mockResolvedValue({
      id: 'student',
      academicGroupId: 'g',
      academicSubgroupId: null,
    });
    prisma.user.findMany.mockResolvedValue([
      { id: 'old', name: 'Original teacher' },
    ]);
    prisma.calendarSubscriptionToken.findUnique.mockResolvedValue({
      id: 'token',
      isActive: true,
      lastAccessedAt: new Date(),
      user: { id: 'student', academicGroupId: 'g', academicSubgroupId: null },
    });
  });

  it('updates future snapshots under the advisory lock', async () => {
    await assignmentsService.updateTeachingAssignment('a', {
      teacherId: 'new',
    });

    expect(prisma.$executeRaw).toHaveBeenCalled();
    expect(prisma.timetableEvent.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: { in: ['e'] } }),
        data: { teacherIdSnapshot: 'new' },
      }),
    );
    expect(prisma.$executeRaw.mock.invocationCallOrder[0]).toBeLessThan(
      prisma.teachingAssignment.findUnique.mock.invocationCallOrder[0],
    );
  });

  it('syncs disciplineTitleSnapshot on upcoming classes only when disciplineTitle changes', async () => {
    prisma.timetableEvent.findMany.mockResolvedValue([
      event,
      { ...event, id: 'past', date: new Date('2020-09-07') },
    ]);

    await assignmentsService.updateTeachingAssignment('a', {
      disciplineTitle: 'Updated Title',
    });

    expect(prisma.timetableEvent.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ['e'] } },
      data: { disciplineTitleSnapshot: 'Updated Title' },
    });
  });

  it('rejects a replacement teacher already booked at that time', async () => {
    prisma.timetableEvent.findMany.mockResolvedValue([
      event,
      {
        ...event,
        id: 'other',
        teachingAssignmentId: 'b',
        teacherIdSnapshot: 'new',
        teachingAssignment: { ...assignment, id: 'b', groupId: 'other' },
      },
    ]);

    await expect(
      assignmentsService.updateTeachingAssignment('a', { teacherId: 'new' }),
    ).rejects.toThrow(ConflictException);
    expect(prisma.teachingAssignment.update).not.toHaveBeenCalled();
    expect(prisma.timetableEvent.updateMany).not.toHaveBeenCalled();
  });

  it('keeps past snapshots unchanged when replacing the teacher', async () => {
    prisma.timetableEvent.findMany.mockResolvedValue([
      event,
      { ...event, id: 'past', date: new Date('2020-09-07') },
    ]);

    await assignmentsService.updateTeachingAssignment('a', {
      teacherId: 'new',
    });

    expect(prisma.timetableEvent.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ['e'] } },
      data: { teacherIdSnapshot: 'new' },
    });
  });

  it('rejects confirmed unavailability of the replacement teacher', async () => {
    prisma.teacherUnavailability.findMany.mockResolvedValue([
      { teacherId: 'new', date: event.date, pair: 1, isConfirmed: true },
    ]);

    await expect(
      assignmentsService.updateTeachingAssignment('a', { teacherId: 'new' }),
    ).rejects.toThrow(ConflictException);
    expect(prisma.teachingAssignment.update).not.toHaveBeenCalled();
  });

  it('clears a teacher with an explicit null', async () => {
    await assignmentsService.updateTeachingAssignment('a', { teacherId: null });

    expect(prisma.timetableEvent.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ['e'] } },
      data: { teacherIdSnapshot: null },
    });
    expect(prisma.teachingAssignment.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ teacherId: null }),
      }),
    );
  });

  it.each([null, 'old'])(
    'keeps historical teacher %p in JSON and subscription feeds',
    async (snapshot) => {
      prisma.timetableEvent.findMany.mockResolvedValue([
        {
          ...event,
          teacherIdSnapshot: snapshot,
          teachingAssignment: {
            ...assignment,
            teacherId: 'new',
            teacher: { name: 'Replacement teacher' },
          },
        },
      ]);

      const events = await feedService.getMyScheduleEvents('student');
      const feed = await feedService.getIcsFeed('token');

      expect(events[0].teacherName).toBe(
        snapshot === null ? undefined : 'Original teacher',
      );
      expect(feed).not.toContain('Replacement teacher');

      if (snapshot !== null) {
        expect(feed).toContain('Original teacher');
      }

      expect(prisma.timetableEvent.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            OR: [
              { teacherIdSnapshot: 'student' },
              { teachingAssignment: { OR: expect.any(Array) } },
            ],
          }),
        }),
      );
    },
  );

  it('checks other assignments in the affected draft version', async () => {
    const draft = {
      ...event,
      timetableVersion: { ...event.timetableVersion, status: 'DRAFT' },
    };

    prisma.timetableEvent.findMany.mockResolvedValue([
      draft,
      {
        ...draft,
        id: 'other',
        teachingAssignmentId: 'b',
        teacherIdSnapshot: 'new',
        teachingAssignment: { ...assignment, id: 'b', groupId: 'other' },
      },
    ]);

    await expect(
      assignmentsService.updateTeachingAssignment('a', { teacherId: 'new' }),
    ).rejects.toThrow(ConflictException);
    expect(prisma.timetableEvent.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          date: { in: [event.date] },
          OR: expect.arrayContaining([
            {
              timetableVersion: {
                status: 'DRAFT',
                events: { some: { teachingAssignmentId: 'a' } },
              },
            },
          ]),
        }),
      }),
    );
    expect(prisma.teachingAssignment.update).not.toHaveBeenCalled();
  });
});
