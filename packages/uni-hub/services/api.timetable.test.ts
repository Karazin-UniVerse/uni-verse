import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { timetableApi } from './api.timetable';

const originalFetch = global.fetch;

function mockFetchResponse(data: unknown): void {
  global.fetch = vi.fn().mockResolvedValue({
    ok: true,
    json: async () => data,
  } as Response);
}

describe('TimetableApi', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    global.fetch = originalFetch;
    vi.resetModules();
    vi.doUnmock('./api.storage');
  });

  it.each([
    ['previewReschedule', () => timetableApi.previewReschedule({} as never)],
    ['createRescheduleRequest', () => timetableApi.createRescheduleRequest({} as never)],
    ['approveRescheduleRequest', () => timetableApi.approveRescheduleRequest('id')],
    ['rejectRescheduleRequest', () => timetableApi.rejectRescheduleRequest('id', 'why')],
    ['saveMySlotPreferences', () => timetableApi.saveMySlotPreferences('id', {} as never)],
    ['adjustDraftSlot', () => timetableApi.adjustDraftSlot('id', {} as never)],
    ['rescheduleEvent', () => timetableApi.rescheduleEvent('id', {} as never)],
    ['createCurriculumPlan', () => timetableApi.createCurriculumPlan({} as never)],
    ['createTeachingAssignment', () => timetableApi.createTeachingAssignment({} as never)],
    ['updateTeachingAssignment', () => timetableApi.updateTeachingAssignment('id', {})],
    ['deleteTeachingAssignment', () => timetableApi.deleteTeachingAssignment('id')],
    ['configureSemesterCalendar', () => timetableApi.configureSemesterCalendar({} as never)],
    ['generateTimetableDraft', () => timetableApi.generateTimetableDraft('id')],
    ['publishTimetableVersion', () => timetableApi.publishTimetableVersion('id')],
    ['updateMeetingUrl', () => timetableApi.updateMeetingUrl('id', null)],
    ['createSubscriptionToken', () => timetableApi.createSubscriptionToken()],
    ['rotateSubscriptionToken', () => timetableApi.rotateSubscriptionToken()],
  ])('%s is sent once and not retried after a server error', async (_name, send) => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 503,
      statusText: 'Service Unavailable',
      json: async () => ({ message: 'Unavailable' }),
    } as Response);

    await expect(send()).rejects.toThrow();
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  it('retries a read after a server error', async () => {
    global.fetch = vi
      .fn()
      .mockResolvedValueOnce({
        ok: false,
        status: 503,
        statusText: 'Service Unavailable',
        json: async () => ({ message: 'Unavailable' }),
      } as Response)
      .mockResolvedValueOnce({ ok: true, json: async () => [] } as Response);

    await expect(timetableApi.listTeachers()).resolves.toEqual({ data: [] });
    expect(global.fetch).toHaveBeenCalledTimes(2);
  });

  it('archives an assignment using an encoded id and DELETE', async () => {
    mockFetchResponse({ count: 1 });
    const response = await timetableApi.deleteTeachingAssignment('assignment/1');

    expect(response.data).toEqual({ count: 1 });
    expect(global.fetch).toHaveBeenCalledWith(
      expect.stringContaining('/timetable/assignments/assignment%2F1'),
      expect.objectContaining({ method: 'DELETE' }),
    );
  });

  it('adjusts a draft slot with an encoded version id and PATCH payload', async () => {
    const payload = {
      teachingAssignmentId: 'assignment-1',
      fromWeekday: 1,
      fromPair: 1,
      toWeekday: 2,
      toPair: 3,
    };
    const data = { events: [] };

    mockFetchResponse(data);

    expect((await timetableApi.adjustDraftSlot('version/1', payload)).data).toEqual(data);
    expect(global.fetch).toHaveBeenCalledWith(
      expect.stringContaining('/timetable/versions/version%2F1/slots'),
      expect.objectContaining({ method: 'PATCH', body: JSON.stringify(payload) }),
    );
  });

  it('reschedules an event with an encoded event id and PATCH payload', async () => {
    const payload = {
      scope: 'ONCE' as const,
      newDate: '2026-11-13',
      newPair: 3,
      reason: 'Makeup lesson',
    };

    mockFetchResponse({ id: 'event/1', ...payload });

    expect((await timetableApi.rescheduleEvent('event/1', payload)).data).toEqual({
      id: 'event/1',
      ...payload,
    });
    expect(global.fetch).toHaveBeenCalledWith(
      expect.stringContaining('/timetable/events/event%2F1/reschedule'),
      expect.objectContaining({ method: 'PATCH', body: JSON.stringify(payload) }),
    );
  });

  it('previewReschedule sends POST to /timetable/reschedule-preview', async () => {
    const payload = {
      eventId: 'evt-1',
      newDate: '2026-11-13',
      newPair: 2,
      scope: 'ONCE' as const,
      reason: 'Conference',
    };
    const mockData = {
      changes: [
        {
          eventId: 'evt-1',
          oldDate: '2026-11-12',
          oldPair: 1,
          newDate: '2026-11-13',
          newPair: 2,
        },
      ],
    };

    mockFetchResponse(mockData);

    const response = await timetableApi.previewReschedule(payload);

    expect(response.data).toEqual(mockData);
    expect(global.fetch).toHaveBeenCalledWith(
      expect.stringContaining('/timetable/reschedule-preview'),
      expect.objectContaining({ method: 'POST', body: JSON.stringify(payload) }),
    );
  });

  it('createRescheduleRequest sends POST to /timetable/my/reschedule-requests', async () => {
    const payload = {
      eventId: 'evt-1',
      newDate: '2026-11-13',
      newPair: 2,
      scope: 'SERIES' as const,
      reason: 'Room change',
    };
    const mockData = { id: 'req-1', status: 'PENDING', ...payload };

    mockFetchResponse(mockData);

    const response = await timetableApi.createRescheduleRequest(payload);

    expect(response.data).toEqual(mockData);
    expect(global.fetch).toHaveBeenCalledWith(
      expect.stringContaining('/timetable/my/reschedule-requests'),
      expect.objectContaining({ method: 'POST', body: JSON.stringify(payload) }),
    );

    global.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 503,
      statusText: 'Service Unavailable',
      json: async () => ({ message: 'Unavailable' }),
    } as Response);

    await expect(timetableApi.createRescheduleRequest(payload)).rejects.toThrow();
    expect(vi.mocked(global.fetch)).toHaveBeenCalledTimes(1);
  });

  it('lists own and dean reschedule requests with a query string', async () => {
    const page = { items: [], total: 0, page: 2, pageSize: 20 };

    mockFetchResponse(page);
    await timetableApi.listMyRescheduleRequests({ page: 2, status: 'PENDING' });
    expect(vi.mocked(global.fetch).mock.calls[0][0]).toContain(
      '/timetable/my/reschedule-requests?page=2&status=PENDING',
    );

    mockFetchResponse(page);
    await timetableApi.listRescheduleRequests({ page: 1, pageSize: 10 });
    expect(vi.mocked(global.fetch).mock.calls[0][0]).toContain(
      '/timetable/reschedule-requests?page=1&pageSize=10',
    );
  });

  it('approveRescheduleRequest and rejectRescheduleRequest encode ids and send POST', async () => {
    mockFetchResponse({ id: 'req/1', status: 'APPROVED' });
    await timetableApi.approveRescheduleRequest('req/1');
    expect(global.fetch).toHaveBeenCalledWith(
      expect.stringContaining('/timetable/reschedule-requests/req%2F1/approve'),
      expect.objectContaining({ method: 'POST' }),
    );

    mockFetchResponse({ id: 'req/2', status: 'REJECTED' });
    await timetableApi.rejectRescheduleRequest('req/2', 'Conflict');
    expect(global.fetch).toHaveBeenCalledWith(
      expect.stringContaining('/timetable/reschedule-requests/req%2F2/reject'),
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ explanation: 'Conflict' }),
      }),
    );
  });

  it('getMyScheduleEvents, listCurriculumPlans, listTeachers, listAcademicGroups, and listAcademicStreams fetch lists', async () => {
    mockFetchResponse([{ id: 'evt-1' }]);
    expect((await timetableApi.getMyScheduleEvents()).data).toEqual([{ id: 'evt-1' }]);
    expect(vi.mocked(global.fetch).mock.calls[0][0]).toContain('/timetable/my/events');

    mockFetchResponse([{ id: 'plan-1' }]);
    expect((await timetableApi.listCurriculumPlans()).data).toEqual([{ id: 'plan-1' }]);
    expect(vi.mocked(global.fetch).mock.calls[0][0]).toContain('/timetable/curriculum-plans');

    mockFetchResponse([{ id: 'teacher-1' }]);
    expect((await timetableApi.listTeachers()).data).toEqual([{ id: 'teacher-1' }]);
    expect(vi.mocked(global.fetch).mock.calls[0][0]).toContain('/timetable/teachers');

    mockFetchResponse([{ id: 'group-1' }]);
    expect((await timetableApi.listAcademicGroups()).data).toEqual([{ id: 'group-1' }]);
    expect(vi.mocked(global.fetch).mock.calls[0][0]).toContain('/timetable/groups');

    mockFetchResponse([{ id: 'stream-1' }]);
    expect((await timetableApi.listAcademicStreams()).data).toEqual([{ id: 'stream-1' }]);
    expect(vi.mocked(global.fetch).mock.calls[0][0]).toContain('/timetable/streams');
  });

  it('createCurriculumPlan sends POST to /timetable/curriculum-plans', async () => {
    const payload = {
      faculty: 'Faculty of CS and AI',
      title: 'CS 2026/2027',
      academicYear: '2026/2027',
      semester: 1,
      studySemester: 3,
    };
    const mockData = { id: 'plan-1', isDraft: true, ...payload };

    mockFetchResponse(mockData);

    const response = await timetableApi.createCurriculumPlan(payload);

    expect(response.data).toEqual(mockData);
    expect(vi.mocked(global.fetch)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(global.fetch).mock.calls[0][0]).toContain('/timetable/curriculum-plans');
    expect(vi.mocked(global.fetch).mock.calls[0][1]?.method).toBe('POST');
    expect(JSON.parse(vi.mocked(global.fetch).mock.calls[0][1]?.body as string)).toEqual(payload);
  });

  it('createTeachingAssignment sends POST to /timetable/assignments', async () => {
    const payload = {
      curriculumPlanId: 'plan-1',
      disciplineTitle: 'Algorithms',
      teachingType: 'LECTURE' as const,
      academicHours: 32,
      teacherId: 'teacher-1',
      isSaturdayOnly: false,
      hasLateSlotAuthorization: false,
    };
    const mockData = { id: 'assign-1', ...payload };

    mockFetchResponse(mockData);

    const response = await timetableApi.createTeachingAssignment(payload);

    expect(response.data).toEqual(mockData);
    expect(vi.mocked(global.fetch)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(global.fetch).mock.calls[0][0]).toContain('/timetable/assignments');
    expect(vi.mocked(global.fetch).mock.calls[0][1]?.method).toBe('POST');
    expect(JSON.parse(vi.mocked(global.fetch).mock.calls[0][1]?.body as string)).toEqual(payload);
  });

  it('updateTeachingAssignment sends PUT to /timetable/assignments/:id', async () => {
    const payload = {
      disciplineTitle: 'Updated Algorithms',
      academicHours: 48,
    };
    const mockData = {
      id: 'assign-1',
      curriculumPlanId: 'plan-1',
      teachingType: 'LECTURE',
      teacherId: 'teacher-1',
      ...payload,
    };

    mockFetchResponse(mockData);

    const response = await timetableApi.updateTeachingAssignment('assign-1', payload);

    expect(response.data).toEqual(mockData);
    expect(vi.mocked(global.fetch)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(global.fetch).mock.calls[0][0]).toContain('/timetable/assignments/assign-1');
    expect(vi.mocked(global.fetch).mock.calls[0][1]?.method).toBe('PUT');
    expect(JSON.parse(vi.mocked(global.fetch).mock.calls[0][1]?.body as string)).toEqual(payload);
  });

  it('listTeachingAssignments sends GET to /timetable/assignments with planId query', async () => {
    const mockData = [{ id: 'assign-1', disciplineTitle: 'Algorithms' }];

    mockFetchResponse(mockData);

    const response = await timetableApi.listTeachingAssignments('plan-1');

    expect(response.data).toEqual(mockData);
    expect(vi.mocked(global.fetch)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(global.fetch).mock.calls[0][0]).toContain(
      '/timetable/assignments?curriculumPlanId=plan-1',
    );
  });

  it('configureSemesterCalendar sends POST to /timetable/calendar', async () => {
    const payload = {
      academicYear: '2026/2027',
      semester: 1,
      startDate: '2026-09-01',
      teachingWeeks: 16,
    };
    const mockData = { id: 'cal-1', ...payload };

    mockFetchResponse(mockData);

    const response = await timetableApi.configureSemesterCalendar(payload);

    expect(response.data).toEqual(mockData);
    expect(vi.mocked(global.fetch)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(global.fetch).mock.calls[0][0]).toContain('/timetable/calendar');
    expect(vi.mocked(global.fetch).mock.calls[0][1]?.method).toBe('POST');
  });

  it('getSemesterCalendar sends GET to /timetable/calendar with query params', async () => {
    const mockData = {
      id: 'cal-1',
      academicYear: '2026/2027',
      semester: 1,
      startDate: '2026-09-01',
      teachingWeeks: 16,
    };

    mockFetchResponse(mockData);

    const response = await timetableApi.getSemesterCalendar('2026/2027', 1);
    const calledUrl = vi.mocked(global.fetch).mock.calls[0][0] as string;

    expect(response.data).toEqual(mockData);
    expect(vi.mocked(global.fetch)).toHaveBeenCalledTimes(1);
    expect(calledUrl).toContain('/timetable/calendar');
    expect(calledUrl).toContain('academicYear=2026%2F2027');
    expect(calledUrl).toContain('semester=1');
  });

  it('generateTimetableDraft sends POST without automatic retries', async () => {
    const options = { maxCandidates: 3, timeoutMs: 3000 };
    const mockData = {
      versionId: 'ver-1',
      candidates: [],
      diagnostics: { statesExplored: 42, timeMs: 120 },
    };

    mockFetchResponse(mockData);

    const response = await timetableApi.generateTimetableDraft('plan-1', options);

    expect(response.data).toEqual(mockData);
    expect(vi.mocked(global.fetch)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(global.fetch).mock.calls[0][0]).toContain('/timetable/plans/plan-1/generate');
    expect(vi.mocked(global.fetch).mock.calls[0][1]?.method).toBe('POST');

    global.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 400,
      statusText: 'Bad Request',
      json: async () => ({ message: 'NO_FEASIBLE_SOLUTION' }),
    } as Response);

    await expect(timetableApi.generateTimetableDraft('plan-1', options)).rejects.toThrow(
      'NO_FEASIBLE_SOLUTION',
    );
    expect(vi.mocked(global.fetch)).toHaveBeenCalledTimes(1);
  });

  it('publishTimetableVersion sends POST to /timetable/versions/:id/publish', async () => {
    const mockData = {
      id: 'ver-1',
      curriculumPlanId: 'plan-1',
      status: 'PUBLISHED',
      versionNumber: 1,
      events: [],
    };

    mockFetchResponse(mockData);

    const response = await timetableApi.publishTimetableVersion('ver-1');

    expect(response.data).toEqual(mockData);
    expect(vi.mocked(global.fetch)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(global.fetch).mock.calls[0][0]).toContain('/timetable/versions/ver-1/publish');
    expect(vi.mocked(global.fetch).mock.calls[0][1]?.method).toBe('POST');
  });

  it('updateMeetingUrl sends PUT to /timetable/assignments/:id/meeting-url', async () => {
    const mockData = { id: 'assign-1', meetingUrl: 'https://meet.google.com/xyz' };

    mockFetchResponse(mockData);

    const response = await timetableApi.updateMeetingUrl('assign-1', 'https://meet.google.com/xyz');

    expect(response.data).toEqual(mockData);
    expect(vi.mocked(global.fetch)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(global.fetch).mock.calls[0][0]).toContain(
      '/timetable/assignments/assign-1/meeting-url',
    );
    expect(vi.mocked(global.fetch).mock.calls[0][1]?.method).toBe('PUT');
  });

  it('createSubscriptionToken sends POST to /timetable/calendar/tokens', async () => {
    const mockData = { id: 'token-1', userId: 'user-1', token: 'uuid-tok-123' };

    mockFetchResponse(mockData);

    const response = await timetableApi.createSubscriptionToken();

    expect(response.data).toEqual(mockData);
    expect(vi.mocked(global.fetch)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(global.fetch).mock.calls[0][0]).toContain('/timetable/calendar/tokens');
    expect(vi.mocked(global.fetch).mock.calls[0][1]?.method).toBe('POST');
  });

  it('rotateSubscriptionToken sends POST to /timetable/calendar/tokens/rotate', async () => {
    const mockData = { id: 'token-2', userId: 'user-1', token: 'rotated-tok-456' };

    mockFetchResponse(mockData);

    const response = await timetableApi.rotateSubscriptionToken();

    expect(response.data).toEqual(mockData);
    expect(vi.mocked(global.fetch)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(global.fetch).mock.calls[0][0]).toContain('/timetable/calendar/tokens/rotate');
    expect(vi.mocked(global.fetch).mock.calls[0][1]?.method).toBe('POST');
  });

  it('getIcsFeedUrl resolves relative browser API_BASE_URL (/api) against window.location.origin', () => {
    const defaultUrl = timetableApi.getIcsFeedUrl('test/token');

    expect(defaultUrl).toBe(`${window.location.origin}/api/timetable/calendar/feed/test%2Ftoken`);
  });

  it('getIcsFeedUrl keeps relative API path on SSR without hardcoding localhost when no origin is available', async () => {
    vi.resetModules();
    vi.doMock('./api.storage', () => ({
      API_BASE_URL: '/api',
      safeStorage: {
        getItem: () => null,
        setItem: () => false,
        removeItem: () => false,
      },
    }));

    const originalWindow = globalThis.window;

    vi.stubGlobal('window', undefined);

    try {
      const { timetableApi: ssrTimetableApi } = await import('./api.timetable');

      expect(ssrTimetableApi.getIcsFeedUrl('tok-ssr')).toBe('/api/timetable/calendar/feed/tok-ssr');
    } finally {
      vi.stubGlobal('window', originalWindow);
    }
  });

  it('getIcsFeedUrl preserves absolute API_BASE_URL without prepending window origin', async () => {
    vi.resetModules();
    vi.doMock('./api.storage', () => ({
      API_BASE_URL: 'https://api.karazin.ua/',
      safeStorage: {
        getItem: () => null,
        setItem: () => false,
        removeItem: () => false,
      },
    }));

    const { timetableApi: absoluteTimetableApi } = await import('./api.timetable');

    expect(absoluteTimetableApi.getIcsFeedUrl('tok-1')).toBe(
      'https://api.karazin.ua/timetable/calendar/feed/tok-1',
    );
  });

  it('listPreferenceSemesters sends GET to /timetable/my/slot-preferences/semesters', async () => {
    const mockData = [{ id: 'semester-1', academicYear: '2026/2027', semester: 1 }];

    mockFetchResponse(mockData);

    const response = await timetableApi.listPreferenceSemesters();

    expect(response.data).toEqual(mockData);
    expect(vi.mocked(global.fetch)).toHaveBeenCalledWith(
      expect.stringContaining('/timetable/my/slot-preferences/semesters'),
      expect.anything(),
    );
  });

  it('listSemesterSlotPreferences sends GET with encoded semesterCalendarId', async () => {
    const mockData = [
      {
        teacherId: 't-1',
        semesterCalendarId: 'sem/1',
        weekday: 1,
        pair: 2,
        preference: 'PREFERRED',
      },
    ];

    mockFetchResponse(mockData);

    const response = await timetableApi.listSemesterSlotPreferences('sem/1');

    expect(response.data).toEqual(mockData);
    expect(vi.mocked(global.fetch)).toHaveBeenCalledWith(
      expect.stringContaining('/timetable/semester-calendar/sem%2F1/slot-preferences'),
      expect.anything(),
    );
  });

  it('getMySlotPreferences sends GET with encoded semesterCalendarId', async () => {
    const mockData = [{ weekday: 1, pair: 1, preference: 'PREFERRED' }];

    mockFetchResponse(mockData);

    const response = await timetableApi.getMySlotPreferences('sem/1');

    expect(response.data).toEqual(mockData);
    expect(vi.mocked(global.fetch)).toHaveBeenCalledWith(
      expect.stringContaining('/timetable/my/slot-preferences/sem%2F1'),
      expect.anything(),
    );
  });

  it('saveMySlotPreferences sends PUT with encoded id and payload', async () => {
    const payload = {
      slots: [{ weekday: 2, pair: 3, preference: 'UNDESIRABLE' as const }],
    };
    const mockData = payload.slots;

    mockFetchResponse(mockData);

    const response = await timetableApi.saveMySlotPreferences('sem-1', payload);

    expect(response.data).toEqual(mockData);
    expect(vi.mocked(global.fetch)).toHaveBeenCalledWith(
      expect.stringContaining('/timetable/my/slot-preferences/sem-1'),
      expect.objectContaining({ method: 'PUT', body: JSON.stringify(payload) }),
    );
  });

  it('getSemesterCalendar does not retry on 404', async () => {
    global.fetch = vi.fn().mockResolvedValueOnce({
      ok: false,
      status: 404,
      statusText: 'Not Found',
      json: async () => ({ message: 'Calendar not found' }),
    } as Response);

    await expect(timetableApi.getSemesterCalendar('2026/2027', 1)).rejects.toThrow(
      'Calendar not found (HTTP 404)',
    );
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });
});
