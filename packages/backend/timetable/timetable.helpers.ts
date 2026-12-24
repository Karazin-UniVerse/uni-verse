import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import type {
  AcademicStudyForm,
  DegreeLevel,
} from '@universe/core/constants/academic-groups';
import { ISO_DATE_LENGTH } from '@universe/core/constants/date';
import { TIMETABLE_WEEKDAY } from '@universe/core/constants/timetable';
import type { AcademicGroupResponse } from '@universe/core/types/academic-groups';
import type {
  AutomaticMakeupDay,
  ScheduledEvent,
  TeacherUnavailability,
  TeachingAssignmentResponse,
} from '@universe/core/types/timetable';
import {
  formatIsoDate,
  parseIsoDate,
} from '@universe/core/utils/timetable/calendar';
import {
  Prisma,
  type AcademicGroup,
  type AcademicStream,
  type AcademicSubgroup,
  type SemesterCalendar,
  type TeachingAssignment,
  type TimetableEvent,
} from '@universe/database';

export const TEACHER_SAFE_SELECT = {
  id: true,
  name: true,
  roles: true,
} as const;

export const SLOT_PREFERENCE_SELECT = {
  teacherId: true,
  semesterCalendarId: true,
  weekday: true,
  pair: true,
  preference: true,
} as const;

export const TEACHING_ASSIGNMENT_INCLUDE = {
  teacher: { select: TEACHER_SAFE_SELECT },
  group: true,
  subgroup: true,
  stream: true,
} as const;

export type TeachingAssignmentWithDetails =
  Prisma.TeachingAssignmentGetPayload<{
    include: typeof TEACHING_ASSIGNMENT_INCLUDE;
  }>;

type AssignmentWithRelations = TeachingAssignment & {
  group?: AcademicGroup | null;
  subgroup?: AcademicSubgroup | null;
  stream?: (AcademicStream & { groups?: AcademicGroup[] }) | null;
  curriculumPlan?: { studySemester: number | null } | null;
};

export function toIsoDateString(value: Date | string): string {
  return value instanceof Date
    ? formatIsoDate(value.getTime())
    : value.slice(0, ISO_DATE_LENGTH);
}

export function toAcademicGroupResponse(
  group: AcademicGroup & { subgroups?: AcademicSubgroup[] },
): AcademicGroupResponse {
  return {
    id: group.id,
    code: group.code,
    degreeLevel: group.degreeLevel as DegreeLevel,
    studyForm: group.studyForm as AcademicStudyForm,
    entryYear: group.entryYear,
    academicYear: group.academicYear,
    ...(group.subgroups !== undefined
      ? {
          subgroups: group.subgroups.map((subgroup) => ({
            id: subgroup.id,
            name: subgroup.name,
            academicGroupId: subgroup.academicGroupId,
          })),
        }
      : {}),
  };
}

export function buildGroupIds(
  assignment?: AssignmentWithRelations | null,
): string[] {
  return [
    ...new Set([
      ...(assignment?.groupId ? [assignment.groupId] : []),
      ...(assignment?.subgroup?.academicGroupId
        ? [assignment.subgroup.academicGroupId]
        : []),
      ...(assignment?.stream?.groups?.map((group) => group.id) ?? []),
    ]),
  ];
}

export function toTeachingAssignmentResponse(
  assignment: TeachingAssignmentWithDetails,
): TeachingAssignmentResponse {
  return {
    id: assignment.id,
    curriculumPlanId: assignment.curriculumPlanId,
    disciplineTitle: assignment.disciplineTitle,
    teachingType: assignment.teachingType,
    academicHours: assignment.academicHours,
    teacherId: assignment.teacherId,
    isSaturdayOnly: assignment.isSaturdayOnly,
    hasLateSlotAuthorization: assignment.hasLateSlotAuthorization,
    groupId: assignment.groupId,
    subgroupId: assignment.subgroupId,
    streamId: assignment.streamId,
    meetingUrl: assignment.meetingUrl,
    teacher: assignment.teacher ?? undefined,
    group: assignment.group ? toAcademicGroupResponse(assignment.group) : null,
    subgroup: assignment.subgroup
      ? {
          id: assignment.subgroup.id,
          name: assignment.subgroup.name,
          academicGroupId: assignment.subgroup.academicGroupId,
        }
      : null,
    stream: assignment.stream
      ? {
          id: assignment.stream.id,
          name: assignment.stream.name,
        }
      : null,
  };
}

