import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  Role,
  type TeacherUnavailability as TeacherUnavailabilityRecord,
} from '@universe/database';
import { TIMETABLE_WEEKDAY } from '@universe/core/constants/timetable';
import type {
  SaveTeacherSlotPreferencesRequest,
  SemesterCalendarResponse,
  TeacherSlotPreference,
  TeacherUnavailabilityResponse,
} from '@universe/core/types/timetable';
import { PRISMA_ERROR_CODE } from '../constants/prisma';
import { PrismaService } from '../prisma/prisma.service';
import { getPrismaErrorCode } from '../utils/prisma-error';
import type {
  ConfirmTeacherUnavailabilityDto,
  CreateTeacherUnavailabilityDto,
} from './dto';
import { assertCalendarExists, toIsoDateString } from './timetable.helpers';
import { runSerializableTransaction } from './timetable-write-lock';

const SLOT_PREFERENCE_SELECT = {
  teacherId: true,
  semesterCalendarId: true,
  weekday: true,
  pair: true,
  preference: true,
} as const;

function toUnavailabilityResponse(
  record: TeacherUnavailabilityRecord,
): TeacherUnavailabilityResponse {
  return {
    id: record.id,
    teacherId: record.teacherId,
    date: toIsoDateString(record.date),
    pair: record.pair,
    isConfirmed: record.isConfirmed,
    reason: record.reason,
  };
}

function rethrowUnavailabilityError(error: unknown): never {
  const code = getPrismaErrorCode(error);

  if (code === PRISMA_ERROR_CODE.UNIQUE_CONSTRAINT) {
    throw new ConflictException(
      'Unavailability entry already exists for this slot',
    );
  }

  if (code === PRISMA_ERROR_CODE.FOREIGN_KEY) {
    throw new BadRequestException('Referenced instructor does not exist');
  }

  if (code === PRISMA_ERROR_CODE.RECORD_NOT_FOUND) {
    throw new NotFoundException('Teacher unavailability record not found');
  }

  throw error;
}

@Injectable()
export class TimetablePreferencesService {
  constructor(private readonly prisma: PrismaService) {}

  private async assertPreferenceTeacher(userId: string): Promise<void> {
    const teacher = await this.prisma.user.findFirst({
      where: { id: userId, roles: { has: Role.INSTRUCTOR } },
      select: { id: true },
    });

    if (!teacher) {
      throw new ForbiddenException('Instructor role required');
    }
  }

  async listPreferenceSemesters(
    userId: string,
  ): Promise<SemesterCalendarResponse[]> {
    await this.assertPreferenceTeacher(userId);

    const calendars = await this.prisma.semesterCalendar.findMany({
      select: {
        id: true,
        academicYear: true,
        semester: true,
        startDate: true,
        teachingWeeks: true,
      },
      orderBy: { startDate: 'desc' },
    });

    return calendars.map((calendar) => ({
      ...calendar,
      startDate: toIsoDateString(calendar.startDate),
    }));
  }

  async getMySlotPreferences(
    userId: string,
    semesterCalendarId: string,
  ): Promise<TeacherSlotPreference[]> {
    await this.assertPreferenceTeacher(userId);
    await assertCalendarExists(this.prisma, semesterCalendarId);

    return this.prisma.teacherSlotPreference.findMany({
      where: {
        teacherId: userId,
        semesterCalendarId,
        weekday: { lte: TIMETABLE_WEEKDAY.FRIDAY },
      },
      select: SLOT_PREFERENCE_SELECT,
      orderBy: [{ weekday: 'asc' }, { pair: 'asc' }],
    });
  }

  /** Every teacher's preferences for a semester, so the dean can see them on a draft. */
  async listSemesterSlotPreferences(
    semesterCalendarId: string,
  ): Promise<TeacherSlotPreference[]> {
    await assertCalendarExists(this.prisma, semesterCalendarId);

    return this.prisma.teacherSlotPreference.findMany({
      where: {
        semesterCalendarId,
        weekday: { lte: TIMETABLE_WEEKDAY.FRIDAY },
      },
      select: SLOT_PREFERENCE_SELECT,
      orderBy: [{ teacherId: 'asc' }, { weekday: 'asc' }, { pair: 'asc' }],
    });
  }

