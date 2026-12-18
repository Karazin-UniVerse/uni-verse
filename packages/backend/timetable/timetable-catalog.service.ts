import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  Prisma,
  Role,
  TimetableStatus,
  type CurriculumPlan,
  type SemesterCalendar,
} from '@universe/database';
import { TIMETABLE_WEEKDAY } from '@universe/core/constants/timetable';
import type {
  AcademicGroupResponse,
  AcademicStreamResponse,
} from '@universe/core/types/academic-groups';
import type {
  CurriculumPlanResponse,
  SafeTeacherResponse,
  SemesterCalendarResponse,
} from '@universe/core/types/timetable';
import {
  getSemesterEndMs,
  isValidAcademicYear,
  isValidSemesterCalendar,
} from '@universe/core/utils/timetable/calendar';
import { getSemesterOfYear } from '@universe/core/utils/timetable/study-semester';
import { PRISMA_ERROR_CODE } from '../constants/prisma';
import { PrismaService } from '../prisma/prisma.service';
import { getPrismaErrorCode } from '../utils/prisma-error';
import type {
  CreateAcademicGroupDto,
  CreateCurriculumPlanDto,
  CreateSemesterCalendarDto,
} from './dto';
import {
  parseMakeupSaturdays,
  TEACHER_SAFE_SELECT,
  TEACHING_ASSIGNMENT_INCLUDE,
  toAcademicGroupResponse,
  toIsoDateString,
  toTeachingAssignmentResponse,
} from './timetable.helpers';
import {
  lockTimetableWrites,
  runSerializableTransaction,
} from './timetable-write-lock';

function toCurriculumPlanResponse(
  plan: CurriculumPlan,
): CurriculumPlanResponse {
  return {
    id: plan.id,
    faculty: plan.faculty,
    title: plan.title,
    academicYear: plan.academicYear,
    semester: plan.semester,
    studySemester: plan.studySemester,
    isDraft: plan.isDraft,
  };
}

function toSemesterCalendarResponse(
  calendar: SemesterCalendar,
): SemesterCalendarResponse {
  return {
    id: calendar.id,
    academicYear: calendar.academicYear,
    semester: calendar.semester,
    startDate: toIsoDateString(calendar.startDate),
    teachingWeeks: calendar.teachingWeeks,
    excludedDates: calendar.excludedDates,
    makeupSaturdays: parseMakeupSaturdays(calendar),
  };
}

function assertValidAcademicYear(academicYear: string): void {
  if (!isValidAcademicYear(academicYear)) {
    throw new BadRequestException(
      'Academic year must be consecutive years formatted as YYYY/YYYY',
    );
  }
}

function toCurriculumPlanData(dto: CreateCurriculumPlanDto): {
  faculty: string;
  title: string;
  academicYear: string;
  semester: number;
  studySemester: number | null;
  isDraft: boolean;
} {
  assertValidAcademicYear(dto.academicYear);

  if (
    dto.studySemester !== undefined &&
    getSemesterOfYear(dto.studySemester) !== dto.semester
  ) {
    throw new BadRequestException(
      'Study semester does not match the semester of the academic year',
    );
  }

  return {
    faculty: dto.faculty,
    title: dto.title,
    academicYear: dto.academicYear,
    semester: dto.semester,
    studySemester: dto.studySemester ?? null,
    isDraft: dto.isDraft ?? true,
  };
}

async function assertCalendarChangePreservesPublishedEvents({
  tx,
  calendarId,
  start,
  end,
  dto,
}: {
  tx: Prisma.TransactionClient;
  calendarId: string;
  start: Date;
  end: Date;
  dto: CreateSemesterCalendarDto;
}): Promise<void> {
  const publishedEvents = await tx.timetableEvent.findMany({
    where: {
      timetableVersion: {
        semesterCalendarId: calendarId,
        status: TimetableStatus.PUBLISHED,
      },
      isCancelled: false,
    },
    select: {
      date: true,
      teachingAssignment: { select: { isSaturdayOnly: true } },
      timetableVersion: { select: { automaticMakeupDates: true } },
    },
  });
  const makeupDates = new Set(
    dto.makeupSaturdays?.map((entry) => entry.date) ?? [],
  );

  const conflictsWithPublished = publishedEvents.some((event) => {
    const isoDate = toIsoDateString(event.date);

    if (event.date < start || event.date >= end) {
      return true;
    }

    if (dto.excludedDates?.includes(isoDate)) {
      return true;
    }

    const isUnapprovedSaturday =
      event.date.getUTCDay() === TIMETABLE_WEEKDAY.SATURDAY &&
      !event.teachingAssignment?.isSaturdayOnly &&
      !makeupDates.has(isoDate) &&
      !(event.timetableVersion?.automaticMakeupDates ?? []).includes(isoDate);

    return isUnapprovedSaturday;
  });

  if (conflictsWithPublished) {
    throw new ConflictException(
      'Calendar change would exclude published classes',
    );
  }
}

@Injectable()
export class TimetableCatalogService {
  constructor(private readonly prisma: PrismaService) {}

