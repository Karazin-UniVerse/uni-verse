import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { Role, TeachingType } from '@universe/database';
import type { PrismaService } from '../prisma/prisma.service';
import { TimetableCatalogService } from './timetable-catalog.service';
import { TEACHER_SAFE_SELECT } from './timetable.helpers';

describe('TimetableCatalogService', () => {
  const mockPrisma = {
    $executeRaw: jest.fn(),
    $transaction: jest.fn(),
    academicGroup: { create: jest.fn(), findMany: jest.fn() },
    academicStream: { findMany: jest.fn() },
    user: { findMany: jest.fn() },
    curriculumPlan: {
      create: jest.fn(),
      findMany: jest.fn(),
      findUnique: jest.fn(),
    },
    semesterCalendar: { findUnique: jest.fn(), upsert: jest.fn() },
    timetableEvent: { findMany: jest.fn() },
  };

  const service = new TimetableCatalogService(
    mockPrisma as unknown as PrismaService,
  );

  beforeEach(() => {
    jest.clearAllMocks();
    mockPrisma.$transaction.mockImplementation(async (callback) =>
      callback(mockPrisma),
    );
    mockPrisma.timetableEvent.findMany.mockResolvedValue([]);
  });

  describe('academic groups and streams', () => {
    it('creates an academic group with subgroups and handles P2002 conflicts', async () => {
      const dto = {
        code: 'CS-101',
        degreeLevel: 'BACHELOR' as const,
        studyForm: 'FULL_TIME' as const,
        entryYear: 2026,
        academicYear: '2026/2027',
        subgroups: ['A', 'B'],
      };

      mockPrisma.academicGroup.create.mockResolvedValueOnce({
        id: 'group-1',
        ...dto,
        subgroups: [
          { id: 'sub-1', name: 'A', academicGroupId: 'group-1' },
          { id: 'sub-2', name: 'B', academicGroupId: 'group-1' },
        ],
      });

      const created = await service.createAcademicGroup(dto);

      expect(created.code).toBe('CS-101');
      expect(created.subgroups).toHaveLength(2);

      mockPrisma.academicGroup.create.mockRejectedValueOnce({ code: 'P2002' });
      await expect(service.createAcademicGroup(dto)).rejects.toThrow(
        ConflictException,
      );
    });

    it('rejects nonconsecutive academicYear when creating an academic group without writing', async () => {
      await expect(
        service.createAcademicGroup({
          code: 'CS-101',
          degreeLevel: 'BACHELOR' as const,
          studyForm: 'FULL_TIME' as const,
          entryYear: 2026,
          academicYear: '2026/2020',
        }),
      ).rejects.toThrow(BadRequestException);
      expect(mockPrisma.academicGroup.create).not.toHaveBeenCalled();
    });

    it('lists academic groups, streams, and safe teachers', async () => {
      mockPrisma.academicGroup.findMany.mockResolvedValue([
        {
          id: 'g-1',
          code: 'CS-101',
          degreeLevel: 'BACHELOR',
          studyForm: 'FULL_TIME',
          entryYear: 2026,
          academicYear: '2026/2027',
          subgroups: [],
        },
      ]);
      mockPrisma.academicStream.findMany.mockResolvedValue([
        { id: 's-1', name: 'CS Stream' },
      ]);
      mockPrisma.user.findMany.mockResolvedValue([
        { id: 't-1', name: 'Dr. Smith', roles: [Role.INSTRUCTOR] },
      ]);

      await expect(service.listAcademicGroups()).resolves.toHaveLength(1);
      await expect(service.listAcademicStreams()).resolves.toEqual([
        { id: 's-1', name: 'CS Stream' },
      ]);
      await expect(service.listTeachers()).resolves.toEqual([
        { id: 't-1', name: 'Dr. Smith', roles: [Role.INSTRUCTOR] },
      ]);
      expect(mockPrisma.user.findMany).toHaveBeenCalledWith({
        where: { roles: { has: Role.INSTRUCTOR } },
        select: TEACHER_SAFE_SELECT,
        orderBy: { name: 'asc' },
      });
    });
  });

  describe('curriculum plans', () => {
    it('creates a curriculum plan and rejects mismatched studySemester parity', async () => {
      mockPrisma.curriculumPlan.create.mockResolvedValue({
        id: 'plan-1',
        faculty: 'CS',
        title: 'CS 2nd year',
        academicYear: '2026/2027',
        semester: 1,
        studySemester: 3,
        isDraft: true,
      });

      const created = await service.createCurriculumPlan({
        faculty: 'CS',
        title: 'CS 2nd year',
        academicYear: '2026/2027',
        semester: 1,
        studySemester: 3,
      });

      expect(created.studySemester).toBe(3);
      expect(mockPrisma.curriculumPlan.create).toHaveBeenCalledWith({
        data: {
          faculty: 'CS',
          title: 'CS 2nd year',
          academicYear: '2026/2027',
          semester: 1,
          studySemester: 3,
          isDraft: true,
        },
      });

      await expect(
        service.createCurriculumPlan({
          faculty: 'CS',
          title: 'Bad parity',
          academicYear: '2026/2027',
          semester: 1,
          studySemester: 4,
        }),
      ).rejects.toThrow(BadRequestException);

      mockPrisma.curriculumPlan.create.mockClear();
      await expect(
        service.createCurriculumPlan({
          faculty: 'CS',
          title: 'Bad year',
          academicYear: '2026/2020',
          semester: 1,
        }),
      ).rejects.toThrow(BadRequestException);
      expect(mockPrisma.curriculumPlan.create).not.toHaveBeenCalled();
    });

    it('lists active plans and gets a plan with non-archived assignments', async () => {
      mockPrisma.curriculumPlan.findMany.mockResolvedValue([
        {
          id: 'plan-1',
          faculty: 'CS',
          title: 'Plan 1',
          academicYear: '2026/2027',
          semester: 1,
          studySemester: null,
          isDraft: true,
        },
      ]);

      await expect(service.listCurriculumPlans()).resolves.toHaveLength(1);
      expect(mockPrisma.curriculumPlan.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { isArchived: false } }),
      );

      mockPrisma.curriculumPlan.findUnique.mockResolvedValueOnce(null);
      await expect(service.getCurriculumPlan('missing')).rejects.toThrow(
        NotFoundException,
      );

      mockPrisma.curriculumPlan.findUnique.mockResolvedValueOnce({
        id: 'plan-1',
        faculty: 'CS',
        title: 'Plan 1',
        academicYear: '2026/2027',
        semester: 1,
        studySemester: null,
        isDraft: true,
        teachingAssignments: [
          {
            id: 'assign-1',
            curriculumPlanId: 'plan-1',
            disciplineTitle: 'Algorithms',
            teachingType: TeachingType.LECTURE,
            academicHours: 32,
            teacherId: null,
            isSaturdayOnly: false,
            hasLateSlotAuthorization: false,
            groupId: 'group-1',
            subgroupId: null,
            streamId: null,
            meetingUrl: null,
            teacher: null,
            group: null,
            subgroup: null,
            stream: null,
          },
        ],
      });

      const plan = await service.getCurriculumPlan('plan-1');

      expect(plan.teachingAssignments).toHaveLength(1);
      expect(mockPrisma.curriculumPlan.findUnique).toHaveBeenCalledWith(
        expect.objectContaining({
          include: {
            teachingAssignments: expect.objectContaining({
              where: { deletedAt: null },
            }),
          },
        }),
      );
    });
  });

  describe('semester calendar', () => {
    const calendarDto = {
      academicYear: '2026/2027',
      semester: 1,
      startDate: '2026-09-07',
      teachingWeeks: 16,
      excludedDates: ['2026-10-14'],
      makeupSaturdays: [],
    };

    it('configures calendar under calendar advisory lock and translates P2002/P2034', async () => {
      mockPrisma.semesterCalendar.findUnique.mockResolvedValue(null);
      mockPrisma.semesterCalendar.upsert.mockResolvedValue({
        id: 'cal-1',
        ...calendarDto,
        startDate: new Date(calendarDto.startDate),
      });

      const saved = await service.configureSemesterCalendar(calendarDto);

      expect(saved.startDate).toBe('2026-09-07');
      expect(mockPrisma.$executeRaw).toHaveBeenCalled();

      mockPrisma.semesterCalendar.upsert.mockRejectedValueOnce({
        code: 'P2002',
      });
      await expect(
        service.configureSemesterCalendar(calendarDto),
      ).rejects.toThrow(ConflictException);

      mockPrisma.$transaction
        .mockRejectedValueOnce({ code: 'P2034' })
        .mockRejectedValueOnce({ code: 'P2034' })
        .mockRejectedValueOnce({ code: 'P2034' });
      await expect(
        service.configureSemesterCalendar(calendarDto),
      ).rejects.toThrow(ConflictException);
    });

    it('rejects non-Saturday, duplicate, or out-of-range makeup Saturdays and published conflicts', async () => {
      await expect(
        service.configureSemesterCalendar({
          ...calendarDto,
          makeupSaturdays: [{ date: '2026-09-15', followsWeekday: 1 }],
        }),
      ).rejects.toThrow(BadRequestException);

      await expect(
        service.configureSemesterCalendar({
          ...calendarDto,
          makeupSaturdays: [
            { date: '2026-09-12', followsWeekday: 1 },
            { date: '2026-09-12', followsWeekday: 2 },
          ],
        }),
      ).rejects.toThrow(BadRequestException);

      await expect(
        service.configureSemesterCalendar({
          ...calendarDto,
          teachingWeeks: 14,
          makeupSaturdays: [{ date: '2026-12-19', followsWeekday: 1 }],
        }),
      ).rejects.toThrow(BadRequestException);

      mockPrisma.semesterCalendar.findUnique.mockResolvedValue({ id: 'cal-1' });
      mockPrisma.timetableEvent.findMany.mockResolvedValueOnce([
        {
          date: new Date('2026-12-21'),
          teachingAssignment: { isSaturdayOnly: false },
          timetableVersion: { automaticMakeupDates: [] },
        },
      ]);
      await expect(
        service.configureSemesterCalendar({
          ...calendarDto,
          teachingWeeks: 14,
        }),
      ).rejects.toThrow(ConflictException);

      mockPrisma.timetableEvent.findMany.mockResolvedValueOnce([
        {
          date: new Date('2026-09-12'),
          teachingAssignment: { isSaturdayOnly: false },
          timetableVersion: { automaticMakeupDates: [] },
        },
      ]);
      await expect(
        service.configureSemesterCalendar({
          ...calendarDto,
          makeupSaturdays: [],
        }),
      ).rejects.toThrow(ConflictException);
    });

    it('returns semester calendar or throws NotFoundException', async () => {
      mockPrisma.semesterCalendar.findUnique.mockResolvedValueOnce(null);
      await expect(service.getSemesterCalendar('2026/2027', 1)).rejects.toThrow(
        NotFoundException,
      );

      mockPrisma.semesterCalendar.findUnique.mockResolvedValueOnce({
        id: 'cal-1',
        academicYear: '2026/2027',
        semester: 1,
        startDate: new Date('2026-09-07'),
        teachingWeeks: 16,
        excludedDates: [],
        makeupSaturdays: [],
      });

      const found = await service.getSemesterCalendar('2026/2027', 1);

      expect(found.startDate).toBe('2026-09-07');
    });

    it('rejects nonconsecutive academicYear when configuring a semester calendar without writing', async () => {
      await expect(
        service.configureSemesterCalendar({
          ...calendarDto,
          academicYear: '2026/2020',
        }),
      ).rejects.toThrow(BadRequestException);
      expect(mockPrisma.$transaction).not.toHaveBeenCalled();
      expect(mockPrisma.semesterCalendar.upsert).not.toHaveBeenCalled();
    });
  });
});
