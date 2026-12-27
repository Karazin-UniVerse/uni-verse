import type { RescheduleRequestStatus } from '@core/constants/timetable';

export const timetableKeys = {
  all: ['timetable'] as const,
  myEventsRoot: () => [...timetableKeys.all, 'myEvents'] as const,
  myEvents: (userId: string | null) => [...timetableKeys.myEventsRoot(), userId] as const,
  curriculumPlans: () => [...timetableKeys.all, 'curriculumPlans'] as const,
  teachers: () => [...timetableKeys.all, 'teachers'] as const,
  academicStreams: () => [...timetableKeys.all, 'academicStreams'] as const,
  academicGroups: () => [...timetableKeys.all, 'academicGroups'] as const,
  teachingAssignments: (planId: string) =>
    [...timetableKeys.all, 'teachingAssignments', planId] as const,
  semesterCalendar: (academicYear: string, semester: number) =>
    [...timetableKeys.all, 'semesterCalendar', academicYear, semester] as const,
  semesterSlotPreferences: (semesterCalendarId: string) =>
    [...timetableKeys.all, 'semesterSlotPreferences', semesterCalendarId] as const,
  preferenceSemesters: () => [...timetableKeys.all, 'preferenceSemesters'] as const,
  mySlotPreferences: (semesterCalendarId: string) =>
    [...timetableKeys.all, 'mySlotPreferences', semesterCalendarId] as const,
  rescheduleRequestsRoot: () => [...timetableKeys.all, 'rescheduleRequests'] as const,
  rescheduleRequests: (params: {
    userId: string | null;
    isAdmin: boolean;
    status: RescheduleRequestStatus | null;
    page: number;
  }) => [...timetableKeys.rescheduleRequestsRoot(), params] as const,
} as const;
