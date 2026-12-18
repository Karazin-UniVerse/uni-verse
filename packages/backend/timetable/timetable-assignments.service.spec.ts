import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { Role, TeachingType, TimetableStatus } from '@universe/database';
import type { PrismaService } from '../prisma/prisma.service';
import { TimetableAssignmentsService } from './timetable-assignments.service';
import {
  TEACHER_SAFE_SELECT,
  TEACHING_ASSIGNMENT_INCLUDE,
} from './timetable.helpers';

describe('TimetableAssignmentsService', () => {
  const mockPrisma = {
    $executeRaw: jest.fn(),
    $transaction: jest.fn(),
    curriculumPlan: { findUnique: jest.fn() },
    academicSubgroup: { findUnique: jest.fn() },
    teachingAssignment: {
      create: jest.fn(),
      findUnique: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
      findMany: jest.fn(),
    },
    timetableEvent: {
      count: jest.fn(),
      findMany: jest.fn(),
      updateMany: jest.fn(),
    },
    teacherUnavailability: { findMany: jest.fn() },
    user: { findFirst: jest.fn() },
  };

  const service = new TimetableAssignmentsService(
    mockPrisma as unknown as PrismaService,
  );

  const validDto = {
    curriculumPlanId: 'plan-1',
    disciplineTitle: 'Calculus',
    teachingType: TeachingType.LECTURE,
    academicHours: 32,
    teacherId: 'teacher-1',
    groupId: 'group-1',
  };

  beforeEach(() => {
    jest.clearAllMocks();
    mockPrisma.$transaction.mockImplementation(async (callback) =>
      callback(mockPrisma),
    );
    mockPrisma.curriculumPlan.findUnique.mockResolvedValue({
      id: 'plan-1',
      isArchived: false,
    });
    mockPrisma.timetableEvent.count.mockResolvedValue(0);
    mockPrisma.timetableEvent.findMany.mockResolvedValue([]);
    mockPrisma.teacherUnavailability.findMany.mockResolvedValue([]);
    mockPrisma.user.findFirst.mockResolvedValue({ id: 'teacher-1' });
  });

  it('archives an assignment idempotently without deleting historical events', async () => {
    mockPrisma.teachingAssignment.updateMany
      .mockResolvedValueOnce({ count: 1 })
      .mockResolvedValueOnce({ count: 0 });

    await expect(
      service.deleteTeachingAssignment('assignment-1'),
    ).resolves.toEqual({ count: 1 });
    await expect(
      service.deleteTeachingAssignment('assignment-1'),
    ).resolves.toEqual({ count: 0 });
    expect(mockPrisma.teachingAssignment.updateMany).toHaveBeenCalledWith({
      where: { id: 'assignment-1', deletedAt: null },
      data: { deletedAt: expect.any(Date) },
    });
    expect(mockPrisma.$executeRaw).toHaveBeenCalledTimes(2);
  });

  it('queries plan and teacher lists with deletedAt: null and TEACHER_SAFE_SELECT', async () => {
    mockPrisma.teachingAssignment.findMany.mockResolvedValue([
      {
        id: 'assign-1',
        curriculumPlanId: 'plan-1',
        disciplineTitle: 'Calculus',
        teachingType: TeachingType.LECTURE,
        academicHours: 32,
        teacherId: 'teacher-1',
        isSaturdayOnly: false,
        hasLateSlotAuthorization: false,
        groupId: 'group-1',
        subgroupId: null,
        streamId: null,
        meetingUrl: null,
        teacher: {
          id: 'teacher-1',
          name: 'Prof Smith',
          roles: [Role.INSTRUCTOR],
        },
        group: null,
        subgroup: null,
        stream: null,
      },
    ]);

    await service.listTeachingAssignments('plan-1');
    await service.listTeacherAssignments('teacher-1');

    expect(mockPrisma.teachingAssignment.findMany).toHaveBeenNthCalledWith(1, {
      where: { curriculumPlanId: 'plan-1', deletedAt: null },
      include: TEACHING_ASSIGNMENT_INCLUDE,
      orderBy: { disciplineTitle: 'asc' },
    });
    expect(TEACHING_ASSIGNMENT_INCLUDE.teacher.select).toEqual(
      TEACHER_SAFE_SELECT,
    );
    expect(mockPrisma.teachingAssignment.findMany).toHaveBeenNthCalledWith(2, {
      where: { teacherId: 'teacher-1', deletedAt: null },
      include: TEACHING_ASSIGNMENT_INCLUDE,
      orderBy: { disciplineTitle: 'asc' },
    });
  });

  describe('createTeachingAssignment', () => {
    it('rejects missing participants, archived plans, stream+group mix, and missing subgroups', async () => {
      await expect(
        service.createTeachingAssignment({
          ...validDto,
          groupId: null,
        }),
      ).rejects.toThrow(BadRequestException);

      await expect(
        service.createTeachingAssignment({
          ...validDto,
          streamId: 'stream-1',
        }),
      ).rejects.toThrow(BadRequestException);

      mockPrisma.curriculumPlan.findUnique.mockResolvedValueOnce(null);
      await expect(service.createTeachingAssignment(validDto)).rejects.toThrow(
        BadRequestException,
      );

      mockPrisma.curriculumPlan.findUnique.mockResolvedValueOnce({
        id: 'plan-1',
        isArchived: true,
      });
      await expect(service.createTeachingAssignment(validDto)).rejects.toThrow(
        ConflictException,
      );

      mockPrisma.academicSubgroup.findUnique.mockResolvedValueOnce(null);
      await expect(
        service.createTeachingAssignment({
          ...validDto,
          groupId: null,
          subgroupId: 'sub-missing',
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('rejects a teacherId that does not belong to an instructor', async () => {
      mockPrisma.user.findFirst.mockResolvedValueOnce(null);

      await expect(service.createTeachingAssignment(validDto)).rejects.toThrow(
        new BadRequestException('Referenced record does not exist'),
      );
      expect(mockPrisma.user.findFirst).toHaveBeenCalledWith({
        where: { id: 'teacher-1', roles: { has: Role.INSTRUCTOR } },
        select: { id: true },
      });
      expect(mockPrisma.teachingAssignment.create).not.toHaveBeenCalled();
    });

    it('resolves parent groupId from subgroup and translates P2003 with generic message', async () => {
      mockPrisma.academicSubgroup.findUnique.mockResolvedValue({
        id: 'sub-1',
        academicGroupId: 'group-1',
      });
      mockPrisma.teachingAssignment.create.mockResolvedValueOnce({
        id: 'assign-1',
        ...validDto,
        subgroupId: 'sub-1',
        streamId: null,
        isSaturdayOnly: false,
        hasLateSlotAuthorization: false,
        meetingUrl: null,
        teacher: null,
        group: null,
        subgroup: null,
        stream: null,
      });

      const created = await service.createTeachingAssignment({
        ...validDto,
        groupId: null,
        subgroupId: 'sub-1',
      });

      expect(created.groupId).toBe('group-1');

      mockPrisma.teachingAssignment.create.mockRejectedValueOnce({
        code: 'P2003',
      });
      await expect(service.createTeachingAssignment(validDto)).rejects.toThrow(
        new BadRequestException('Referenced record does not exist'),
      );

      const dbFailure = new Error('Connection reset');

      mockPrisma.teachingAssignment.create.mockRejectedValueOnce(dbFailure);
      await expect(service.createTeachingAssignment(validDto)).rejects.toBe(
        dbFailure,
      );
    });
  });

  describe('updateTeachingAssignment', () => {
    const existing = {
      id: 'assign-1',
      curriculumPlanId: 'plan-1',
      disciplineTitle: 'Calculus',
      teachingType: TeachingType.LECTURE,
      academicHours: 32,
      teacherId: 'teacher-1',
      groupId: 'group-1',
      subgroupId: null,
      streamId: null,
      isSaturdayOnly: false,
      hasLateSlotAuthorization: false,
      meetingUrl: null,
      deletedAt: null,
    };

    const buildUpdatedRecord = (
      overrides: Record<string, unknown> = {},
    ): Record<string, unknown> => ({
      ...existing,
      teacher: null,
      group: null,
      subgroup: null,
      stream: null,
      ...overrides,
    });

    it('filters deletedAt: null and throws NotFoundException for archived assignments', async () => {
      mockPrisma.teachingAssignment.findUnique.mockResolvedValue(null);

      await expect(
        service.updateTeachingAssignment('assign-1', {
          disciplineTitle: 'New',
        }),
      ).rejects.toThrow(NotFoundException);
      expect(mockPrisma.teachingAssignment.findUnique).toHaveBeenCalledWith({
        where: { id: 'assign-1', deletedAt: null },
      });
    });

    it('blocks layout changes when published classes exist and translates P2034', async () => {
      mockPrisma.teachingAssignment.findUnique.mockResolvedValue(existing);
      mockPrisma.timetableEvent.count.mockResolvedValue(2);

      await expect(
        service.updateTeachingAssignment('assign-1', { academicHours: 36 }),
      ).rejects.toThrow(ConflictException);

      mockPrisma.$transaction
        .mockRejectedValueOnce({ code: 'P2034' })
        .mockRejectedValueOnce({ code: 'P2034' })
        .mockRejectedValueOnce({ code: 'P2034' });
      await expect(
        service.updateTeachingAssignment('assign-1', {
          disciplineTitle: 'New',
        }),
      ).rejects.toThrow(ConflictException);
    });

    it('rejects clearing all targets and switches cleanly between group and stream targets', async () => {
      mockPrisma.teachingAssignment.findUnique.mockResolvedValue(existing);

      await expect(
        service.updateTeachingAssignment('assign-1', {
          groupId: null,
          subgroupId: null,
          streamId: null,
        }),
      ).rejects.toThrow(BadRequestException);

      mockPrisma.teachingAssignment.update.mockResolvedValueOnce(
        buildUpdatedRecord({ groupId: null, streamId: 'stream-1' }),
      );

      const switchedToStream = await service.updateTeachingAssignment(
        'assign-1',
        { streamId: 'stream-1' },
      );

      expect(switchedToStream.streamId).toBe('stream-1');
      expect(switchedToStream.groupId).toBeNull();

      mockPrisma.teachingAssignment.findUnique.mockResolvedValueOnce({
        ...existing,
        groupId: null,
        streamId: 'stream-1',
      });
      mockPrisma.teachingAssignment.update.mockResolvedValueOnce(
        buildUpdatedRecord({ groupId: 'group-2', streamId: null }),
      );

      const switchedToGroup = await service.updateTeachingAssignment(
        'assign-1',
        { groupId: 'group-2' },
      );

      expect(switchedToGroup.groupId).toBe('group-2');
      expect(switchedToGroup.streamId).toBeNull();
    });

    it('updates all mutable fields, renames upcoming classes only and retypes drafts', async () => {
      mockPrisma.teachingAssignment.findUnique.mockResolvedValue(existing);
      mockPrisma.timetableEvent.findMany.mockResolvedValueOnce([
        {
          id: 'evt-upcoming',
          date: new Date('2099-10-05T00:00:00.000Z'),
          pair: 1,
        },
        { id: 'evt-past', date: new Date('2020-01-06T00:00:00.000Z'), pair: 1 },
      ]);
      mockPrisma.teachingAssignment.update.mockResolvedValueOnce(
        buildUpdatedRecord({
          curriculumPlanId: 'plan-2',
          disciplineTitle: 'Advanced Calculus',
          teachingType: TeachingType.PRACTICAL,
          academicHours: 48,
          isSaturdayOnly: true,
          hasLateSlotAuthorization: true,
          meetingUrl: null,
        }),
      );

      const updated = await service.updateTeachingAssignment('assign-1', {
        curriculumPlanId: 'plan-2',
        disciplineTitle: 'Advanced Calculus',
        teachingType: TeachingType.PRACTICAL,
        academicHours: 48,
        isSaturdayOnly: true,
        hasLateSlotAuthorization: true,
        meetingUrl: '',
      });

      expect(updated.disciplineTitle).toBe('Advanced Calculus');
      expect(mockPrisma.timetableEvent.updateMany).toHaveBeenCalledWith({
        where: { id: { in: ['evt-upcoming'] } },
        data: { disciplineTitleSnapshot: 'Advanced Calculus' },
      });
      expect(mockPrisma.timetableEvent.updateMany).toHaveBeenCalledWith({
        where: {
          teachingAssignmentId: 'assign-1',
          timetableVersion: { status: TimetableStatus.DRAFT },
        },
        data: { teachingTypeSnapshot: TeachingType.PRACTICAL },
      });
      expect(mockPrisma.teachingAssignment.update).toHaveBeenCalledWith({
        where: { id: 'assign-1' },
        data: {
          groupId: 'group-1',
          subgroupId: null,
          streamId: null,
          curriculumPlanId: 'plan-2',
          disciplineTitle: 'Advanced Calculus',
          teachingType: TeachingType.PRACTICAL,
          academicHours: 48,
          isSaturdayOnly: true,
          hasLateSlotAuthorization: true,
          meetingUrl: null,
        },
        include: TEACHING_ASSIGNMENT_INCLUDE,
      });
    });

    it('rejects moving an assignment to a missing or archived curriculum plan', async () => {
      mockPrisma.teachingAssignment.findUnique.mockResolvedValue(existing);
      mockPrisma.curriculumPlan.findUnique.mockResolvedValueOnce(null);

      await expect(
        service.updateTeachingAssignment('assign-1', {
          curriculumPlanId: 'plan-missing',
        }),
      ).rejects.toThrow(BadRequestException);

      mockPrisma.curriculumPlan.findUnique.mockResolvedValueOnce({
        id: 'plan-archived',
        isArchived: true,
      });

      await expect(
        service.updateTeachingAssignment('assign-1', {
          curriculumPlanId: 'plan-archived',
        }),
      ).rejects.toThrow(ConflictException);
      expect(mockPrisma.teachingAssignment.update).not.toHaveBeenCalled();
    });

    it('rejects a non-instructor teacherId but allows unassigning the teacher', async () => {
      mockPrisma.teachingAssignment.findUnique.mockResolvedValue(existing);
      mockPrisma.user.findFirst.mockResolvedValueOnce(null);

      await expect(
        service.updateTeachingAssignment('assign-1', {
          teacherId: 'student-1',
        }),
      ).rejects.toThrow(BadRequestException);
      expect(mockPrisma.user.findFirst).toHaveBeenCalledWith({
        where: { id: 'student-1', roles: { has: Role.INSTRUCTOR } },
        select: { id: true },
      });
      expect(mockPrisma.teachingAssignment.update).not.toHaveBeenCalled();

      mockPrisma.user.findFirst.mockClear();
      mockPrisma.teachingAssignment.update.mockResolvedValueOnce(
        buildUpdatedRecord({ teacherId: null }),
      );

      await service.updateTeachingAssignment('assign-1', { teacherId: null });

      expect(mockPrisma.user.findFirst).not.toHaveBeenCalled();
    });

    it('reassigns upcoming teacher events across versions when conflict-free and blocks conflicts', async () => {
      const futureDate = new Date('2099-10-05T00:00:00.000Z');
      const pastDate = new Date('2020-01-06T00:00:00.000Z');
      const makeEvent = (
        id: string,
        overrides: Record<string, unknown> = {},
      ): Record<string, unknown> => ({
        id,
        teachingAssignmentId: 'assign-1',
        timetableVersionId: 'ver-pub-1',
        date: futureDate,
        pair: 1,
        pairSpan: 1,
        teachingTypeSnapshot: TeachingType.LECTURE,
        disciplineTitleSnapshot: 'Calculus',
        teacherIdSnapshot: 'teacher-1',
        teachingAssignment: {
          curriculumPlanId: 'plan-1',
          teachingType: TeachingType.LECTURE,
          disciplineTitle: 'Calculus',
          groupId: 'group-1',
          subgroupId: null,
          streamId: null,
          hasLateSlotAuthorization: false,
          isSaturdayOnly: false,
          curriculumPlan: { studySemester: 1 },
          group: null,
          subgroup: null,
          stream: null,
        },
        timetableVersion: {
          id: 'ver-pub-1',
          status: TimetableStatus.PUBLISHED,
          semesterCalendarId: 'cal-1',
          automaticMakeupDates: [],
          semesterCalendar: { makeupSaturdays: [] },
        },
        ...overrides,
      });

      mockPrisma.teachingAssignment.findUnique.mockResolvedValue(existing);
      mockPrisma.teachingAssignment.update.mockResolvedValue(
        buildUpdatedRecord({ teacherId: 'teacher-2' }),
      );

      // 1. No upcoming events -> returns early without loading occupancy or updating snapshots
      mockPrisma.timetableEvent.findMany.mockResolvedValueOnce([
        makeEvent('evt-past', { date: pastDate }),
      ]);

      await service.updateTeachingAssignment('assign-1', {
        teacherId: 'teacher-2',
      });
      expect(mockPrisma.timetableEvent.findMany).toHaveBeenCalledTimes(1);
      expect(mockPrisma.timetableEvent.findMany).toHaveBeenCalledWith({
        where: {
          teachingAssignmentId: 'assign-1',
          isCancelled: false,
          date: { gte: expect.any(Date) },
          timetableVersion: {
            status: {
              in: [TimetableStatus.PUBLISHED, TimetableStatus.DRAFT],
            },
          },
        },
        select: { id: true, date: true, pair: true },
      });
      expect(mockPrisma.timetableEvent.updateMany).not.toHaveBeenCalled();

      // 2. Upcoming events across draft + published versions with no conflicts -> updates snapshots
      const draftEvent = makeEvent('evt-draft-1', {
        timetableVersionId: 'ver-draft-1',
        pair: 3,
        timetableVersion: {
          id: 'ver-draft-1',
          status: TimetableStatus.DRAFT,
          semesterCalendarId: 'cal-1',
          automaticMakeupDates: [],
          semesterCalendar: { makeupSaturdays: [] },
        },
      });

      mockPrisma.timetableEvent.findMany.mockResolvedValueOnce([
        makeEvent('evt-future-1'),
        makeEvent('evt-future-2', { pair: 2 }),
        draftEvent,
      ]);
      mockPrisma.timetableEvent.findMany.mockResolvedValueOnce([
        makeEvent('evt-future-1'),
        makeEvent('evt-future-2', { pair: 2 }),
        draftEvent,
        makeEvent('evt-other-plan', {
          teachingAssignmentId: 'assign-2',
          timetableVersionId: 'ver-pub-2',
          pair: 4,
          teacherIdSnapshot: 'teacher-2',
          teachingAssignment: {
            curriculumPlanId: 'plan-2',
            teachingType: TeachingType.LECTURE,
            disciplineTitle: 'Physics',
            groupId: 'group-2',
            subgroupId: null,
            streamId: null,
            hasLateSlotAuthorization: false,
            isSaturdayOnly: false,
            curriculumPlan: { studySemester: 1 },
            group: null,
            subgroup: null,
            stream: null,
          },
          timetableVersion: {
            id: 'ver-pub-2',
            status: TimetableStatus.PUBLISHED,
            semesterCalendarId: 'cal-2',
            automaticMakeupDates: [],
            semesterCalendar: { makeupSaturdays: [] },
          },
        }),
      ]);

      await service.updateTeachingAssignment('assign-1', {
        teacherId: 'teacher-2',
      });

      expect(mockPrisma.timetableEvent.updateMany).toHaveBeenCalledWith({
        where: {
          id: {
            in: expect.arrayContaining([
              'evt-future-1',
              'evt-future-2',
              'evt-draft-1',
            ]),
          },
        },
        data: { teacherIdSnapshot: 'teacher-2' },
      });

      // 3. Replacement teacher already booked at the same slot -> ConflictException
      mockPrisma.timetableEvent.findMany.mockResolvedValueOnce([
        makeEvent('evt-conflict-target', { pair: 1 }),
      ]);
      mockPrisma.timetableEvent.findMany.mockResolvedValueOnce([
        makeEvent('evt-conflict-target', { pair: 1 }),
        makeEvent('evt-existing-booking', {
          teachingAssignmentId: 'assign-other',
          timetableVersionId: 'ver-pub-2',
          pair: 1,
          teacherIdSnapshot: 'teacher-2',
          teachingAssignment: {
            curriculumPlanId: 'plan-2',
            teachingType: TeachingType.LECTURE,
            disciplineTitle: 'Physics',
            groupId: 'group-2',
            subgroupId: null,
            streamId: null,
            hasLateSlotAuthorization: false,
            isSaturdayOnly: false,
            curriculumPlan: { studySemester: 1 },
            group: null,
            subgroup: null,
            stream: null,
          },
          timetableVersion: {
            id: 'ver-pub-2',
            status: TimetableStatus.PUBLISHED,
            semesterCalendarId: 'cal-2',
            automaticMakeupDates: [],
            semesterCalendar: { makeupSaturdays: [] },
          },
        }),
      ]);

      await expect(
        service.updateTeachingAssignment('assign-1', {
          teacherId: 'teacher-2',
        }),
      ).rejects.toThrow(ConflictException);

      // 4. A student overlap that existed before the change does not block a free teacher
      mockPrisma.timetableEvent.updateMany.mockClear();
      mockPrisma.timetableEvent.findMany.mockResolvedValueOnce([
        makeEvent('evt-overlapped', { pair: 1 }),
      ]);
      mockPrisma.timetableEvent.findMany.mockResolvedValueOnce([
        makeEvent('evt-overlapped', { pair: 1 }),
        makeEvent('evt-same-group', {
          teachingAssignmentId: 'assign-other',
          timetableVersionId: 'ver-pub-2',
          pair: 1,
          teacherIdSnapshot: 'teacher-3',
          teachingAssignment: {
            curriculumPlanId: 'plan-2',
            teachingType: TeachingType.LECTURE,
            disciplineTitle: 'Physics',
            groupId: 'group-1',
            subgroupId: null,
            streamId: null,
            hasLateSlotAuthorization: false,
            isSaturdayOnly: false,
            curriculumPlan: { studySemester: 1 },
            group: null,
            subgroup: null,
            stream: null,
          },
          timetableVersion: {
            id: 'ver-pub-2',
            status: TimetableStatus.PUBLISHED,
            semesterCalendarId: 'cal-2',
            automaticMakeupDates: [],
            semesterCalendar: { makeupSaturdays: [] },
          },
        }),
      ]);

      await service.updateTeachingAssignment('assign-1', {
        teacherId: 'teacher-2',
      });

      expect(mockPrisma.timetableEvent.updateMany).toHaveBeenCalledWith({
        where: { id: { in: ['evt-overlapped'] } },
        data: { teacherIdSnapshot: 'teacher-2' },
      });

      // 5. Unassigning the teacher skips the occupancy-based conflict check
      mockPrisma.timetableEvent.findMany.mockClear();
      mockPrisma.timetableEvent.updateMany.mockClear();
      mockPrisma.timetableEvent.findMany.mockResolvedValueOnce([
        makeEvent('evt-unassign', { pair: 1 }),
      ]);

      await service.updateTeachingAssignment('assign-1', { teacherId: null });

      expect(mockPrisma.timetableEvent.findMany).toHaveBeenCalledTimes(1);
      expect(mockPrisma.timetableEvent.updateMany).toHaveBeenCalledWith({
        where: { id: { in: ['evt-unassign'] } },
        data: { teacherIdSnapshot: null },
      });

      // 6. Old and new teacher both unavailable at the slot -> the new teacher's conflict blocks
      mockPrisma.timetableEvent.updateMany.mockClear();
      mockPrisma.timetableEvent.findMany
        .mockResolvedValueOnce([makeEvent('evt-unavailable', { pair: 1 })])
        .mockResolvedValueOnce([makeEvent('evt-unavailable', { pair: 1 })]);
      mockPrisma.teacherUnavailability.findMany.mockResolvedValueOnce(
        ['teacher-1', 'teacher-2'].map((teacherId) => ({
          teacherId,
          date: futureDate,
          pair: 1,
          isConfirmed: true,
        })),
      );

      await expect(
        service.updateTeachingAssignment('assign-1', {
          teacherId: 'teacher-2',
        }),
      ).rejects.toThrow(ConflictException);
      expect(mockPrisma.timetableEvent.updateMany).not.toHaveBeenCalled();
    });
  });

  describe('updateMeetingUrl', () => {
    it('filters deletedAt: null and blocks revoked instructors even if teacherId matches', async () => {
      mockPrisma.teachingAssignment.findUnique.mockResolvedValueOnce(null);
      await expect(
        service.updateMeetingUrl({
          assignmentId: 'assign-1',
          meetingUrl: 'https://meet.google.com/abc',
          userId: 'teacher-1',
          roles: [Role.INSTRUCTOR],
        }),
      ).rejects.toThrow(NotFoundException);
      expect(mockPrisma.teachingAssignment.findUnique).toHaveBeenCalledWith({
        where: { id: 'assign-1', deletedAt: null },
      });

      mockPrisma.teachingAssignment.findUnique.mockResolvedValueOnce({
        id: 'assign-1',
        teacherId: 'teacher-1',
        deletedAt: null,
      });
      await expect(
        service.updateMeetingUrl({
          assignmentId: 'assign-1',
          meetingUrl: 'https://meet.google.com/abc',
          userId: 'teacher-1',
          roles: [Role.OPPORTUNITIES_USER],
        }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('updates meetingUrl for assigned instructor or admin', async () => {
      mockPrisma.teachingAssignment.findUnique.mockResolvedValue({
        id: 'assign-1',
        teacherId: 'teacher-1',
        deletedAt: null,
      });
      mockPrisma.teachingAssignment.update.mockResolvedValue({
        id: 'assign-1',
        curriculumPlanId: 'plan-1',
        disciplineTitle: 'Calculus',
        teachingType: TeachingType.LECTURE,
        academicHours: 32,
        teacherId: 'teacher-1',
        groupId: 'group-1',
        subgroupId: null,
        streamId: null,
        isSaturdayOnly: false,
        hasLateSlotAuthorization: false,
        meetingUrl: 'https://meet.google.com/abc',
        teacher: null,
        group: null,
        subgroup: null,
        stream: null,
      });

      const updated = await service.updateMeetingUrl({
        assignmentId: 'assign-1',
        meetingUrl: 'https://meet.google.com/abc',
        userId: 'teacher-1',
        roles: [Role.INSTRUCTOR],
      });

      expect(updated.meetingUrl).toBe('https://meet.google.com/abc');
    });
  });
});
