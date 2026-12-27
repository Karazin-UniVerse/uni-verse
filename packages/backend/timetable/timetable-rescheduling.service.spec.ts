import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { Role } from '@universe/database';
import { PrismaService } from '../prisma/prisma.service';
import { TimetableReschedulingService } from './timetable-rescheduling.service';

describe('TimetableReschedulingService', () => {
  const event = {
    id: 'event-1',
    timetableVersionId: 'version-1',
    teachingAssignmentId: 'assignment-1',
    date: new Date('2027-10-04'),
    pair: 1,
    pairSpan: 1,
    isCancelled: false,
    teacherIdSnapshot: 'teacher-1',
    teachingTypeSnapshot: 'LECTURE',
    disciplineTitleSnapshot: 'Calculus',
    teachingAssignment: {
      teacherId: 'teacher-1',
      groupId: 'group-1',
      subgroupId: null,
      streamId: null,
      group: { id: 'group-1' },
      isSaturdayOnly: false,
      hasLateSlotAuthorization: false,
    },
    timetableVersion: {
      status: 'PUBLISHED',
      semesterCalendarId: 'semester-1',
      automaticMakeupDates: [],
      semesterCalendar: {
        startDate: new Date('2027-09-06'),
        teachingWeeks: 16,
        excludedDates: [],
        makeupSaturdays: [],
      },
    },
  };
  const prisma = {
    user: { findUnique: jest.fn() },
    timetableEvent: {
      findUnique: jest.fn(),
      findMany: jest.fn(),
      update: jest.fn(),
    },
    teacherUnavailability: { findMany: jest.fn() },
    $transaction: jest.fn(),
    $executeRaw: jest.fn(),
    timetableRescheduleAudit: { createMany: jest.fn() },
  };
  const service = new TimetableReschedulingService(
    prisma as unknown as PrismaService,
  );
  const input = {
    eventId: 'event-1',
    newDate: '2027-10-05',
    newPair: 2,
    scope: 'ONCE' as const,
    reason: 'Conference',
  };

  beforeEach(() => {
    jest.clearAllMocks();
    // The fixtures sit in October 2027; a fixed clock keeps them in the future.
    jest.useFakeTimers({ now: new Date('2026-12-01T00:00:00.000Z') });
    prisma.user.findUnique.mockResolvedValue({
      id: 'teacher-1',
      roles: ['INSTRUCTOR'],
    });
    prisma.timetableEvent.findUnique.mockResolvedValue(event);
    prisma.timetableEvent.findMany.mockResolvedValue([event]);
    prisma.timetableEvent.update.mockResolvedValue(event);
    prisma.teacherUnavailability.findMany.mockResolvedValue([]);
    prisma.$transaction.mockImplementation(async (callback) =>
      callback(prisma),
    );
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('previews an instructor-owned occurrence without changing published events', async () => {
    await expect(
      service.preview(input, 'teacher-1', Role.INSTRUCTOR),
    ).resolves.toEqual({
      changes: [
        {
          eventId: 'event-1',
          oldDate: '2027-10-04',
          oldPair: 1,
          newDate: '2027-10-05',
          newPair: 2,
        },
      ],
    });
  });

  it('reschedules an entire SERIES preserving intervals across occurrences', async () => {
    const secondOccurrence = {
      ...event,
      id: 'event-2',
      date: new Date('2027-10-11'),
    };

    prisma.user.findUnique.mockResolvedValue({ roles: ['ADMIN'] });
    prisma.timetableEvent.findMany
      .mockResolvedValueOnce([event, secondOccurrence])
      .mockResolvedValueOnce([event, secondOccurrence]);

    const result = await service.reschedule(
      { ...input, scope: 'SERIES' },
      'admin-1',
    );

    expect(result.changes).toEqual([
      {
        eventId: 'event-1',
        oldDate: '2027-10-04',
        oldPair: 1,
        newDate: '2027-10-05',
        newPair: 2,
      },
      {
        eventId: 'event-2',
        oldDate: '2027-10-11',
        oldPair: 1,
        newDate: '2027-10-12',
        newPair: 2,
      },
    ]);
    expect(prisma.timetableEvent.update).toHaveBeenCalledTimes(2);
    expect(prisma.timetableRescheduleAudit.createMany).toHaveBeenCalledWith({
      data: expect.arrayContaining([
        expect.objectContaining({ eventId: 'event-1', actorId: 'admin-1' }),
        expect.objectContaining({ eventId: 'event-2', actorId: 'admin-1' }),
      ]),
    });
  });

  it('authorizes a Saturday only for the selected version', async () => {
    const target = { ...input, newDate: '2027-10-09' };

    await expect(
      service.preview(target, 'teacher-1', Role.INSTRUCTOR),
    ).rejects.toThrow(BadRequestException);
    prisma.timetableEvent.findUnique.mockResolvedValue({
      ...event,
      timetableVersion: {
        ...event.timetableVersion,
        automaticMakeupDates: [target.newDate],
      },
    });

    await expect(
      service.preview(target, 'teacher-1', Role.INSTRUCTOR),
    ).resolves.toMatchObject({
      changes: [{ newDate: target.newDate }],
    });
  });

  it('rejects another instructor before revealing a proposal', async () => {
    await expect(
      service.preview(input, 'teacher-2', Role.INSTRUCTOR),
    ).rejects.toThrow(ForbiddenException);
  });

  it('rejects cancelled published events', async () => {
    prisma.timetableEvent.findUnique.mockResolvedValue({
      ...event,
      isCancelled: true,
    });

    await expect(
      service.preview(input, 'teacher-1', Role.INSTRUCTOR),
    ).rejects.toThrow(BadRequestException);
  });

  it('rejects a target occupied by another class of the teacher', async () => {
    prisma.timetableEvent.findMany
      .mockResolvedValueOnce([event])
      .mockResolvedValueOnce([
        event,
        {
          ...event,
          id: 'occupied',
          teachingAssignmentId: 'other-assignment',
          date: new Date(input.newDate),
          pair: input.newPair,
        },
      ]);

    await expect(
      service.preview(input, 'teacher-1', Role.INSTRUCTOR),
    ).rejects.toThrow(ConflictException);
  });

  it('rejects moving a class of study semesters 4-6 to the reserved elective slot', async () => {
    const reserved = {
      ...event,
      teachingAssignment: {
        ...event.teachingAssignment,
        curriculumPlan: { studySemester: 4 },
      },
    };

    prisma.timetableEvent.findUnique.mockResolvedValue(reserved);
    prisma.timetableEvent.findMany.mockResolvedValue([reserved]);

    // 2027-10-06 is a Wednesday
    const failure = await service
      .preview(
        { ...input, newDate: '2027-10-06', newPair: 3 },
        'teacher-1',
        Role.INSTRUCTOR,
      )
      .catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(ConflictException);
    expect((failure as ConflictException).getResponse()).toMatchObject({
      conflicts: [expect.objectContaining({ code: 'RESERVED_SLOT_OCCUPIED' })],
    });
  });

  it('bounds the occupancy query to affected dates, their exam-spacing days and the same discipline in the semester', async () => {
    await service.preview(input, 'teacher-1', Role.INSTRUCTOR);

    const occupancyQuery = prisma.timetableEvent.findMany.mock.calls[1][0];

    expect(occupancyQuery.where).toEqual({
      isCancelled: false,
      timetableVersion: { status: 'PUBLISHED' },
      OR: [
        {
          date: {
            in: [
              new Date('2027-10-04'),
              new Date('2027-10-05'),
              new Date('2027-10-06'),
            ],
          },
        },
        {
          date: {
            gte: new Date('2027-09-06'),
            lt: new Date('2027-12-27'),
          },
          OR: [
            { disciplineTitleSnapshot: { in: ['Calculus'] } },
            {
              disciplineTitleSnapshot: null,
              teachingAssignment: { disciplineTitle: { in: ['Calculus'] } },
            },
          ],
        },
      ],
    });
  });

  it('applies the move with an audit in the same transaction', async () => {
    await expect(service.reschedule(input, 'admin-1')).rejects.toThrow(
      ForbiddenException,
    );
    prisma.user.findUnique.mockResolvedValue({ roles: ['ADMIN'] });

    await expect(service.reschedule(input, 'admin-1')).resolves.toMatchObject({
      changes: [{ eventId: event.id }],
    });
    expect(prisma.timetableEvent.update).toHaveBeenCalledWith({
      where: { id: event.id },
      data: { date: new Date(input.newDate), pair: 2 },
    });
    expect(prisma.timetableRescheduleAudit.createMany).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({
          actorId: 'admin-1',
          eventId: event.id,
          reason: 'Conference',
        }),
      ],
    });
  });

  it('rejects missing events, unpublished events, and Saturday-only moves to weekdays', async () => {
    prisma.timetableEvent.findUnique.mockResolvedValueOnce(null);
    await expect(
      service.preview(input, 'teacher-1', Role.INSTRUCTOR),
    ).rejects.toThrow(NotFoundException);

    prisma.timetableEvent.findUnique.mockResolvedValueOnce({
      ...event,
      timetableVersion: { ...event.timetableVersion, status: 'DRAFT' },
    });
    await expect(
      service.preview(input, 'teacher-1', Role.INSTRUCTOR),
    ).rejects.toThrow(BadRequestException);

    const saturdayEvent = {
      ...event,
      date: new Date('2027-10-09'),
      teachingAssignment: { ...event.teachingAssignment, isSaturdayOnly: true },
    };

    prisma.timetableEvent.findUnique.mockResolvedValueOnce(saturdayEvent);
    prisma.timetableEvent.findMany.mockResolvedValueOnce([saturdayEvent]);
    await expect(
      service.preview(input, 'teacher-1', Role.INSTRUCTOR),
    ).rejects.toThrow(BadRequestException);
  });

  it('rejects confirmed teacher unavailability and overlapping distinct stream occurrences', async () => {
    prisma.teacherUnavailability.findMany.mockResolvedValueOnce([
      {
        teacherId: 'teacher-1',
        date: new Date(input.newDate),
        pair: input.newPair,
        isConfirmed: true,
      },
    ]);
    await expect(
      service.preview(input, 'teacher-1', Role.INSTRUCTOR),
    ).rejects.toThrow(ConflictException);
    expect(prisma.teacherUnavailability.findMany).toHaveBeenCalledWith({
      where: {
        isConfirmed: true,
        date: {
          gte: new Date('2027-09-06'),
          lt: new Date('2027-12-27'),
        },
      },
    });

    const streamEvent = {
      ...event,
      teachingAssignment: {
        ...event.teachingAssignment,
        groupId: null,
        group: null,
        streamId: 'stream-1',
        stream: { groups: [{ id: 'group-1' }, { id: 'group-2' }] },
      },
    };
    const nextStreamEvent = {
      ...streamEvent,
      id: 'event-2',
      date: new Date(input.newDate),
      pair: input.newPair,
    };

    prisma.timetableEvent.findUnique.mockResolvedValueOnce(streamEvent);
    prisma.timetableEvent.findMany
      .mockResolvedValueOnce([streamEvent, nextStreamEvent])
      .mockResolvedValueOnce([streamEvent, nextStreamEvent]);

    await expect(
      service.preview(input, 'teacher-1', Role.INSTRUCTOR),
    ).rejects.toThrow(ConflictException);
  });

  it('rejects moving a practice event before a published lecture in another overlapping calendar', async () => {
    const practice = {
      ...event,
      id: 'practice-1',
      teachingAssignmentId: 'assignment-practice',
      date: new Date('2027-10-25'),
      pair: 1,
      teachingTypeSnapshot: 'PRACTICAL',
    };
    const otherCalendarLecture = {
      ...event,
      id: 'other-calendar-lecture',
      timetableVersionId: 'version-2',
      teachingAssignmentId: 'assignment-other-lecture',
      date: new Date('2027-10-20'),
      pair: 1,
      teachingTypeSnapshot: 'LECTURE',
      teacherIdSnapshot: 'teacher-2',
      teachingAssignment: {
        ...event.teachingAssignment,
        teacherId: 'teacher-2',
      },
      timetableVersion: {
        ...event.timetableVersion,
        semesterCalendarId: 'semester-2',
        semesterCalendar: {
          ...event.timetableVersion.semesterCalendar,
          startDate: new Date('2027-09-13'),
        },
      },
    };

    prisma.timetableEvent.findUnique.mockResolvedValueOnce(practice);
    prisma.timetableEvent.findMany
      .mockResolvedValueOnce([practice])
      .mockResolvedValueOnce([practice, otherCalendarLecture]);

    const failure = await service
      .preview(
        {
          ...input,
          eventId: 'practice-1',
          newDate: '2027-10-05',
          newPair: 2,
        },
        'teacher-1',
        Role.INSTRUCTOR,
      )
      .catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(ConflictException);
    expect((failure as ConflictException).getResponse()).toMatchObject({
      precedence: [
        expect.objectContaining({ code: 'PRACTICE_BEFORE_LECTURE' }),
      ],
    });
  });

  it('rejects moving a lecture after a dependent practical and translates serialization conflicts', async () => {
    const practical = {
      ...event,
      id: 'practical-1',
      teachingAssignmentId: 'assignment-prac',
      date: new Date('2027-10-06'),
      pair: 1,
      teachingTypeSnapshot: 'PRACTICAL',
      teachingAssignment: {
        ...event.teachingAssignment,
        teacherId: 'teacher-2',
      },
    };

    prisma.timetableEvent.findMany
      .mockResolvedValueOnce([event])
      .mockResolvedValueOnce([event, practical]);

    await expect(
      service.preview(
        { ...input, newDate: '2027-10-07', newPair: 2 },
        'teacher-1',
        Role.INSTRUCTOR,
      ),
    ).rejects.toThrow(ConflictException);

    prisma.user.findUnique.mockResolvedValue({ roles: ['ADMIN'] });
    prisma.$transaction
      .mockRejectedValueOnce({ code: 'P2034' })
      .mockRejectedValueOnce({ code: 'P2034' })
      .mockRejectedValueOnce({ code: 'P2034' });

    await expect(service.reschedule(input, 'admin-1')).rejects.toThrow(
      ConflictException,
    );
  });

  it('allows moving a lecture that a practical already precedes', async () => {
    const practical = {
      ...event,
      id: 'practical-1',
      teachingAssignmentId: 'assignment-prac',
      date: new Date('2027-10-01'),
      teachingTypeSnapshot: 'PRACTICAL',
    };

    prisma.timetableEvent.findMany
      .mockResolvedValueOnce([event])
      .mockResolvedValueOnce([event, practical]);

    await expect(
      service.preview(input, 'teacher-1', Role.INSTRUCTOR),
    ).resolves.toMatchObject({ changes: [{ eventId: 'event-1' }] });

    // Moving the first lecture past the second one changes which lecture is the earliest.
    const secondLecture = {
      ...event,
      id: 'event-2',
      date: new Date('2027-10-11'),
    };

    prisma.timetableEvent.findMany
      .mockResolvedValueOnce([event, secondLecture])
      .mockResolvedValueOnce([event, secondLecture, practical]);

    await expect(
      service.preview(
        { ...input, newDate: '2027-10-12' },
        'teacher-1',
        Role.INSTRUCTOR,
      ),
    ).resolves.toMatchObject({ changes: [{ eventId: 'event-1' }] });
  });

  it('blocks rescheduling a 6th pair onto a makeup Saturday due to SATURDAY_CAPACITY_EXCEEDED', async () => {
    const saturdayEvent = {
      ...event,
      teachingAssignment: {
        ...event.teachingAssignment,
        hasLateSlotAuthorization: true,
      },
      timetableVersion: {
        ...event.timetableVersion,
        semesterCalendar: {
          ...event.timetableVersion.semesterCalendar,
          makeupSaturdays: [{ date: '2027-10-09', followsWeekday: 1 }],
        },
      },
    };
    const existingSaturdayEvents = [1, 2, 3, 4, 5].map((pair) => ({
      ...saturdayEvent,
      id: `sat-event-${pair}`,
      teachingAssignmentId: `sat-assignment-${pair}`,
      date: new Date('2027-10-09'),
      pair,
      teacherIdSnapshot: `other-teacher-${pair}`,
      teachingAssignment: {
        ...saturdayEvent.teachingAssignment,
        teacherId: `other-teacher-${pair}`,
      },
    }));

    prisma.timetableEvent.findUnique.mockResolvedValueOnce(saturdayEvent);
    prisma.timetableEvent.findMany
      .mockResolvedValueOnce([saturdayEvent])
      .mockResolvedValueOnce([saturdayEvent, ...existingSaturdayEvents]);

    await expect(
      service.preview(
        {
          ...input,
          newDate: '2027-10-09',
          newPair: 6,
        },
        'teacher-1',
        Role.INSTRUCTOR,
      ),
    ).rejects.toThrow(ConflictException);
  });
});
