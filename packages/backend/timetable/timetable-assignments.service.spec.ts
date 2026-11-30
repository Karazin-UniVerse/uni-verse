import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { Role, TeachingType } from '@universe/database';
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

      mockPrisma.$transaction.mockRejectedValueOnce({ code: 'P2034' });
      await expect(
        service.updateTeachingAssignment('assign-1', {
          disciplineTitle: 'New',
        }),
      ).rejects.toThrow(ConflictException);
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
