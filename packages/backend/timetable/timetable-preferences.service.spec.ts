import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { Role, SlotPreference } from '@universe/database';
import type { PrismaService } from '../prisma/prisma.service';
import { TimetablePreferencesService } from './timetable-preferences.service';

describe('TimetablePreferencesService', () => {
  const mockPrisma = {
    $transaction: jest.fn(),
    user: { findFirst: jest.fn() },
    semesterCalendar: { findMany: jest.fn(), findUnique: jest.fn() },
    teacherSlotPreference: {
      findMany: jest.fn(),
      deleteMany: jest.fn(),
      createMany: jest.fn(),
    },
    teacherUnavailability: {
      findUnique: jest.fn(),
      upsert: jest.fn(),
      update: jest.fn(),
    },
  };

  const service = new TimetablePreferencesService(
    mockPrisma as unknown as PrismaService,
  );

  beforeEach(() => {
    jest.clearAllMocks();
    mockPrisma.$transaction.mockImplementation(async (callback) =>
      callback(mockPrisma),
    );
    mockPrisma.user.findFirst.mockResolvedValue({ id: 'teacher-1' });
    mockPrisma.semesterCalendar.findUnique.mockResolvedValue({ id: 'cal-1' });
  });

  describe('slot preferences', () => {
    it('lists semesters formatted as ISO date strings for instructors', async () => {
      mockPrisma.semesterCalendar.findMany.mockResolvedValue([
        {
          id: 'cal-1',
          academicYear: '2026/2027',
          semester: 1,
          startDate: new Date('2026-09-07'),
          teachingWeeks: 16,
        },
      ]);

      await expect(
        service.listPreferenceSemesters('teacher-1'),
      ).resolves.toEqual([
        {
          id: 'cal-1',
          academicYear: '2026/2027',
          semester: 1,
          startDate: '2026-09-07',
          teachingWeeks: 16,
        },
      ]);
    });

    it('rejects non-instructors and missing calendars', async () => {
      mockPrisma.user.findFirst.mockResolvedValueOnce(null);
      await expect(
        service.getMySlotPreferences('student-1', 'cal-1'),
      ).rejects.toThrow(ForbiddenException);

      mockPrisma.semesterCalendar.findUnique.mockResolvedValueOnce(null);
      await expect(
        service.getMySlotPreferences('teacher-1', 'missing-cal'),
      ).rejects.toThrow(NotFoundException);

      mockPrisma.semesterCalendar.findUnique.mockResolvedValueOnce(null);
      await expect(
        service.listSemesterSlotPreferences('missing-cal'),
      ).rejects.toThrow(NotFoundException);
    });

    it('replaces slots atomically without redundant pre-fetch and translates P2034/P2002', async () => {
      const slots = [
        { weekday: 1, pair: 2, preference: SlotPreference.PREFERRED },
      ];

      mockPrisma.teacherSlotPreference.findMany.mockResolvedValue([
        { teacherId: 'teacher-1', semesterCalendarId: 'cal-1', ...slots[0] },
      ]);

      const saved = await service.saveMySlotPreferences('teacher-1', 'cal-1', {
        slots,
      });

      expect(saved).toHaveLength(1);
      // Only 1 findMany inside the transaction (no redundant pre-fetch before transaction).
      expect(mockPrisma.teacherSlotPreference.findMany).toHaveBeenCalledTimes(
        1,
      );
      expect(mockPrisma.teacherSlotPreference.deleteMany).toHaveBeenCalledWith({
        where: { teacherId: 'teacher-1', semesterCalendarId: 'cal-1' },
      });
      expect(mockPrisma.teacherSlotPreference.createMany).toHaveBeenCalledWith({
        data: [
          {
            weekday: 1,
            pair: 2,
            preference: SlotPreference.PREFERRED,
            teacherId: 'teacher-1',
            semesterCalendarId: 'cal-1',
          },
        ],
      });

      mockPrisma.$transaction
        .mockRejectedValueOnce({ code: 'P2034' })
        .mockRejectedValueOnce({ code: 'P2034' })
        .mockRejectedValueOnce({ code: 'P2034' });
      await expect(
        service.saveMySlotPreferences('teacher-1', 'cal-1', { slots: [] }),
      ).rejects.toThrow(ConflictException);

      mockPrisma.$transaction.mockRejectedValueOnce({ code: 'P2002' });
      await expect(
        service.saveMySlotPreferences('teacher-1', 'cal-1', { slots: [] }),
      ).rejects.toThrow(ConflictException);
    });

    it('lists every teacher preferences for a semester', async () => {
      mockPrisma.teacherSlotPreference.findMany.mockResolvedValue([]);

      await expect(
        service.listSemesterSlotPreferences('cal-1'),
      ).resolves.toEqual([]);
      expect(mockPrisma.teacherSlotPreference.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { semesterCalendarId: 'cal-1', weekday: { lte: 5 } },
        }),
      );
    });
  });

  describe('teacher unavailability', () => {
    it('strictly uses teacherId argument in upsert and ignores extra body fields', async () => {
      const dateObj = new Date('2026-09-10');

      mockPrisma.teacherUnavailability.findUnique.mockResolvedValue(null);
      mockPrisma.teacherUnavailability.upsert.mockResolvedValue({
        id: 'unavail-1',
        teacherId: 'authorized-teacher-1',
        date: dateObj,
        pair: 2,
        reason: 'Conference',
        isConfirmed: false,
      });

      const dto = {
        date: '2026-09-10',
        pair: 2,
        reason: 'Conference',
        teacherId: 'malicious-override',
      } as unknown as { date: string; pair: number; reason?: string };

      const result = await service.requestTeacherUnavailability({
        teacherId: 'authorized-teacher-1',
        dto,
        actorId: 'authorized-teacher-1',
        roles: [Role.INSTRUCTOR],
      });

      expect(result.teacherId).toBe('authorized-teacher-1');
      expect(result.date).toBe('2026-09-10');
      expect(mockPrisma.teacherUnavailability.upsert).toHaveBeenCalledWith({
        where: {
          teacherId_date_pair: {
            teacherId: 'authorized-teacher-1',
            date: dateObj,
            pair: 2,
          },
        },
        create: {
          teacherId: 'authorized-teacher-1',
          date: dateObj,
          pair: 2,
          reason: 'Conference',
          isConfirmed: false,
        },
        update: {
          reason: 'Conference',
          isConfirmed: false,
        },
      });
    });

    it('rejects non-admin acting for another teacher, nonexistent instructor, and overwriting confirmed unavailability', async () => {
      await expect(
        service.requestTeacherUnavailability({
          teacherId: 'teacher-2',
          dto: { date: '2026-09-10', pair: 2 },
          actorId: 'teacher-1',
          roles: [Role.INSTRUCTOR],
        }),
      ).rejects.toThrow(ForbiddenException);

      mockPrisma.user.findFirst.mockResolvedValueOnce(null);
      await expect(
        service.requestTeacherUnavailability({
          teacherId: 'not-an-instructor',
          dto: { date: '2026-09-10', pair: 2 },
          actorId: 'admin-1',
          roles: [Role.ADMIN],
        }),
      ).rejects.toThrow(NotFoundException);

      mockPrisma.teacherUnavailability.findUnique.mockResolvedValueOnce({
        id: 'unavail-1',
        isConfirmed: true,
      });
      await expect(
        service.requestTeacherUnavailability({
          teacherId: 'teacher-1',
          dto: { date: '2026-09-10', pair: 2, reason: 'Overwrite' },
          actorId: 'teacher-1',
          roles: [Role.INSTRUCTOR],
        }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('preserves isConfirmed when an admin updates a confirmed unavailability entry', async () => {
      const dateObj = new Date('2026-09-10');

      mockPrisma.teacherUnavailability.findUnique.mockResolvedValueOnce({
        id: 'unavail-1',
        isConfirmed: true,
      });
      mockPrisma.teacherUnavailability.upsert.mockResolvedValueOnce({
        id: 'unavail-1',
        teacherId: 'teacher-1',
        date: dateObj,
        pair: 2,
        isConfirmed: true,
        reason: 'Updated admin note',
      });

      const updated = await service.requestTeacherUnavailability({
        teacherId: 'teacher-1',
        dto: { date: '2026-09-10', pair: 2, reason: 'Updated admin note' },
        actorId: 'admin-1',
        roles: [Role.ADMIN],
      });

      expect(updated.isConfirmed).toBe(true);
      expect(mockPrisma.teacherUnavailability.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          update: { reason: 'Updated admin note' },
        }),
      );
    });

    it('translates Prisma errors on unavailability upsert and confirm', async () => {
      mockPrisma.teacherUnavailability.findUnique.mockResolvedValue(null);
      mockPrisma.teacherUnavailability.upsert.mockRejectedValueOnce({
        code: 'P2002',
      });
      await expect(
        service.requestTeacherUnavailability({
          teacherId: 'teacher-1',
          dto: { date: '2026-09-10', pair: 2 },
          actorId: 'teacher-1',
          roles: [Role.INSTRUCTOR],
        }),
      ).rejects.toThrow(ConflictException);

      mockPrisma.teacherUnavailability.upsert.mockRejectedValueOnce({
        code: 'P2003',
      });
      await expect(
        service.requestTeacherUnavailability({
          teacherId: 'teacher-1',
          dto: { date: '2026-09-10', pair: 2 },
          actorId: 'teacher-1',
          roles: [Role.INSTRUCTOR],
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('confirms teacher unavailability and persists optional reason', async () => {
      mockPrisma.teacherUnavailability.findUnique.mockResolvedValueOnce(null);
      await expect(
        service.confirmTeacherUnavailability('missing-id', {
          isConfirmed: true,
        }),
      ).rejects.toThrow(NotFoundException);

      mockPrisma.teacherUnavailability.findUnique.mockResolvedValueOnce({
        id: 'unavail-1',
      });
      mockPrisma.teacherUnavailability.update.mockResolvedValueOnce({
        id: 'unavail-1',
        teacherId: 'teacher-1',
        date: new Date('2026-09-10'),
        pair: 2,
        isConfirmed: true,
        reason: 'Approved by Dean',
      });

      const confirmed = await service.confirmTeacherUnavailability(
        'unavail-1',
        {
          isConfirmed: true,
          reason: 'Approved by Dean',
        },
      );

      expect(confirmed.isConfirmed).toBe(true);
      expect(confirmed.reason).toBe('Approved by Dean');
      expect(mockPrisma.teacherUnavailability.update).toHaveBeenCalledWith({
        where: { id: 'unavail-1' },
        data: { isConfirmed: true, reason: 'Approved by Dean' },
      });
    });
  });
});
