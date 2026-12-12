import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient } from '@tanstack/react-query';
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
import { QUERY_STALE_TIME_MS } from '@uni-hub/constants/query';
import { timetableApi } from '@uni-hub/services/api.timetable';
import { timetableKeys } from './queryKeys';
import {
  academicGroupsQueryOptions,
  academicStreamsQueryOptions,
  curriculumPlansQueryOptions,
  myScheduleEventsQueryOptions,
  mySlotPreferencesQueryOptions,
  preferenceSemestersQueryOptions,
  rescheduleRequestsQueryOptions,
  semesterCalendarQueryOptions,
  semesterSlotPreferencesQueryOptions,
  teachersQueryOptions,
  teachingAssignmentsQueryOptions,
} from './queries';

describe('timetable queryKeys', () => {
  it('anchors every key under the timetable root key', () => {
    expect(timetableKeys.all).toEqual(['timetable']);
    expect(timetableKeys.myEventsRoot()).toEqual(['timetable', 'myEvents']);
    expect(timetableKeys.myEvents('user-1')).toEqual(['timetable', 'myEvents', 'user-1']);
    expect(timetableKeys.curriculumPlans()).toEqual(['timetable', 'curriculumPlans']);
    expect(timetableKeys.teachers()).toEqual(['timetable', 'teachers']);
    expect(timetableKeys.academicStreams()).toEqual(['timetable', 'academicStreams']);
    expect(timetableKeys.academicGroups()).toEqual(['timetable', 'academicGroups']);
    expect(timetableKeys.teachingAssignments('plan-1')).toEqual([
      'timetable',
      'teachingAssignments',
      'plan-1',
    ]);
    expect(timetableKeys.semesterCalendar('2026/2027', 1)).toEqual([
      'timetable',
      'semesterCalendar',
      '2026/2027',
      1,
    ]);
    expect(timetableKeys.semesterSlotPreferences('sem-1')).toEqual([
      'timetable',
      'semesterSlotPreferences',
      'sem-1',
    ]);
    expect(timetableKeys.preferenceSemesters()).toEqual(['timetable', 'preferenceSemesters']);
    expect(timetableKeys.mySlotPreferences('sem-1')).toEqual([
      'timetable',
      'mySlotPreferences',
      'sem-1',
    ]);
    expect(timetableKeys.rescheduleRequestsRoot()).toEqual(['timetable', 'rescheduleRequests']);
    expect(
      timetableKeys.rescheduleRequests({
        userId: 'user-1',
        isAdmin: false,
        status: 'PENDING',
        page: 1,
      }),
    ).toEqual([
      'timetable',
      'rescheduleRequests',
      { userId: 'user-1', isAdmin: false, status: 'PENDING', page: 1 },
    ]);
  });
});