function isValidMakeupWeekday(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= TIMETABLE_WEEKDAY.MONDAY &&
    value <= TIMETABLE_WEEKDAY.FRIDAY
  );
}

export function parseMakeupSaturdays(
  calendar?: Pick<SemesterCalendar, 'makeupSaturdays'> | null,
): Array<{ date: string; followsWeekday: number }> {
  const entries: Array<{ date: string; followsWeekday: number }> = [];

  if (!Array.isArray(calendar?.makeupSaturdays)) {
    return entries;
  }

  for (const item of calendar.makeupSaturdays) {
    if (
      typeof item !== 'object' ||
      item === null ||
      !('date' in item) ||
      typeof item.date !== 'string' ||
      parseIsoDate(item.date) === null
    ) {
      continue;
    }

    const rawWeekday =
      'followsWeekday' in item ? item.followsWeekday : undefined;

    if (isValidMakeupWeekday(rawWeekday)) {
      entries.push({ date: item.date, followsWeekday: rawWeekday });
    }
  }

  return entries;
}

export function parseMakeupSaturdayDates(
  calendar?: Pick<SemesterCalendar, 'makeupSaturdays'> | null,
  automaticMakeupDates: readonly string[] = [],
): Set<string> {
  return new Set([
    ...parseMakeupSaturdays(calendar).map((entry) => entry.date),
    ...automaticMakeupDates,
  ]);
}

/** Everything `toScheduledEvent` needs from an assignment: participants and the study semester. */
export const EVENT_ASSIGNMENT_INCLUDE = {
  teachingAssignment: {
    include: {
      curriculumPlan: {
        select: { studySemester: true, academicYear: true, semester: true },
      },
      group: true,
      subgroup: true,
      stream: { include: { groups: true } },
    },
  },
} as const;

export function toScheduledEvent(
  event: TimetableEvent & {
    teachingAssignment?: AssignmentWithRelations | null;
  },
  makeupDates: Set<string>,
): ScheduledEvent {
  const assignment = event.teachingAssignment;
  const date = toIsoDateString(event.date);
  const teachingType = event.teachingTypeSnapshot ?? assignment?.teachingType;

  if (!teachingType) {
    throw new ConflictException(
      `Timetable event '${event.id}' is missing teachingType`,
    );
  }

  return {
    id: event.id,
    teachingAssignmentId: event.teachingAssignmentId,
    disciplineTitle:
      event.disciplineTitleSnapshot ?? assignment?.disciplineTitle ?? '',
    teachingType,
    teacherId: event.teacherIdSnapshot ?? undefined,
    groupIds: buildGroupIds(assignment),
    date,
    pair: event.pair,
    pairSpan: event.pairSpan,
    subgroupId: assignment?.subgroupId ?? undefined,
    streamId: assignment?.streamId ?? undefined,
    hasLateSlotAuthorization: assignment?.hasLateSlotAuthorization,
    isSaturdayOnly: assignment?.isSaturdayOnly,
    isMakeupSaturday: makeupDates.has(date),
    studySemester: assignment?.curriculumPlan?.studySemester ?? undefined,
  };
}

