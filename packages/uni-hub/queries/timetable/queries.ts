import { queryOptions, type QueryKey } from '@tanstack/react-query';
import {
  DEFAULT_RESCHEDULE_PAGE_SIZE,
  type RescheduleRequestStatus,
} from '@core/constants/timetable';
import type { AcademicGroupResponse, AcademicStreamResponse } from '@core/types/academic-groups';
import type {
  CurriculumPlanResponse,
  IcsCalendarEvent,
  RescheduleRequestPage,
  SafeTeacherResponse,
  SemesterCalendarResponse,
  TeacherSlotPreference,
  TeachingAssignmentResponse,
} from '@core/types/timetable';
import { timetableApi } from '@uni-hub/services/api.timetable';
import { asList } from '@uni-hub/utils/arrays';
import { timetableKeys } from './queryKeys';

export type TimetableQueryOptions<TData, TKey extends QueryKey> = ReturnType<
  typeof queryOptions<TData, Error, TData, TKey>
>;

async function loadCurriculumPlans(): Promise<CurriculumPlanResponse[]> {
  const response = await timetableApi.listCurriculumPlans();

  return asList(response.data);
}

async function loadTeachers(): Promise<SafeTeacherResponse[]> {
  const response = await timetableApi.listTeachers();

  return asList(response.data);
}

async function loadAcademicStreams(): Promise<AcademicStreamResponse[]> {
  const response = await timetableApi.listAcademicStreams();

  return asList(response.data);
}

async function loadAcademicGroups(): Promise<AcademicGroupResponse[]> {
  const response = await timetableApi.listAcademicGroups();

  return asList(response.data);
}

async function loadTeachingAssignments(planId: string): Promise<TeachingAssignmentResponse[]> {
  const response = await timetableApi.listTeachingAssignments(planId);

  return asList(response.data);
}

async function loadSemesterCalendar(
  academicYear: string,
  semester: number,
): Promise<SemesterCalendarResponse> {
  const response = await timetableApi.getSemesterCalendar(academicYear, semester);

  return response.data;
}

async function loadSemesterSlotPreferences(
  semesterCalendarId: string,
): Promise<TeacherSlotPreference[]> {
  const response = await timetableApi.listSemesterSlotPreferences(semesterCalendarId);

  return asList(response.data);
}

async function loadPreferenceSemesters(): Promise<SemesterCalendarResponse[]> {
  const response = await timetableApi.listPreferenceSemesters();

  return asList(response.data);
}

async function loadMySlotPreferences(semesterCalendarId: string): Promise<TeacherSlotPreference[]> {
  const response = await timetableApi.getMySlotPreferences(semesterCalendarId);

  return asList(response.data);
}

async function loadMyScheduleEvents(): Promise<IcsCalendarEvent[]> {
  const response = await timetableApi.getMyScheduleEvents();

  return asList(response.data);
}

type RescheduleRequestsQueryParams = {
  userId: string | null;
  isAdmin: boolean;
  status: RescheduleRequestStatus | undefined;
  page: number;
};

async function loadRescheduleRequests({
  isAdmin,
  status,
  page,
}: Omit<RescheduleRequestsQueryParams, 'userId'>): Promise<RescheduleRequestPage> {
  const response = await timetableApi.listRescheduleRequests(
    { page, pageSize: DEFAULT_RESCHEDULE_PAGE_SIZE, ...(status && { status }) },
    !isAdmin,
  );

  return response.data;
}

export const curriculumPlansQueryOptions = queryOptions({
  queryKey: timetableKeys.curriculumPlans(),
  queryFn: loadCurriculumPlans,
});

export const teachersQueryOptions = queryOptions({
  queryKey: timetableKeys.teachers(),
  queryFn: loadTeachers,
});

export const academicStreamsQueryOptions = queryOptions({
  queryKey: timetableKeys.academicStreams(),
  queryFn: loadAcademicStreams,
});

export const academicGroupsQueryOptions = queryOptions({
  queryKey: timetableKeys.academicGroups(),
  queryFn: loadAcademicGroups,
});

export function teachingAssignmentsQueryOptions(
  planId: string,
): TimetableQueryOptions<
  TeachingAssignmentResponse[],
  ReturnType<typeof timetableKeys.teachingAssignments>
> {
  return queryOptions({
    queryKey: timetableKeys.teachingAssignments(planId),
    queryFn: () => loadTeachingAssignments(planId),
    enabled: Boolean(planId),
  });
}

export function semesterCalendarQueryOptions(
  academicYear: string,
  semester: number,
): TimetableQueryOptions<
  SemesterCalendarResponse,
  ReturnType<typeof timetableKeys.semesterCalendar>
> {
  return queryOptions({
    queryKey: timetableKeys.semesterCalendar(academicYear, semester),
    queryFn: () => loadSemesterCalendar(academicYear, semester),
    enabled: Boolean(academicYear) && semester > 0,
  });
}

export function semesterSlotPreferencesQueryOptions(
  semesterCalendarId: string,
): TimetableQueryOptions<
  TeacherSlotPreference[],
  ReturnType<typeof timetableKeys.semesterSlotPreferences>
> {
  return queryOptions({
    queryKey: timetableKeys.semesterSlotPreferences(semesterCalendarId),
    queryFn: () => loadSemesterSlotPreferences(semesterCalendarId),
    enabled: Boolean(semesterCalendarId),
  });
}

export const preferenceSemestersQueryOptions = queryOptions({
  queryKey: timetableKeys.preferenceSemesters(),
  queryFn: loadPreferenceSemesters,
});

export function mySlotPreferencesQueryOptions(
  semesterCalendarId: string,
): TimetableQueryOptions<
  TeacherSlotPreference[],
  ReturnType<typeof timetableKeys.mySlotPreferences>
> {
  return queryOptions({
    queryKey: timetableKeys.mySlotPreferences(semesterCalendarId),
    queryFn: () => loadMySlotPreferences(semesterCalendarId),
    enabled: Boolean(semesterCalendarId),
  });
}

export function myScheduleEventsQueryOptions(
  userId: string | null,
): TimetableQueryOptions<IcsCalendarEvent[], ReturnType<typeof timetableKeys.myEvents>> {
  return queryOptions({
    queryKey: timetableKeys.myEvents(userId),
    queryFn: loadMyScheduleEvents,
    enabled: Boolean(userId),
  });
}

export function rescheduleRequestsQueryOptions({
  userId,
  isAdmin,
  status,
  page,
}: RescheduleRequestsQueryParams): TimetableQueryOptions<
  RescheduleRequestPage,
  ReturnType<typeof timetableKeys.rescheduleRequests>
> {
  return queryOptions({
    queryKey: timetableKeys.rescheduleRequests({
      userId,
      isAdmin,
      status: status ?? 'ALL',
      page,
    }),
    queryFn: () => loadRescheduleRequests({ isAdmin, status, page }),
    enabled: Boolean(userId),
  });
}