describe('timetable queries', () => {
  let queryClient: QueryClient;

  beforeEach(() => {
    queryClient = new QueryClient({
      defaultOptions: { queries: { staleTime: QUERY_STALE_TIME_MS, retry: false } },
    });
  });

  afterEach(() => {
    queryClient.clear();
    vi.restoreAllMocks();
  });

  it('loads curriculum plans, teachers, streams, and groups', async () => {
    const plan: CurriculumPlanResponse = {
      id: 'plan-1',
      faculty: 'CS',
      title: 'CS 2026/2027',
      academicYear: '2026/2027',
      semester: 1,
      studySemester: 3,
      isDraft: false,
    };
    const teacher: SafeTeacherResponse = { id: 'teacher-1', name: 'Prof. A' };
    const stream: AcademicStreamResponse = { id: 'stream-1', name: 'KS-2026' };
    const group: AcademicGroupResponse = { id: 'group-1', code: 'KS-21' };

    vi.spyOn(timetableApi, 'listCurriculumPlans').mockResolvedValue({ data: [plan] });
    vi.spyOn(timetableApi, 'listTeachers').mockResolvedValue({ data: [teacher] });
    vi.spyOn(timetableApi, 'listAcademicStreams').mockResolvedValue({ data: [stream] });
    vi.spyOn(timetableApi, 'listAcademicGroups').mockResolvedValue({ data: [group] });

    await expect(queryClient.fetchQuery(curriculumPlansQueryOptions)).resolves.toEqual([plan]);
    await expect(queryClient.fetchQuery(teachersQueryOptions)).resolves.toEqual([teacher]);
    await expect(queryClient.fetchQuery(academicStreamsQueryOptions)).resolves.toEqual([stream]);
    await expect(queryClient.fetchQuery(academicGroupsQueryOptions)).resolves.toEqual([group]);
  });

  it('loads teaching assignments for a plan and disables empty plan ids', async () => {
    const assignment: TeachingAssignmentResponse = {
      id: 'assign-1',
      curriculumPlanId: 'plan-1',
      disciplineTitle: 'Algorithms',
      teachingType: 'LECTURE',
      academicHours: 32,
    };
    const listAssignments = vi
      .spyOn(timetableApi, 'listTeachingAssignments')
      .mockResolvedValue({ data: [assignment] });

    expect(teachingAssignmentsQueryOptions('').enabled).toBe(false);

    const options = teachingAssignmentsQueryOptions('plan-1');

    expect(options.enabled).toBe(true);
    await expect(queryClient.fetchQuery(options)).resolves.toEqual([assignment]);
    expect(listAssignments).toHaveBeenCalledWith('plan-1');
  });

  it('loads semester calendar and slot preferences', async () => {
    const calendar: SemesterCalendarResponse = {
      id: 'sem-1',
      academicYear: '2026/2027',
      semester: 1,
      startDate: '2026-09-01',
      teachingWeeks: 16,
    };
    const preference: TeacherSlotPreference = {
      teacherId: 'teacher-1',
      semesterCalendarId: 'sem-1',
      weekday: 1,
      pair: 2,
      preference: 'PREFERRED',
    };

    const getCalendar = vi
      .spyOn(timetableApi, 'getSemesterCalendar')
      .mockResolvedValue({ data: calendar });
    const listSemesterPrefs = vi
      .spyOn(timetableApi, 'listSemesterSlotPreferences')
      .mockResolvedValue({ data: [preference] });
    const listPrefSemesters = vi
      .spyOn(timetableApi, 'listPreferenceSemesters')
      .mockResolvedValue({ data: [calendar] });
    const getMyPrefs = vi
      .spyOn(timetableApi, 'getMySlotPreferences')
      .mockResolvedValue({ data: [preference] });

    expect(semesterCalendarQueryOptions('', 1).enabled).toBe(false);
    expect(semesterCalendarQueryOptions('2026/2027', 0).enabled).toBe(false);
    expect(semesterSlotPreferencesQueryOptions('').enabled).toBe(false);
    expect(mySlotPreferencesQueryOptions('').enabled).toBe(false);

    await expect(
      queryClient.fetchQuery(semesterCalendarQueryOptions('2026/2027', 1)),
    ).resolves.toEqual(calendar);
    await expect(
      queryClient.fetchQuery(semesterSlotPreferencesQueryOptions('sem-1')),
    ).resolves.toEqual([preference]);
    await expect(queryClient.fetchQuery(preferenceSemestersQueryOptions)).resolves.toEqual([
      calendar,
    ]);
    await expect(queryClient.fetchQuery(mySlotPreferencesQueryOptions('sem-1'))).resolves.toEqual([
      preference,
    ]);

    expect(getCalendar).toHaveBeenCalledWith('2026/2027', 1);
    expect(listSemesterPrefs).toHaveBeenCalledWith('sem-1');
    expect(listPrefSemesters).toHaveBeenCalledTimes(1);
    expect(getMyPrefs).toHaveBeenCalledWith('sem-1');
  });

  it('loads my schedule events and disables when userId is null', async () => {
    const event: IcsCalendarEvent = {
      id: 'evt-1',
      disciplineTitle: 'Math',
      date: '2026-09-02',
      pair: 1,
    };

    vi.spyOn(timetableApi, 'getMyScheduleEvents').mockResolvedValue({ data: [event] });

    expect(myScheduleEventsQueryOptions(null).enabled).toBe(false);

    const options = myScheduleEventsQueryOptions('user-1');

    expect(options.enabled).toBe(true);
    await expect(queryClient.fetchQuery(options)).resolves.toEqual([event]);
  });

  it('propagates API errors instead of swallowing them into empty arrays', async () => {
    vi.spyOn(timetableApi, 'listCurriculumPlans').mockRejectedValue(new Error('HTTP error 500'));
    vi.spyOn(timetableApi, 'getSemesterCalendar').mockRejectedValue(
      new Error('Calendar missing (HTTP 404)'),
    );

    await expect(queryClient.fetchQuery(curriculumPlansQueryOptions)).rejects.toThrow(
      'HTTP error 500',
    );
    await expect(
      queryClient.fetchQuery(semesterCalendarQueryOptions('2026/2027', 1)),
    ).rejects.toThrow('Calendar missing (HTTP 404)');
  });

  it('loads reschedule requests with userId, role, status and page filters', async () => {
    const emptyPage: RescheduleRequestPage = { items: [], total: 0, page: 2, pageSize: 20 };
    const listRequests = vi
      .spyOn(timetableApi, 'listRescheduleRequests')
      .mockResolvedValue({ data: emptyPage });

    expect(
      rescheduleRequestsQueryOptions({
        userId: null,
        isAdmin: true,
        status: 'PENDING',
        page: 1,
      }).enabled,
    ).toBe(false);

    const options = rescheduleRequestsQueryOptions({
      userId: 'admin-1',
      isAdmin: true,
      status: 'PENDING',
      page: 2,
    });

    expect(options.enabled).toBe(true);
    await expect(queryClient.fetchQuery(options)).resolves.toEqual(emptyPage);
    expect(listRequests).toHaveBeenCalledWith({ page: 2, pageSize: 20, status: 'PENDING' }, false);
  });
});
