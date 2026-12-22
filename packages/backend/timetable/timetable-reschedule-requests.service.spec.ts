import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { TimetableRescheduleRequestsService } from './timetable-reschedule-requests.service';
import { TimetableReschedulingService } from './timetable-rescheduling.service';

describe('TimetableRescheduleRequestsService', () => {
  const tx = {
    user: { findUnique: jest.fn() },
    timetableEvent: { findMany: jest.fn() },
    timetableRescheduleRequest: {
      findUnique: jest.fn(),
      update: jest.fn(),
      create: jest.fn(),
      findMany: jest.fn(),
      count: jest.fn(),
    },
    $executeRaw: jest.fn(),
  };
  const prisma = {
    ...tx,
    $transaction: jest.fn(async (arg: unknown) =>
      typeof arg === 'function'
        ? arg(tx)
        : Promise.all(arg as Promise<unknown>[]),
    ),
  };
  const rescheduling = { buildProposal: jest.fn(), apply: jest.fn() };
  const service = new TimetableRescheduleRequestsService(
    prisma as unknown as PrismaService,
    rescheduling as unknown as TimetableReschedulingService,
  );

  const baseRequest = {
    id: 'request-1',
    requesterId: 'teacher-1',
    eventId: 'event-1',
    newDate: new Date('2027-10-05'),
    newPair: 2,
    scope: 'ONCE',
    reason: 'Conference',
    status: 'PENDING',
    createdAt: new Date('2027-10-01T00:00:00Z'),
    decidedAt: null,
    decisionExplanation: null,
    requester: { name: 'Teacher' },
    event: {
      disciplineTitleSnapshot: 'Calculus',
      teachingAssignment: { disciplineTitle: 'Calculus' },
    },
    occurrences: [
      {
        eventId: 'event-1',
        oldDate: new Date('2027-10-04'),
        oldPair: 1,
        newDate: new Date('2027-10-05'),
        newPair: 2,
        sourceContext: { id: 'event-1' },
      },
    ],
  };

  beforeEach(() => {
    jest.clearAllMocks();
    tx.user.findUnique.mockResolvedValue({ roles: ['ADMIN'] });
    tx.timetableEvent.findMany.mockResolvedValue([{ id: 'event-1' }]);
  });

  it('rejects a pending request without acquiring global write lock', async () => {
    tx.timetableRescheduleRequest.findUnique.mockResolvedValue(baseRequest);
    tx.timetableRescheduleRequest.update.mockResolvedValue({
      ...baseRequest,
      status: 'REJECTED',
      decidedAt: new Date('2027-10-02T00:00:00Z'),
      decisionExplanation: 'Room unavailable',
    });

    const rejected = await service.reject(
      'request-1',
      'admin-1',
      'Room unavailable',
    );

    expect(rejected.status).toBe('REJECTED');
    expect(rejected.decisionExplanation).toBe('Room unavailable');
    expect(tx.$executeRaw).not.toHaveBeenCalled();
    expect(rescheduling.apply).not.toHaveBeenCalled();
  });

  it('refuses a second decision or missing request', async () => {
    tx.timetableRescheduleRequest.findUnique.mockResolvedValueOnce(null);
    await expect(
      service.reject('missing-req', 'admin-1', 'Missing'),
    ).rejects.toThrow(NotFoundException);

    tx.timetableRescheduleRequest.findUnique.mockResolvedValueOnce({
      status: 'APPROVED',
    });

    await expect(
      service.reject('request-1', 'admin-1', 'Not possible'),
    ).rejects.toThrow(ConflictException);
    expect(tx.timetableRescheduleRequest.update).not.toHaveBeenCalled();
  });

  it('rejects instructor decisions', async () => {
    tx.user.findUnique.mockResolvedValue({ roles: ['INSTRUCTOR'] });

    await expect(
      service.reject('request-1', 'teacher-1', 'Not possible'),
    ).rejects.toThrow(ForbiddenException);
  });

  it('approves a pending request atomically, ignores calendar updatedAt in sourceContext, and translates serialization conflicts', async () => {
    tx.timetableRescheduleRequest.findUnique.mockResolvedValue(baseRequest);
    rescheduling.buildProposal.mockResolvedValue({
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
    tx.timetableRescheduleRequest.update.mockResolvedValue({
      ...baseRequest,
      status: 'APPROVED',
      decidedAt: new Date('2027-10-02T00:00:00Z'),
    });

    const approved = await service.approve('request-1', 'admin-1');

    expect(approved.status).toBe('APPROVED');
    expect(tx.$executeRaw).toHaveBeenCalled();
    expect(tx.timetableEvent.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        select: expect.objectContaining({
          timetableVersion: expect.objectContaining({
            select: expect.objectContaining({
              semesterCalendar: {
                select: {
                  id: true,
                  startDate: true,
                  teachingWeeks: true,
                  excludedDates: true,
                  makeupSaturdays: true,
                },
              },
            }),
          }),
        }),
      }),
    );
    expect(rescheduling.buildProposal).toHaveBeenCalledWith(
      expect.objectContaining({
        actorId: 'teacher-1',
        actorRole: 'INSTRUCTOR',
      }),
    );
    expect(rescheduling.apply).toHaveBeenCalledWith(
      expect.objectContaining({
        actorId: 'admin-1',
        reason: 'Conference',
        requestId: 'request-1',
      }),
    );

    prisma.$transaction
      .mockRejectedValueOnce({ code: 'P2034' })
      .mockRejectedValueOnce({ code: 'P2034' })
      .mockRejectedValueOnce({ code: 'P2034' });
    await expect(service.approve('request-1', 'admin-1')).rejects.toThrow(
      ConflictException,
    );
  });

  it('rejects stale approvals when source context or series membership changes', async () => {
    tx.timetableRescheduleRequest.findUnique.mockResolvedValue({
      ...baseRequest,
      scope: 'SERIES',
      occurrences: [
        {
          ...baseRequest.occurrences[0],
          sourceContext: { id: 'event-1', version: 1 },
        },
      ],
    });
    tx.timetableEvent.findMany.mockResolvedValue([
      { id: 'event-1', version: 2 },
    ]);

    await expect(service.approve('request-1', 'admin-1')).rejects.toThrow(
      ConflictException,
    );
    expect(rescheduling.apply).not.toHaveBeenCalled();
  });

  it('rejects approval when series changes after request creation', async () => {
    tx.timetableRescheduleRequest.findUnique.mockResolvedValue(baseRequest);
    rescheduling.buildProposal.mockResolvedValue({
      changes: [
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
      ],
    });

    await expect(service.approve('request-1', 'admin-1')).rejects.toThrow(
      ConflictException,
    );
    expect(rescheduling.apply).not.toHaveBeenCalled();
  });

  it('matches JSON-serialized Date fields and arrays in sourceContext on approval', async () => {
    const eventDate = new Date('2026-10-12T00:00:00.000Z');
    const startDate = new Date('2026-09-01T00:00:00.000Z');

    tx.timetableRescheduleRequest.findUnique.mockResolvedValue({
      ...baseRequest,
      occurrences: [
        {
          ...baseRequest.occurrences[0],
          sourceContext: {
            id: 'event-1',
            date: eventDate.toISOString(),
            timetableVersion: {
              semesterCalendar: { startDate: startDate.toISOString() },
              automaticMakeupDates: ['2026-10-17'],
            },
          },
        },
      ],
    });
    tx.timetableEvent.findMany.mockResolvedValue([
      {
        id: 'event-1',
        date: eventDate,
        optionalUnused: undefined,
        timetableVersion: {
          semesterCalendar: { startDate },
          automaticMakeupDates: ['2026-10-17'],
        },
      },
    ]);
    tx.timetableRescheduleRequest.update.mockResolvedValue({
      ...baseRequest,
      status: 'APPROVED',
      decidedAt: new Date('2026-10-02T10:00:00.000Z'),
    });
    rescheduling.buildProposal.mockResolvedValueOnce({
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

    await expect(
      service.approve('request-1', 'admin-1'),
    ).resolves.toMatchObject({
      status: 'APPROVED',
    });
    expect(rescheduling.apply).toHaveBeenCalledTimes(1);
  });

  it.each([new BadRequestException('stale'), new ForbiddenException('stale')])(
    'turns a stale proposal failure on approval into a 409',
    async (failure) => {
      tx.timetableRescheduleRequest.findUnique.mockResolvedValue(baseRequest);
      rescheduling.buildProposal.mockRejectedValue(failure);

      await expect(service.approve('request-1', 'admin-1')).rejects.toThrow(
        ConflictException,
      );
      expect(rescheduling.apply).not.toHaveBeenCalled();
    },
  );

  it('creates a pending request with occurrence snapshots without mutating events', async () => {
    const input = {
      eventId: 'event-1',
      newDate: '2027-10-05',
      newPair: 2,
      scope: 'SERIES' as const,
      reason: 'Conference',
    };

    rescheduling.buildProposal.mockResolvedValue({
      changes: [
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
      ],
    });
    tx.timetableEvent.findMany.mockResolvedValue([
      { id: 'event-1' },
      { id: 'event-2' },
    ]);
    tx.timetableRescheduleRequest.create.mockResolvedValue({
      ...baseRequest,
      id: 'req-new',
    });

    const response = await service.create('teacher-1', input);

    expect(response.status).toBe('PENDING');
    expect(rescheduling.apply).not.toHaveBeenCalled();
    expect(tx.timetableRescheduleRequest.count).toHaveBeenCalledWith({
      where: {
        status: 'PENDING',
        occurrences: {
          some: { eventId: { in: ['event-1', 'event-2'] } },
        },
      },
    });

    tx.timetableRescheduleRequest.create.mockClear();
    tx.timetableRescheduleRequest.count.mockResolvedValueOnce(1);

    await expect(service.create('teacher-1', input)).rejects.toThrow(
      new ConflictException(
        'A pending rescheduling request already exists for this event',
      ),
    );
    expect(tx.timetableRescheduleRequest.create).not.toHaveBeenCalled();
  });

  it('handles missing event context and foreign key violations on create', async () => {
    const input = {
      eventId: 'event-1',
      newDate: '2027-10-05',
      newPair: 2,
      scope: 'ONCE' as const,
      reason: 'Conference',
    };

    rescheduling.buildProposal.mockResolvedValue({
      changes: [
        {
          eventId: 'event-missing',
          oldDate: '2027-10-04',
          oldPair: 1,
          newDate: '2027-10-05',
          newPair: 2,
        },
      ],
    });
    await expect(service.create('teacher-1', input)).rejects.toThrow(
      NotFoundException,
    );

    prisma.$transaction.mockRejectedValueOnce({ code: 'P2003' });
    await expect(service.create('teacher-1', input)).rejects.toThrow(
      BadRequestException,
    );
  });

  it('lists requests scoped by instructor or for admin review with pagination', async () => {
    await expect(service.listMine('non-teacher', {})).rejects.toThrow(
      ForbiddenException,
    );

    tx.user.findUnique.mockResolvedValue({ roles: ['INSTRUCTOR'] });
    tx.timetableRescheduleRequest.findMany.mockResolvedValue([]);
    tx.timetableRescheduleRequest.count.mockResolvedValue(0);

    await expect(
      service.listMine('teacher-1', {
        page: 2,
        pageSize: 10,
        status: 'PENDING',
      }),
    ).resolves.toEqual({ items: [], total: 0, page: 2, pageSize: 10 });
    expect(tx.timetableRescheduleRequest.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { requesterId: 'teacher-1', status: 'PENDING' },
      }),
    );

    await expect(service.listForReview({})).resolves.toEqual({
      items: [],
      total: 0,
      page: 1,
      pageSize: 20,
    });
  });
});