  async createAcademicGroup(
    dto: CreateAcademicGroupDto,
  ): Promise<AcademicGroupResponse> {
    assertValidAcademicYear(dto.academicYear);

    try {
      const created = await this.prisma.academicGroup.create({
        data: {
          code: dto.code,
          degreeLevel: dto.degreeLevel,
          studyForm: dto.studyForm,
          entryYear: dto.entryYear,
          academicYear: dto.academicYear,
          subgroups:
            dto.subgroups && dto.subgroups.length > 0
              ? {
                  create: dto.subgroups.map((name) => ({ name })),
                }
              : undefined,
        },
        include: { subgroups: true },
      });

      return toAcademicGroupResponse(created);
    } catch (error) {
      if (getPrismaErrorCode(error) === PRISMA_ERROR_CODE.UNIQUE_CONSTRAINT) {
        throw new ConflictException(
          `Academic group '${dto.code}' already exists`,
        );
      }

      throw error;
    }
  }

  async listAcademicGroups(): Promise<AcademicGroupResponse[]> {
    const groups = await this.prisma.academicGroup.findMany({
      include: { subgroups: true },
      orderBy: { code: 'asc' },
    });

    return groups.map(toAcademicGroupResponse);
  }

  async listAcademicStreams(): Promise<AcademicStreamResponse[]> {
    return this.prisma.academicStream.findMany({
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
    });
  }

  async listTeachers(): Promise<SafeTeacherResponse[]> {
    return this.prisma.user.findMany({
      where: { roles: { has: Role.INSTRUCTOR } },
      select: TEACHER_SAFE_SELECT,
      orderBy: { name: 'asc' },
    });
  }

  async createCurriculumPlan(
    dto: CreateCurriculumPlanDto,
  ): Promise<CurriculumPlanResponse> {
    const created = await this.prisma.curriculumPlan.create({
      data: toCurriculumPlanData(dto),
    });

    return toCurriculumPlanResponse(created);
  }

  async listCurriculumPlans(): Promise<CurriculumPlanResponse[]> {
    const plans = await this.prisma.curriculumPlan.findMany({
      where: { isArchived: false },
      orderBy: [
        { academicYear: 'desc' },
        { semester: 'desc' },
        { title: 'asc' },
      ],
    });

    return plans.map(toCurriculumPlanResponse);
  }

  async getCurriculumPlan(id: string): Promise<CurriculumPlanResponse> {
    const plan = await this.prisma.curriculumPlan.findUnique({
      where: { id },
      include: {
        teachingAssignments: {
          where: { deletedAt: null },
          include: TEACHING_ASSIGNMENT_INCLUDE,
        },
      },
    });

    if (!plan) {
      throw new NotFoundException(`Curriculum plan with ID '${id}' not found`);
    }

    return {
      ...toCurriculumPlanResponse(plan),
      teachingAssignments: plan.teachingAssignments.map(
        toTeachingAssignmentResponse,
      ),
    };
  }

  async configureSemesterCalendar(
    dto: CreateSemesterCalendarDto,
  ): Promise<SemesterCalendarResponse> {
    assertValidAcademicYear(dto.academicYear);

    return runSerializableTransaction(
      this.prisma,
      async (tx) => {
        await lockTimetableWrites(
          tx,
          `calendar:${dto.academicYear}:${dto.semester}`,
        );

        const start = new Date(dto.startDate);
        const end = new Date(
          getSemesterEndMs(start.getTime(), dto.teachingWeeks),
        );

        const isValidCalendar = isValidSemesterCalendar({
          startDate: dto.startDate,
          teachingWeeks: dto.teachingWeeks,
          excludedDates: dto.excludedDates ?? [],
          makeupSaturdays: dto.makeupSaturdays ?? [],
        });

        if (!isValidCalendar) {
          throw new BadRequestException(
            'Makeup Saturdays must be distinct Saturdays within the semester teaching weeks',
          );
        }

        const existing = await tx.semesterCalendar.findUnique({
          where: {
            academicYear_semester: {
              academicYear: dto.academicYear,
              semester: dto.semester,
            },
          },
        });

        if (existing) {
          await assertCalendarChangePreservesPublishedEvents({
            tx,
            calendarId: existing.id,
            start,
            end,
            dto,
          });
        }

        const makeupSaturdays = (dto.makeupSaturdays ?? []).map((entry) => ({
          date: entry.date,
          followsWeekday: entry.followsWeekday,
        })) satisfies Prisma.InputJsonValue;

        try {
          const saved = await tx.semesterCalendar.upsert({
            where: {
              academicYear_semester: {
                academicYear: dto.academicYear,
                semester: dto.semester,
              },
            },
            create: {
              academicYear: dto.academicYear,
              semester: dto.semester,
              startDate: start,
              teachingWeeks: dto.teachingWeeks,
              excludedDates: dto.excludedDates ?? [],
              makeupSaturdays,
            },
            update: {
              startDate: start,
              teachingWeeks: dto.teachingWeeks,
              excludedDates: dto.excludedDates ?? [],
              makeupSaturdays,
            },
          });

          return toSemesterCalendarResponse(saved);
        } catch (error) {
          if (
            getPrismaErrorCode(error) === PRISMA_ERROR_CODE.UNIQUE_CONSTRAINT
          ) {
            throw new ConflictException(
              'Calendar changed concurrently; retry saving',
            );
          }

          throw error;
        }
      },
      { conflictMessage: 'Calendar changed concurrently; retry saving' },
    );
  }

  async getSemesterCalendar(
    academicYear: string,
    semester: number,
  ): Promise<SemesterCalendarResponse> {
    const calendar = await this.prisma.semesterCalendar.findUnique({
      where: {
        academicYear_semester: {
          academicYear,
          semester,
        },
      },
    });

    if (!calendar) {
      throw new NotFoundException(
        `Semester calendar not found for academic year '${academicYear}' and semester ${semester}`,
      );
    }

    return toSemesterCalendarResponse(calendar);
  }
}