function parseAutomaticMakeupDayEntry(
  entry: unknown,
  targets: Set<string>,
  sources: Set<string>,
): AutomaticMakeupDay {
  if (
    typeof entry !== 'object' ||
    entry === null ||
    Array.isArray(entry) ||
    !('date' in entry) ||
    !('sourceDate' in entry) ||
    typeof entry.date !== 'string' ||
    typeof entry.sourceDate !== 'string'
  ) {
    throw new ConflictException('Invalid source-day compensation metadata');
  }

  const dateMs = parseIsoDate(entry.date);
  const sourceMs = parseIsoDate(entry.sourceDate);

  if (dateMs === null || sourceMs === null) {
    throw new ConflictException('Invalid source-day compensation metadata');
  }

  const sourceWeekday = new Date(sourceMs).getUTCDay();
  const isInvalidWeekday =
    new Date(dateMs).getUTCDay() !== TIMETABLE_WEEKDAY.SATURDAY ||
    sourceWeekday < TIMETABLE_WEEKDAY.MONDAY ||
    sourceWeekday > TIMETABLE_WEEKDAY.FRIDAY;

  if (
    isInvalidWeekday ||
    targets.has(entry.date) ||
    sources.has(entry.sourceDate)
  ) {
    throw new ConflictException('Invalid source-day compensation metadata');
  }

  targets.add(entry.date);
  sources.add(entry.sourceDate);

  return { date: entry.date, sourceDate: entry.sourceDate };
}

export function parseAutomaticMakeupDays(
  value?: Prisma.JsonValue,
): AutomaticMakeupDay[] {
  if (value === undefined) {
    return [];
  }

  if (!Array.isArray(value)) {
    throw new ConflictException('Invalid source-day compensation metadata');
  }

  const targets = new Set<string>();
  const sources = new Set<string>();

  return value.map((entry) =>
    parseAutomaticMakeupDayEntry(entry, targets, sources),
  );
}

export async function assertCalendarExists(
  db: {
    semesterCalendar: {
      findUnique: (args: {
        where: { id: string };
      }) => Promise<SemesterCalendar | null>;
    };
  },
  semesterCalendarId: string,
): Promise<SemesterCalendar> {
  const calendar = await db.semesterCalendar.findUnique({
    where: { id: semesterCalendarId },
  });

  if (!calendar) {
    throw new NotFoundException('Semester calendar not found');
  }

  return calendar;
}

export async function resolveSubgroupTarget({
  db,
  subgroupId,
  groupId,
}: {
  db: {
    academicSubgroup: {
      findUnique: (args: {
        where: { id: string };
      }) => Promise<AcademicSubgroup | null>;
    };
  };
  subgroupId?: string | null;
  groupId?: string | null;
}): Promise<string | null> {
  if (!subgroupId) {
    return groupId ?? null;
  }

  const subgroup = await db.academicSubgroup.findUnique({
    where: { id: subgroupId },
  });

  if (!subgroup) {
    throw new BadRequestException(`Subgroup '${subgroupId}' not found`);
  }

  if (groupId && subgroup.academicGroupId !== groupId) {
    throw new BadRequestException(
      `Subgroup '${subgroupId}' does not belong to group '${groupId}'`,
    );
  }

  return groupId ?? subgroup.academicGroupId;
}

export function dateWindowWhere(
  startDate: Date,
  endDate: Date,
): { gte: Date; lt: Date } {
  return { gte: startDate, lt: endDate };
}

export async function loadConfirmedUnavailability(
  db: {
    teacherUnavailability: {
      findMany: (args: {
        where: {
          isConfirmed: boolean;
          date?: { gte: Date; lt: Date };
        };
      }) => Promise<
        Array<{
          teacherId: string;
          date: Date;
          pair: number;
          isConfirmed: boolean;
        }>
      >;
    };
  },
  dateRange?: { gte: Date; lt: Date },
): Promise<TeacherUnavailability[]> {
  const records = await db.teacherUnavailability.findMany({
    where: {
      isConfirmed: true,
      ...(dateRange ? { date: dateRange } : {}),
    },
  });

  return records.map((entry) => ({
    teacherId: entry.teacherId,
    date: toIsoDateString(entry.date),
    pair: entry.pair,
    isConfirmed: entry.isConfirmed,
  }));
}
