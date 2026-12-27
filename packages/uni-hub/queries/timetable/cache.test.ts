import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient } from '@tanstack/react-query';
import {
  invalidateCurriculumPlans,
  invalidateMySchedule,
  invalidateRescheduleRequests,
  invalidateSemesterCalendar,
  invalidateSemesterSlotPreferences,
  invalidateTeachingAssignments,
  invalidateTimetableAll,
} from './cache';
import { timetableKeys } from './queryKeys';

describe('timetable cache', () => {
  let queryClient: QueryClient;

  beforeEach(() => {
    queryClient = new QueryClient();
  });

  afterEach(() => {
    queryClient.clear();
    vi.restoreAllMocks();
  });

  it('invalidateTimetableAll invalidates every timetable query and leaves unrelated keys intact', async () => {
    queryClient.setQueryData(timetableKeys.curriculumPlans(), []);
    queryClient.setQueryData(timetableKeys.myEvents('user-1'), []);
    queryClient.setQueryData(timetableKeys.teachingAssignments('plan-1'), []);
    queryClient.setQueryData(['opportunities', 'catalog'], []);

    await invalidateTimetableAll(queryClient);

    expect(queryClient.getQueryState(timetableKeys.curriculumPlans())?.isInvalidated).toBe(true);
    expect(queryClient.getQueryState(timetableKeys.myEvents('user-1'))?.isInvalidated).toBe(true);
    expect(
      queryClient.getQueryState(timetableKeys.teachingAssignments('plan-1'))?.isInvalidated,
    ).toBe(true);
    expect(queryClient.getQueryState(['opportunities', 'catalog'])?.isInvalidated).toBe(false);
  });

  it('invalidateMySchedule invalidates all user schedule queries without touching plans', async () => {
    queryClient.setQueryData(timetableKeys.myEvents('user-1'), []);
    queryClient.setQueryData(timetableKeys.myEvents('user-2'), []);
    queryClient.setQueryData(timetableKeys.curriculumPlans(), []);

    await invalidateMySchedule(queryClient);

    expect(queryClient.getQueryState(timetableKeys.myEvents('user-1'))?.isInvalidated).toBe(true);
    expect(queryClient.getQueryState(timetableKeys.myEvents('user-2'))?.isInvalidated).toBe(true);
    expect(queryClient.getQueryState(timetableKeys.curriculumPlans())?.isInvalidated).toBe(false);
  });

  it('invalidateCurriculumPlans invalidates only curriculumPlans', async () => {
    queryClient.setQueryData(timetableKeys.curriculumPlans(), []);
    queryClient.setQueryData(timetableKeys.teachers(), []);

    await invalidateCurriculumPlans(queryClient);

    expect(queryClient.getQueryState(timetableKeys.curriculumPlans())?.isInvalidated).toBe(true);
    expect(queryClient.getQueryState(timetableKeys.teachers())?.isInvalidated).toBe(false);
  });

  it('invalidateTeachingAssignments invalidates only the target plan assignments', async () => {
    queryClient.setQueryData(timetableKeys.teachingAssignments('plan-1'), []);
    queryClient.setQueryData(timetableKeys.teachingAssignments('plan-2'), []);

    await invalidateTeachingAssignments(queryClient, 'plan-1');

    expect(
      queryClient.getQueryState(timetableKeys.teachingAssignments('plan-1'))?.isInvalidated,
    ).toBe(true);
    expect(
      queryClient.getQueryState(timetableKeys.teachingAssignments('plan-2'))?.isInvalidated,
    ).toBe(false);
  });

  it('invalidateSemesterCalendar invalidates matching semester calendar and preferenceSemesters', async () => {
    queryClient.setQueryData(timetableKeys.semesterCalendar('2026/2027', 1), {});
    queryClient.setQueryData(timetableKeys.semesterCalendar('2026/2027', 2), {});
    queryClient.setQueryData(timetableKeys.preferenceSemesters(), []);

    await invalidateSemesterCalendar(queryClient, '2026/2027', 1);

    expect(
      queryClient.getQueryState(timetableKeys.semesterCalendar('2026/2027', 1))?.isInvalidated,
    ).toBe(true);
    expect(
      queryClient.getQueryState(timetableKeys.semesterCalendar('2026/2027', 2))?.isInvalidated,
    ).toBe(false);
    expect(queryClient.getQueryState(timetableKeys.preferenceSemesters())?.isInvalidated).toBe(
      true,
    );
  });

  it('invalidateSemesterSlotPreferences invalidates only that semester for the dean view', async () => {
    queryClient.setQueryData(timetableKeys.mySlotPreferences('sem-1'), []);
    queryClient.setQueryData(timetableKeys.semesterSlotPreferences('sem-1'), []);
    queryClient.setQueryData(timetableKeys.semesterSlotPreferences('sem-2'), []);

    await invalidateSemesterSlotPreferences(queryClient, 'sem-1');

    expect(
      queryClient.getQueryState(timetableKeys.semesterSlotPreferences('sem-1'))?.isInvalidated,
    ).toBe(true);
    expect(queryClient.getQueryState(timetableKeys.mySlotPreferences('sem-1'))?.isInvalidated).toBe(
      false,
    );
    expect(
      queryClient.getQueryState(timetableKeys.semesterSlotPreferences('sem-2'))?.isInvalidated,
    ).toBe(false);
  });

  it('invalidateRescheduleRequests invalidates all reschedule request pages', async () => {
    const page1Key = timetableKeys.rescheduleRequests({
      userId: 'user-1',
      isAdmin: false,
      status: 'PENDING',
      page: 1,
    });
    const page2Key = timetableKeys.rescheduleRequests({
      userId: 'user-1',
      isAdmin: true,
      status: 'APPROVED',
      page: 2,
    });

    queryClient.setQueryData(page1Key, { items: [], total: 0, page: 1, pageSize: 20 });
    queryClient.setQueryData(page2Key, { items: [], total: 0, page: 2, pageSize: 20 });
    queryClient.setQueryData(timetableKeys.teachers(), []);

    await invalidateRescheduleRequests(queryClient);

    expect(queryClient.getQueryState(page1Key)?.isInvalidated).toBe(true);
    expect(queryClient.getQueryState(page2Key)?.isInvalidated).toBe(true);
    expect(queryClient.getQueryState(timetableKeys.teachers())?.isInvalidated).toBe(false);
  });
});
