import type { QueryClient } from '@tanstack/react-query';
import { timetableKeys } from './queryKeys';

export function invalidateTimetableAll(queryClient: QueryClient): Promise<void> {
  return queryClient.invalidateQueries({ queryKey: timetableKeys.all });
}

export function invalidateMySchedule(queryClient: QueryClient): Promise<void> {
  return queryClient.invalidateQueries({ queryKey: timetableKeys.myEventsRoot() });
}

export function invalidateCurriculumPlans(queryClient: QueryClient): Promise<void> {
  return queryClient.invalidateQueries({ queryKey: timetableKeys.curriculumPlans(), exact: true });
}

export function invalidateTeachingAssignments(
  queryClient: QueryClient,
  planId: string,
): Promise<void> {
  return queryClient.invalidateQueries({
    queryKey: timetableKeys.teachingAssignments(planId),
    exact: true,
  });
}

export async function invalidateSemesterCalendar(
  queryClient: QueryClient,
  academicYear: string,
  semester: number,
): Promise<void> {
  await Promise.all([
    queryClient.invalidateQueries({
      queryKey: timetableKeys.semesterCalendar(academicYear, semester),
      exact: true,
    }),
    queryClient.invalidateQueries({
      queryKey: timetableKeys.preferenceSemesters(),
      exact: true,
    }),
  ]);
}

export function invalidateSemesterSlotPreferences(
  queryClient: QueryClient,
  semesterCalendarId: string,
): Promise<void> {
  return queryClient.invalidateQueries({
    queryKey: timetableKeys.semesterSlotPreferences(semesterCalendarId),
    exact: true,
  });
}

export function invalidateRescheduleRequests(queryClient: QueryClient): Promise<void> {
  return queryClient.invalidateQueries({ queryKey: timetableKeys.rescheduleRequestsRoot() });
}
