import type { QueryClient } from '@tanstack/react-query';
import type { CurriculumPlanResponse } from '@core/types/timetable';
import { timetableKeys } from './queryKeys';

export function invalidateTimetableAll(
  queryClient: QueryClient,
  options?: { throwOnError?: boolean },
): Promise<void> {
  return queryClient.invalidateQueries({ queryKey: timetableKeys.all }, options);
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

export async function invalidateSlotPreferences(
  queryClient: QueryClient,
  semesterCalendarId: string,
): Promise<void> {
  await Promise.all([
    queryClient.invalidateQueries({
      queryKey: timetableKeys.mySlotPreferences(semesterCalendarId),
      exact: true,
    }),
    queryClient.invalidateQueries({
      queryKey: timetableKeys.semesterSlotPreferences(semesterCalendarId),
      exact: true,
    }),
  ]);
}

export function invalidateRescheduleRequests(queryClient: QueryClient): Promise<void> {
  return queryClient.invalidateQueries({ queryKey: timetableKeys.rescheduleRequestsRoot() });
}

export function prependCurriculumPlan(
  queryClient: QueryClient,
  plan: CurriculumPlanResponse,
): void {
  queryClient.setQueryData<CurriculumPlanResponse[]>(timetableKeys.curriculumPlans(), (current) => {
    if (!current) {
      return current;
    }

    if (current.some((existing) => existing.id === plan.id)) {
      return current;
    }

    return [plan, ...current];
  });
}
