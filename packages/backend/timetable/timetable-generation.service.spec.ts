import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { TeachingType, TimetableStatus } from '@universe/database';
import {
  ADJUST_SLOT_ERROR,
  GENERATE_TIMETABLE_ERROR,
} from '@universe/core/constants/timetable';
import type { PrismaService } from '../prisma/prisma.service';
import {
  MAX_SOLVER_DEMANDS,
  TimetableGenerationService,
} from './timetable-generation.service';
import type { TimetableSolverService } from './timetable-solver';

describe('TimetableGenerationService', () => {
  const mockPrisma = {
    $executeRaw: jest.fn(),
    $transaction: jest.fn(),
    curriculumPlan: { findUnique: jest.fn() },
    semesterCalendar: { findUnique: jest.fn() },
    teachingAssignment: { findMany: jest.fn() },
    teacherUnavailability: { findMany: jest.fn() },
    teacherSlotPreference: { findMany: jest.fn() },
    timetableEvent: {
      findMany: jest.fn(),
      createMany: jest.fn(),
      update: jest.fn(),
    },
    timetableVersion: {
      createMany: jest.fn(),
      deleteMany: jest.fn(),
      findUnique: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
  };
  const mockSolverService = {
    run: jest.fn(),
  };

  const service = new TimetableGenerationService(
    mockPrisma as unknown as PrismaService,
    mockSolverService as unknown as TimetableSolverService,
  );

  const baseCalendar = {
    id: 'cal-1',
    academicYear: '2026/2027',
    semester: 1,
    startDate: new Date('2026-09-07'),
    teachingWeeks: 16,
    excludedDates: [],
    makeupSaturdays: [],
    updatedAt: new Date('2026-09-01T10:00:00Z'),
  };
  const baseAssignment = {
    id: 'assign-1',
    curriculumPlanId: 'plan-1',
    disciplineTitle: 'Calculus',
    teachingType: TeachingType.LECTURE,
    academicHours: 4,
    teacherId: 'teacher-1',
    groupId: 'group-1',
    subgroupId: null,
    streamId: null,
    isSaturdayOnly: false,
    hasLateSlotAuthorization: false,
    updatedAt: new Date('2026-09-01T10:00:00Z'),
    deletedAt: null,
    teacher: { id: 'teacher-1', name: 'Dr. Smith', roles: ['INSTRUCTOR'] },
    group: { id: 'group-1' },
    subgroup: null,
    stream: null,
  };

  beforeEach(() => {
    jest.clearAllMocks();
    mockPrisma.$transaction.mockImplementation(async (callback) =>
      callback(mockPrisma),
    );
    mockPrisma.curriculumPlan.findUnique.mockResolvedValue({
      id: 'plan-1',
      academicYear: '2026/2027',
      semester: 1,
      studySemester: 1,
      isArchived: false,
      teachingAssignments: [baseAssignment],
    });
    mockPrisma.semesterCalendar.findUnique.mockResolvedValue(baseCalendar);
    mockPrisma.teacherUnavailability.findMany.mockResolvedValue([]);
    mockPrisma.teacherSlotPreference.findMany.mockResolvedValue([]);
    mockPrisma.timetableEvent.findMany.mockResolvedValue([]);
    mockPrisma.timetableVersion.deleteMany.mockResolvedValue({ count: 0 });
    mockPrisma.timetableVersion.updateMany.mockResolvedValue({ count: 0 });
    mockPrisma.teachingAssignment.findMany.mockResolvedValue([
      { id: baseAssignment.id, updatedAt: baseAssignment.updatedAt },
    ]);
  });

  describe('generateTimetableDraft', () => {
    it('rejects archived plans, empty plans, and excessive demands', async () => {
      mockPrisma.curriculumPlan.findUnique.mockResolvedValueOnce({
        id: 'plan-1',
        academicYear: '2026/2027',
        semester: 1,
        isArchived: true,
        teachingAssignments: [],
      });
      await expect(
        service.generateTimetableDraft('plan-1', {}, 'admin-1'),
      ).rejects.toThrow(ConflictException);

      mockPrisma.curriculumPlan.findUnique.mockResolvedValueOnce({
        id: 'plan-1',
        academicYear: '2026/2027',
        semester: 1,
        isArchived: false,
        teachingAssignments: [],
      });
      await expect(
        service.generateTimetableDraft('plan-1', {}, 'admin-1'),
      ).rejects.toThrow(
        new BadRequestException(
          'Curriculum plan has no teaching assignments to schedule',
        ),
      );

      mockPrisma.curriculumPlan.findUnique.mockResolvedValueOnce({
        id: 'plan-1',
        academicYear: '2026/2027',
        semester: 1,
        isArchived: false,
        teachingAssignments: Array.from(
          { length: MAX_SOLVER_DEMANDS + 1 },
          (_, index) => ({ ...baseAssignment, id: `assign-${index}` }),
        ),
      });
      await expect(
        service.generateTimetableDraft('plan-1', {}, 'admin-1'),
      ).rejects.toThrow(BadRequestException);
    });

    it('rejects missing plan/calendar and sorts lectures before practices alphabetically', async () => {
      mockPrisma.curriculumPlan.findUnique.mockResolvedValueOnce(null);
      await expect(
        service.generateTimetableDraft('plan-1', {}, 'admin-1'),
      ).rejects.toThrow(NotFoundException);

      mockPrisma.semesterCalendar.findUnique.mockResolvedValueOnce(null);
      await expect(
        service.generateTimetableDraft('plan-1', {}, 'admin-1'),
      ).rejects.toThrow(NotFoundException);

      mockPrisma.curriculumPlan.findUnique.mockResolvedValueOnce({
        id: 'plan-1',
        academicYear: '2026/2027',
        semester: 1,
        studySemester: 1,
        isArchived: false,
        teachingAssignments: [
          {
            ...baseAssignment,
            id: 'assign-practice',
            disciplineTitle: 'Algebra',
            teachingType: TeachingType.PRACTICAL,
          },
          {
            ...baseAssignment,
            id: 'assign-lecture-z',
            disciplineTitle: 'Topology',
            teachingType: TeachingType.LECTURE,
          },
          {
            ...baseAssignment,
            id: 'assign-lecture-a',
            disciplineTitle: 'Calculus',
            teachingType: TeachingType.LECTURE,
          },
        ],
      });
      mockSolverService.run.mockResolvedValueOnce({
        ok: false,
        error: GENERATE_TIMETABLE_ERROR.NO_FEASIBLE_SOLUTION,
        diagnostics: { statesExplored: 1, timeMs: 1 },
      });

      await expect(
        service.generateTimetableDraft('plan-1', {}, 'admin-1'),
      ).rejects.toThrow(BadRequestException);

      const passedDemands = mockSolverService.run.mock.calls[0]?.[0]?.demands;

      expect(passedDemands.map((demand: { id: string }) => demand.id)).toEqual([
        'assign-lecture-a',
        'assign-lecture-z',
        'assign-practice',
      ]);
    });

    it('bulk-inserts candidate events via createMany and scopes queries by date window', async () => {
      mockSolverService.run.mockResolvedValue({
        ok: true,
        candidates: [
          {
            penaltyScore: 0,
            automaticMakeupDates: ['2026-09-12'],
            automaticMakeupDays: [
              { date: '2026-09-12', sourceDate: '2026-12-21' },
            ],
            events: [
              {
                id: 'tmp-1',
                teachingAssignmentId: 'assign-1',
                disciplineTitle: 'Calculus',
                teachingType: TeachingType.LECTURE,
                groupIds: ['group-1'],
                date: '2026-09-07',
                pair: 1,
              },
            ],
          },
        ],
        diagnostics: { statesExplored: 5, timeMs: 12 },
      });

      mockPrisma.timetableVersion.createMany.mockResolvedValue({ count: 1 });
      mockPrisma.timetableEvent.createMany.mockResolvedValue({ count: 1 });

      const result = await service.generateTimetableDraft(
        'plan-1',
        { maxCandidates: 1, compactSaturdays: false },
        'admin-1',
      );
      const [versionId] = result.versionIds;

      expect(result.versionIds).toEqual([expect.any(String)]);
      expect(result.candidates[0]?.versionId).toBe(versionId);
      expect(mockPrisma.$executeRaw).toHaveBeenCalled();
      expect(mockPrisma.timetableVersion.createMany).toHaveBeenCalledWith({
        data: [
          expect.objectContaining({
            id: versionId,
            semesterCalendarId: 'cal-1',
            status: TimetableStatus.DRAFT,
            candidateIndex: 0,
            createdById: 'admin-1',
          }),
        ],
      });
      expect(mockPrisma.timetableEvent.createMany).toHaveBeenCalledWith({
        data: [
          expect.objectContaining({
            timetableVersionId: versionId,
            teachingAssignmentId: 'assign-1',
            stableKey: 'assign-1:2026-09-07:1',
          }),
        ],
      });
      expect(mockPrisma.teacherUnavailability.findMany).toHaveBeenCalledWith({
        where: {
          isConfirmed: true,
          date: { gte: baseCalendar.startDate, lt: expect.any(Date) },
        },
      });
      expect(mockPrisma.timetableEvent.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            date: { gte: baseCalendar.startDate, lt: expect.any(Date) },
          }),
        }),
      );
    });

    it('rejects saving drafts when an assignment changed while the solver ran', async () => {
      mockSolverService.run.mockResolvedValue({
        ok: true,
        candidates: [{ penaltyScore: 0, events: [] }],
        diagnostics: { statesExplored: 1, timeMs: 1 },
      });
      mockPrisma.teachingAssignment.findMany.mockResolvedValue([
        { id: baseAssignment.id, updatedAt: new Date('2026-09-02T10:00:00Z') },
      ]);

      await expect(
        service.generateTimetableDraft('plan-1', {}, 'admin-1'),
      ).rejects.toThrow(ConflictException);
      expect(mockPrisma.timetableVersion.deleteMany).not.toHaveBeenCalled();
      expect(mockPrisma.timetableVersion.createMany).not.toHaveBeenCalled();
    });

    it('rejects saving drafts when the semester calendar changed while the solver ran', async () => {
      mockSolverService.run.mockResolvedValue({
        ok: true,
        candidates: [{ penaltyScore: 0, events: [] }],
        diagnostics: { statesExplored: 1, timeMs: 1 },
      });
      mockPrisma.semesterCalendar.findUnique
        .mockResolvedValueOnce(baseCalendar)
        .mockResolvedValueOnce({
          updatedAt: new Date('2026-09-02T10:00:00Z'),
        });

      await expect(
        service.generateTimetableDraft('plan-1', {}, 'admin-1'),
      ).rejects.toThrow(ConflictException);
      expect(mockPrisma.timetableVersion.deleteMany).not.toHaveBeenCalled();
      expect(mockPrisma.timetableVersion.createMany).not.toHaveBeenCalled();
    });

    it('throws BadRequestException when solver returns an error', async () => {
      mockSolverService.run.mockResolvedValue({
        ok: false,
        error: GENERATE_TIMETABLE_ERROR.NO_FEASIBLE_SOLUTION,
        diagnostics: { statesExplored: 10, timeMs: 20 },
      });

      await expect(
        service.generateTimetableDraft('plan-1', {}, 'admin-1'),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('adjustDraftSlot', () => {
    const draftEvent = {
      id: 'evt-1',
      timetableVersionId: 'ver-1',
      teachingAssignmentId: 'assign-1',
      date: new Date('2026-09-07'),
      pair: 1,
      pairSpan: 1,
      isCancelled: false,
      disciplineTitleSnapshot: 'Calculus',
      teachingTypeSnapshot: TeachingType.LECTURE,
      teacherIdSnapshot: 'teacher-1',
      teachingAssignment: {
        ...baseAssignment,
        curriculumPlan: {
          studySemester: 1,
          academicYear: '2026/2027',
          semester: 1,
        },
        stream: null,
      },
    };

    const draftVersion = {
      id: 'ver-1',
      status: TimetableStatus.DRAFT,
      semesterCalendarId: baseCalendar.id,
      automaticMakeupDates: [],
      automaticMakeupDays: [],
      semesterCalendar: baseCalendar,
      events: [draftEvent],
    };

    const slotDto = {
      teachingAssignmentId: 'assign-1',
      fromWeekday: 1,
      fromPair: 1,
      toWeekday: 2,
      toPair: 2,
    };

    it('rejects missing version, published version, missing slot, and archived assignment', async () => {
      mockPrisma.timetableVersion.findUnique.mockResolvedValueOnce(null);
      await expect(service.adjustDraftSlot('ver-1', slotDto)).rejects.toThrow(
        NotFoundException,
      );

      mockPrisma.timetableVersion.findUnique.mockResolvedValueOnce({
        ...draftVersion,
        status: TimetableStatus.PUBLISHED,
      });
      await expect(service.adjustDraftSlot('ver-1', slotDto)).rejects.toThrow(
        BadRequestException,
      );

      mockPrisma.timetableVersion.findUnique.mockResolvedValueOnce({
        ...draftVersion,
        events: [],
      });
      await expect(service.adjustDraftSlot('ver-1', slotDto)).rejects.toThrow(
        NotFoundException,
      );

      mockPrisma.timetableVersion.findUnique.mockResolvedValueOnce({
        ...draftVersion,
        events: [
          {
            ...draftEvent,
            teachingAssignment: {
              ...draftEvent.teachingAssignment,
              deletedAt: new Date('2026-09-01'),
            },
          },
        ],
      });
      await expect(service.adjustDraftSlot('ver-1', slotDto)).rejects.toThrow(
        ConflictException,
      );
    });

    it('rejects moving Saturday-only assignments to weekdays, source-day makeup assignments, and excluded target dates', async () => {
      mockPrisma.timetableVersion.findUnique.mockResolvedValueOnce({
        ...draftVersion,
        events: [
          {
            ...draftEvent,
            teachingAssignment: {
              ...draftEvent.teachingAssignment,
              isSaturdayOnly: true,
            },
          },
        ],
      });
      await expect(service.adjustDraftSlot('ver-1', slotDto)).rejects.toThrow(
        BadRequestException,
      );

      mockPrisma.timetableVersion.findUnique.mockResolvedValueOnce({
        ...draftVersion,
        automaticMakeupDays: [{ date: '2026-09-12', sourceDate: '2026-12-21' }],
        events: [
          draftEvent,
          {
            ...draftEvent,
            id: 'evt-makeup',
            date: new Date('2026-09-12'),
            pair: 2,
          },
        ],
      });
      await expect(service.adjustDraftSlot('ver-1', slotDto)).rejects.toThrow(
        new ConflictException(
          ADJUST_SLOT_ERROR.SOURCE_DAY_REGENERATION_REQUIRED,
        ),
      );

      mockPrisma.timetableVersion.findUnique.mockResolvedValueOnce({
        ...draftVersion,
        semesterCalendar: {
          ...baseCalendar,
          excludedDates: ['2026-09-08'],
        },
      });
      await expect(service.adjustDraftSlot('ver-1', slotDto)).rejects.toThrow(
        ConflictException,
      );
    });

    it('rejects a target date past the end of a shortened calendar', async () => {
      mockPrisma.timetableVersion.findUnique.mockResolvedValueOnce({
        ...draftVersion,
        semesterCalendar: { ...baseCalendar, teachingWeeks: 1 },
        events: [{ ...draftEvent, date: new Date('2026-09-14') }],
      });

      await expect(service.adjustDraftSlot('ver-1', slotDto)).rejects.toThrow(
        'Target date is outside or excluded from the semester calendar',
      );
      expect(mockPrisma.timetableEvent.update).not.toHaveBeenCalled();
    });

    it('rejects adjusting a draft whose assignment moved to a plan of another semester', async () => {
      mockPrisma.timetableVersion.findUnique.mockResolvedValueOnce({
        ...draftVersion,
        semesterCalendar: { ...baseCalendar, semester: 2 },
      });

      await expect(service.adjustDraftSlot('ver-1', slotDto)).rejects.toThrow(
        'Assignment semester changed; regenerate the draft',
      );
      expect(mockPrisma.timetableEvent.update).not.toHaveBeenCalled();
    });

    it('rejects conflicts with external PUBLISHED versions and translates P2025', async () => {
      mockPrisma.timetableVersion.findUnique.mockResolvedValue(draftVersion);
      mockPrisma.timetableEvent.findMany.mockResolvedValueOnce([
        {
          ...draftEvent,
          id: 'ext-published-1',
          timetableVersionId: 'ver-other',
          teachingAssignmentId: 'assign-other',
          date: new Date('2026-09-08'),
          pair: 2,
          teachingAssignment: {
            ...draftEvent.teachingAssignment,
            id: 'assign-other',
            groupId: 'group-2',
            group: { id: 'group-2' },
          },
          timetableVersion: { semesterCalendar: baseCalendar },
        },
      ]);

      await expect(service.adjustDraftSlot('ver-1', slotDto)).rejects.toThrow(
        ConflictException,
      );

      mockPrisma.timetableEvent.findMany.mockResolvedValueOnce([]);
      mockPrisma.timetableEvent.update.mockRejectedValueOnce({ code: 'P2025' });
      await expect(service.adjustDraftSlot('ver-1', slotDto)).rejects.toThrow(
        ConflictException,
      );
    });

    it('updates draft events in parallel and returns updated scheduled events', async () => {
      mockPrisma.timetableVersion.findUnique.mockResolvedValue(draftVersion);
      mockPrisma.timetableEvent.update.mockResolvedValue(draftEvent);

      const result = await service.adjustDraftSlot('ver-1', slotDto);

      expect(result.events).toHaveLength(1);
      expect(result.events[0]).toMatchObject({
        date: '2026-09-08',
        pair: 2,
      });
      expect(mockPrisma.timetableEvent.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            NOT: {
              timetableVersion: { semesterCalendarId: 'cal-1' },
              teachingAssignment: { curriculumPlanId: { in: ['plan-1'] } },
            },
          }),
        }),
      );
      expect(mockPrisma.timetableEvent.update).toHaveBeenCalledWith({
        where: { id: 'evt-1' },
        data: {
          date: new Date('2026-09-08'),
          pair: 2,
        },
      });
    });
  });

  describe('publishTimetableVersion', () => {
    const makeDraftEvent = (overrides: Record<string, unknown> = {}) => ({
      id: 'evt-1',
      timetableVersionId: 'ver-1',
      teachingAssignmentId: 'assign-1',
      date: new Date('2026-09-07'),
      pair: 1,
      pairSpan: 1,
      isCancelled: false,
      disciplineTitleSnapshot: 'Calculus',
      teachingTypeSnapshot: TeachingType.LECTURE,
      teacherIdSnapshot: 'teacher-1',
      teachingAssignment: {
        ...baseAssignment,
        academicHours: 4,
        curriculumPlan: {
          studySemester: 1,
          academicYear: '2026/2027',
          semester: 1,
        },
        stream: null,
      },
      ...overrides,
    });

    it('sums pairSpan so a 2-pair exam event satisfies 4 academic hours', async () => {
      const twoPairEvent = makeDraftEvent({ pairSpan: 2 });

      mockPrisma.timetableVersion.findUnique.mockResolvedValue({
        id: 'ver-1',
        status: TimetableStatus.DRAFT,
        semesterCalendarId: 'cal-1',
        candidateIndex: 0,
        automaticMakeupDates: [],
        automaticMakeupDays: [],
        semesterCalendar: baseCalendar,
        events: [twoPairEvent],
      });
      mockPrisma.teachingAssignment.findMany.mockResolvedValue([
        { id: 'assign-1', curriculumPlanId: 'plan-1', academicHours: 4 },
      ]);
      mockPrisma.timetableVersion.update.mockResolvedValue({
        id: 'ver-1',
        status: TimetableStatus.PUBLISHED,
        candidateIndex: 0,
        events: [twoPairEvent],
      });

      const published = await service.publishTimetableVersion('ver-1');

      expect(published.status).toBe(TimetableStatus.PUBLISHED);
      expect(published.versionNumber).toBe(1);
      expect(mockPrisma.timetableVersion.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          data: { status: TimetableStatus.ARCHIVED },
        }),
      );
    });

    it('translates P2025 on update to ConflictException and rethrows unexpected errors', async () => {
      const events = [
        makeDraftEvent({ id: 'evt-1', pair: 1 }),
        makeDraftEvent({ id: 'evt-2', pair: 2 }),
      ];

      mockPrisma.timetableVersion.findUnique.mockResolvedValue({
        id: 'ver-1',
        status: TimetableStatus.DRAFT,
        semesterCalendarId: 'cal-1',
        candidateIndex: 0,
        automaticMakeupDates: [],
        automaticMakeupDays: [],
        semesterCalendar: baseCalendar,
        events,
      });
      mockPrisma.teachingAssignment.findMany.mockResolvedValue([
        { id: 'assign-1', curriculumPlanId: 'plan-1', academicHours: 4 },
      ]);

      mockPrisma.timetableVersion.update.mockRejectedValueOnce({
        code: 'P2025',
      });
      await expect(service.publishTimetableVersion('ver-1')).rejects.toThrow(
        ConflictException,
      );

      mockPrisma.timetableVersion.update.mockRejectedValueOnce(
        new Error('Connection lost'),
      );
      await expect(service.publishTimetableVersion('ver-1')).rejects.toThrow(
        'Connection lost',
      );
    });

    it('rejects empty versions, archived assignments, and workload deficits', async () => {
      mockPrisma.timetableVersion.findUnique.mockResolvedValueOnce({
        id: 'ver-1',
        status: TimetableStatus.DRAFT,
        semesterCalendar: baseCalendar,
        automaticMakeupDates: [],
        automaticMakeupDays: [],
        events: [],
      });
      await expect(service.publishTimetableVersion('ver-1')).rejects.toThrow(
        ConflictException,
      );

      mockPrisma.timetableVersion.findUnique.mockResolvedValueOnce({
        id: 'ver-1',
        status: TimetableStatus.DRAFT,
        semesterCalendar: baseCalendar,
        automaticMakeupDates: [],
        automaticMakeupDays: [],
        events: [
          makeDraftEvent({
            teachingAssignment: {
              ...baseAssignment,
              deletedAt: new Date('2026-09-01'),
            },
          }),
        ],
      });
      await expect(service.publishTimetableVersion('ver-1')).rejects.toThrow(
        ConflictException,
      );

      mockPrisma.timetableVersion.findUnique.mockResolvedValueOnce({
        id: 'ver-1',
        status: TimetableStatus.DRAFT,
        semesterCalendar: baseCalendar,
        automaticMakeupDates: [],
        automaticMakeupDays: [],
        events: [makeDraftEvent()],
      });
      mockPrisma.teachingAssignment.findMany.mockResolvedValueOnce([
        { id: 'assign-1', curriculumPlanId: 'plan-1', academicHours: 4 },
      ]);
      await expect(service.publishTimetableVersion('ver-1')).rejects.toThrow(
        ConflictException,
      );
    });

    it('rejects publishing a draft whose assignment moved to a plan of another semester', async () => {
      mockPrisma.timetableVersion.findUnique.mockResolvedValueOnce({
        id: 'ver-1',
        status: TimetableStatus.DRAFT,
        semesterCalendarId: 'cal-1',
        semesterCalendar: { ...baseCalendar, academicYear: '2027/2028' },
        automaticMakeupDates: [],
        automaticMakeupDays: [],
        events: [makeDraftEvent({ pairSpan: 2 })],
      });

      await expect(service.publishTimetableVersion('ver-1')).rejects.toThrow(
        'Assignment semester changed; regenerate the draft',
      );
      expect(mockPrisma.timetableVersion.update).not.toHaveBeenCalled();
    });

    it('rejects events outside calendar bounds, excluded dates, and mismatched automatic makeup days', async () => {
      mockPrisma.timetableVersion.findUnique.mockResolvedValueOnce({
        id: 'ver-1',
        status: TimetableStatus.DRAFT,
        semesterCalendarId: 'cal-1',
        semesterCalendar: {
          ...baseCalendar,
          excludedDates: ['2026-09-07'],
        },
        automaticMakeupDates: [],
        automaticMakeupDays: [],
        events: [
          makeDraftEvent({ id: 'evt-1', pair: 1 }),
          makeDraftEvent({ id: 'evt-2', pair: 2 }),
        ],
      });
      mockPrisma.teachingAssignment.findMany.mockResolvedValueOnce([]);
      await expect(service.publishTimetableVersion('ver-1')).rejects.toThrow(
        ConflictException,
      );

      mockPrisma.timetableVersion.findUnique.mockResolvedValueOnce({
        id: 'ver-1',
        status: TimetableStatus.DRAFT,
        semesterCalendarId: 'cal-1',
        semesterCalendar: baseCalendar,
        automaticMakeupDates: ['2026-09-12'],
        automaticMakeupDays: [{ date: '2026-09-12', sourceDate: '2026-12-21' }],
        events: [
          makeDraftEvent({ id: 'evt-1', pair: 1 }),
          makeDraftEvent({ id: 'evt-2', pair: 2 }),
        ],
      });
      mockPrisma.teachingAssignment.findMany.mockResolvedValueOnce([
        { id: 'assign-1', curriculumPlanId: 'plan-1', academicHours: 4 },
      ]);
      await expect(service.publishTimetableVersion('ver-1')).rejects.toThrow(
        ConflictException,
      );

      mockPrisma.timetableVersion.findUnique.mockResolvedValueOnce({
        id: 'ver-1',
        status: TimetableStatus.DRAFT,
        semesterCalendarId: 'cal-1',
        semesterCalendar: baseCalendar,
        automaticMakeupDates: ['2026-09-12'],
        automaticMakeupDays: [{ date: '2026-09-12', sourceDate: '2026-12-21' }],
        events: [
          makeDraftEvent({
            id: 'evt-1',
            date: new Date('2026-09-12'),
            pair: 1,
          }),
          makeDraftEvent({
            id: 'evt-2',
            date: new Date('2026-09-07'),
            pair: 2,
          }),
        ],
      });
      mockPrisma.teachingAssignment.findMany.mockResolvedValueOnce([
        { id: 'assign-1', curriculumPlanId: 'plan-1', academicHours: 4 },
      ]);
      mockPrisma.timetableVersion.update.mockResolvedValueOnce({
        id: 'ver-1',
        status: TimetableStatus.PUBLISHED,
        publishedAt: new Date('2026-09-01'),
        semesterCalendarId: 'cal-1',
        candidateIndex: 0,
        events: [],
      });

      const published = await service.publishTimetableVersion('ver-1');

      expect(published.status).toBe(TimetableStatus.PUBLISHED);
      expect(published.versionNumber).toBe(1);
    });
  });
});
