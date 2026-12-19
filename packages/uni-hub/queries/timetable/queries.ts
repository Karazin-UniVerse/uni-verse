import { queryOptions, type QueryKey } from '@tanstack/react-query';
import {
  DEFAULT_RESCHEDULE_PAGE_SIZE,
  type RescheduleRequestStatus,
} from '@core/constants/timetable';
import type {
  IcsCalendarEvent,
  RescheduleRequestPage,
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

async function unwrapList<T>(request: Promise<{ data: T[] }>): Promise<T[]> {
  const response = await request;

  return asList(response.data);
}

async function loadSemesterCalendar(
  academicYear: string,
  semester: number,
): Promise<SemesterCalendarResponse> {
  const response = await timetableApi.getSemesterCalendar(academicYear, semester);

  return response.data;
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
  const query = { page, pageSize: DEFAULT_RESCHEDULE_PAGE_SIZE, ...(status && { status }) };
  const response = isAdmin
    ? await timetableApi.listRescheduleRequests(query)
    : await timetableApi.listMyRescheduleRequests(query);

  return response.data;
}

export const curriculumPlansQueryOptions = queryOptions({
  queryKey: timetableKeys.curriculumPlans(),
  queryFn: () => unwrapList(timetableApi.listCurriculumPlans()),
});

export const teachersQueryOptions = queryOptions({
  queryKey: timetableKeys.teachers(),
  queryFn: () => unwrapList(timetableApi.listTeachers()),
});

export const academicStreamsQueryOptions = queryOptions({
  queryKey: timetableKeys.academicStreams(),
  queryFn: () => unwrapList(timetableApi.listAcademicStreams()),
});

export const academicGroupsQueryOptions = queryOptions({
  queryKey: timetableKeys.academicGroups(),
  queryFn: () => unwrapList(timetableApi.listAcademicGroups()),
});

export function teachingAssignmentsQueryOptions(
  planId: string,
): TimetableQueryOptions<
  TeachingAssignmentResponse[],
  ReturnType<typeof timetableKeys.teachingAssignments>
> {
  return queryOptions({
    queryKey: timetableKeys.teachingAssignments(planId),
    queryFn: () => unwrapList(timetableApi.listTeachingAssignments(planId)),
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
    queryFn: () => unwrapList(timetableApi.listSemesterSlotPreferences(semesterCalendarId)),
    enabled: Boolean(semesterCalendarId),
  });
}

export const preferenceSemestersQueryOptions = queryOptions({
  queryKey: timetableKeys.preferenceSemesters(),
  queryFn: () => unwrapList(timetableApi.listPreferenceSemesters()),
});

export function mySlotPreferencesQueryOptions(
  semesterCalendarId: string,
): TimetableQueryOptions<
  TeacherSlotPreference[],
  ReturnType<typeof timetableKeys.mySlotPreferences>
> {
  return queryOptions({
    queryKey: timetableKeys.mySlotPreferences(semesterCalendarId),
    queryFn: () => unwrapList(timetableApi.getMySlotPreferences(semesterCalendarId)),
    enabled: Boolean(semesterCalendarId),
  });
}

export function myScheduleEventsQueryOptions(
  userId: string | null,
): TimetableQueryOptions<IcsCalendarEvent[], ReturnType<typeof timetableKeys.myEvents>> {
  return queryOptions({
    queryKey: timetableKeys.myEvents(userId),
    queryFn: () => unwrapList(timetableApi.getMyScheduleEvents()),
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
      status: status ?? null,
      page,
    }),
    queryFn: () => loadRescheduleRequests({ isAdmin, status, page }),
    enabled: Boolean(userId),
    // Keep the old page while the next one loads, but never show another user's requests.
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[2]?.userId === userId ? previous : undefined,
  });
}