  async saveMySlotPreferences(
    userId: string,
    semesterCalendarId: string,
    request: SaveTeacherSlotPreferencesRequest,
  ): Promise<TeacherSlotPreference[]> {
    await this.assertPreferenceTeacher(userId);
    await assertCalendarExists(this.prisma, semesterCalendarId);

    try {
      return await runSerializableTransaction(
        this.prisma,
        async (tx) => {
          const where = { teacherId: userId, semesterCalendarId };

          await tx.teacherSlotPreference.deleteMany({ where });

          if (request.slots.length > 0) {
            await tx.teacherSlotPreference.createMany({
              data: request.slots.map((slot) => ({ ...slot, ...where })),
            });
          }

          return tx.teacherSlotPreference.findMany({
            where,
            select: SLOT_PREFERENCE_SELECT,
            orderBy: [{ weekday: 'asc' }, { pair: 'asc' }],
          });
        },
        { conflictMessage: 'Preferences changed concurrently; retry saving' },
      );
    } catch (error) {
      if (getPrismaErrorCode(error) === PRISMA_ERROR_CODE.UNIQUE_CONSTRAINT) {
        throw new ConflictException(
          'Preferences changed concurrently; retry saving',
        );
      }

      throw error;
    }
  }

  async requestTeacherUnavailability({
    teacherId,
    dto,
    actorId,
    roles = [],
  }: {
    teacherId: string;
    dto: CreateTeacherUnavailabilityDto;
    actorId: string;
    roles?: string[];
  }): Promise<TeacherUnavailabilityResponse> {
    const isAdmin = roles.includes(Role.ADMIN);

    if (teacherId !== actorId && !isAdmin) {
      throw new ForbiddenException(
        'You cannot submit unavailability for another teacher',
      );
    }

    const teacher = await this.prisma.user.findFirst({
      where: { id: teacherId, roles: { has: Role.INSTRUCTOR } },
      select: { id: true },
    });

    if (!teacher) {
      throw new NotFoundException(`Instructor '${teacherId}' not found`);
    }

    const dateObj = new Date(dto.date);

    try {
      const saved = await runSerializableTransaction(
        this.prisma,
        async (tx) => {
          const existing = await tx.teacherUnavailability.findUnique({
            where: {
              teacherId_date_pair: {
                teacherId,
                date: dateObj,
                pair: dto.pair,
              },
            },
          });

          if (existing?.isConfirmed && !isAdmin) {
            throw new ForbiddenException(
              'Confirmed unavailability can only be modified by an administrator',
            );
          }

          return tx.teacherUnavailability.upsert({
            where: {
              teacherId_date_pair: {
                teacherId,
                date: dateObj,
                pair: dto.pair,
              },
            },
            create: {
              teacherId,
              date: dateObj,
              pair: dto.pair,
              reason: dto.reason,
              isConfirmed: false,
            },
            update: {
              reason: dto.reason,
              ...(isAdmin ? {} : { isConfirmed: false }),
            },
          });
        },
        {
          conflictMessage: 'Unavailability changed concurrently; retry saving',
        },
      );

      return toUnavailabilityResponse(saved);
    } catch (error) {
      rethrowUnavailabilityError(error);
    }
  }

  async confirmTeacherUnavailability(
    id: string,
    dto: ConfirmTeacherUnavailabilityDto,
  ): Promise<TeacherUnavailabilityResponse> {
    const existing = await this.prisma.teacherUnavailability.findUnique({
      where: { id },
    });

    if (!existing) {
      throw new NotFoundException(
        `Teacher unavailability with ID '${id}' not found`,
      );
    }

    try {
      const updated = await this.prisma.teacherUnavailability.update({
        where: { id },
        data: {
          isConfirmed: dto.isConfirmed,
          ...(dto.reason !== undefined ? { reason: dto.reason } : {}),
        },
      });

      return toUnavailabilityResponse(updated);
    } catch (error) {
      rethrowUnavailabilityError(error);
    }
  }
}
