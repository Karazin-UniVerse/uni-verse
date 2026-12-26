import {
  ACADEMIC_HOURS_PER_PAIR,
  MAX_ACADEMIC_HOURS,
  MAX_DISCIPLINE_TITLE_LENGTH,
  TIMETABLE_ASSIGNMENT_TEACHING_TYPE,
  TIMETABLE_TEACHING_TYPE,
  type TimetableAssignmentTeachingType,
} from '@core/constants/timetable';
import type { AcademicGroupResponse, AcademicStreamResponse } from '@core/types/academic-groups';
import type {
  CreateTeachingAssignmentRequest,
  TeacherSlotPreference,
  TeachingAssignmentResponse,
} from '@core/types/timetable';
import { normalizeTeachingType } from '@uni-hub/utils/timetable';

export interface WorkloadRow {
  id: string;
  groupKey: string;
  disciplineTitle: string;
  teachingType: TimetableAssignmentTeachingType;
  academicHours: number;
  isSaturdayOnly: boolean;
  hasLateSlotAuthorization: boolean;
  teacherId?: string;
  groupId?: string;
  subgroupId?: string;
  streamId?: string;
}

export type WorkloadGroup = {
  key: string;
  title: string;
  rows: WorkloadRow[];
};

export type SummarizeWorkloadParams = {
  workload: WorkloadRow[];
  teachingWeeks: number;
  preferences: TeacherSlotPreference[];
};

export type WorkloadSummaryStats = {
  count: number;
  hours: number;
  pairsPerWeek: number;
  unassignedCount: number;
  teacherCount: number;
  filledPreferencesCount: number;
};

export const DEFAULT_WORKLOAD_ACADEMIC_HOURS = 32;

const toAssignmentTeachingType = (rawType?: string): TimetableAssignmentTeachingType => {
  const normalized = normalizeTeachingType(rawType);

  return normalized === TIMETABLE_TEACHING_TYPE.EXAM
    ? TIMETABLE_ASSIGNMENT_TEACHING_TYPE.LECTURE
    : normalized;
};

export const mapAssignmentToWorkloadRow = (
  assignment: TeachingAssignmentResponse,
): WorkloadRow => ({
  id: assignment.id,
  groupKey: assignment.disciplineTitle.trim() || assignment.id,
  disciplineTitle: assignment.disciplineTitle,
  teachingType: toAssignmentTeachingType(assignment.teachingType),
  academicHours: assignment.academicHours,
  teacherId: assignment.teacherId ?? undefined,
  groupId: assignment.groupId ?? undefined,
  subgroupId: assignment.subgroupId ?? undefined,
  streamId: assignment.streamId ?? undefined,
  isSaturdayOnly: Boolean(assignment.isSaturdayOnly),
  hasLateSlotAuthorization: Boolean(assignment.hasLateSlotAuthorization),
});

/** Rows of one discipline sit together under a stable client-side groupKey. */
export const groupWorkloadByTitle = (rows: WorkloadRow[]): WorkloadGroup[] => {
  const byKey = new Map<string, WorkloadRow[]>();

  for (const row of rows) {
    const key = row.groupKey || row.id;

    byKey.set(key, [...(byKey.get(key) ?? []), row]);
  }

  return [...byKey.entries()].map(([key, group]) => ({
    key,
    title: group[0].disciplineTitle,
    rows: group,
  }));
};

const findGroup = (
  groups: AcademicGroupResponse[],
  groupIdOrCode?: string,
): AcademicGroupResponse | undefined =>
  groups.find((group) => group.id === groupIdOrCode || group.code === groupIdOrCode);

type GroupOrStreamChange = {
  row: WorkloadRow;
  value: string;
  groups: AcademicGroupResponse[];
  streams: AcademicStreamResponse[];
};

/** The row after picking a group or a lecture stream in the shared selector. */
export const withGroupOrStream = ({
  row,
  value,
  groups,
  streams,
}: GroupOrStreamChange): WorkloadRow => {
  if (streams.some((stream) => stream.id === value)) {
    return { ...row, streamId: value, groupId: undefined, subgroupId: undefined };
  }

  const matchedGroup = findGroup(groups, value);
  const previousSubgroup = findGroup(groups, row.groupId)?.subgroups?.find(
    ({ id }) => id === row.subgroupId,
  );
  const subgroupId = matchedGroup?.subgroups?.find(
    ({ name }) => name === previousSubgroup?.name,
  )?.id;

  return { ...row, groupId: matchedGroup?.id ?? value, streamId: undefined, subgroupId };
};

export const getSelectedGroupOrStream = (
  row: WorkloadRow,
  groups: AcademicGroupResponse[],
): string => {
  if (row.streamId) {
    return row.streamId;
  }

  if (row.groupId) {
    return findGroup(groups, row.groupId)?.id ?? row.groupId;
  }

  return groups[0]?.id ?? '';
};

export const isValidWorkloadRow = (row: WorkloadRow): boolean =>
  row.disciplineTitle.trim().length > 0 &&
  row.disciplineTitle.trim().length <= MAX_DISCIPLINE_TITLE_LENGTH &&
  Number.isInteger(row.academicHours) &&
  row.academicHours >= ACADEMIC_HOURS_PER_PAIR &&
  row.academicHours <= MAX_ACADEMIC_HOURS &&
  row.academicHours % ACADEMIC_HOURS_PER_PAIR === 0;

export const toAssignmentPayload = (
  row: WorkloadRow,
  curriculumPlanId: string,
): CreateTeachingAssignmentRequest => ({
  curriculumPlanId,
  disciplineTitle: row.disciplineTitle.trim(),
  teachingType: row.teachingType,
  academicHours: row.academicHours,
  teacherId: row.teacherId || null,
  groupId: row.groupId?.trim() || undefined,
  subgroupId: row.subgroupId?.trim() || null,
  streamId: row.streamId?.trim() || undefined,
  isSaturdayOnly: row.isSaturdayOnly,
  hasLateSlotAuthorization: row.hasLateSlotAuthorization,
});

export const summarizeWorkload = ({
  workload,
  teachingWeeks,
  preferences,
}: SummarizeWorkloadParams): WorkloadSummaryStats => {
  const hours = workload.reduce((total, row) => total + row.academicHours, 0);
  const pairsPerWeek =
    teachingWeeks > 0 ? Math.round(hours / ACADEMIC_HOURS_PER_PAIR / teachingWeeks) : 0;
  const unassignedCount = workload.filter((row) => !row.teacherId).length;
  const teacherIds = new Set(workload.flatMap((row) => (row.teacherId ? [row.teacherId] : [])));
  const filledIds = new Set(preferences.map((slot) => slot.teacherId));
  const filledPreferencesCount = [...teacherIds].filter((teacherId) =>
    filledIds.has(teacherId),
  ).length;

  return {
    count: workload.length,
    hours,
    pairsPerWeek,
    unassignedCount,
    teacherCount: teacherIds.size,
    filledPreferencesCount,
  };
};
