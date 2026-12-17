import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import type { SemesterCalendarResponse, TeacherSlotPreference } from '@core/types/timetable';
import {
  semesterCalendarQueryOptions,
  semesterSlotPreferencesQueryOptions,
} from '@uni-hub/queries/timetable/queries';

type SemesterCalendarQueries = {
  calendar: UseQueryResult<SemesterCalendarResponse>;
  preferences: UseQueryResult<TeacherSlotPreference[]>;
};

/** The semester calendar and the teacher slot preferences recorded against it. */
export function useSemesterCalendar(
  academicYear: string,
  semester: number,
): SemesterCalendarQueries {
  const calendar = useQuery({
    ...semesterCalendarQueryOptions(academicYear, semester),
    // A missing calendar is a 404 the admin fixes in the form; retrying it only delays the prompt.
    retry: false,
  });
  const preferences = useQuery(semesterSlotPreferencesQueryOptions(calendar.data?.id ?? ''));

  return { calendar, preferences };
}
