import { DEFAULT_TIMEOUT_MS } from '@core/constants/timetable';
import type { AcademicGroupResponse, AcademicStreamResponse } from '@core/types/academic-groups';
import type {
  AdjustDraftSlotRequest,
  AdjustDraftSlotResponse,
  ArchiveTeachingAssignmentResponse,
  CalendarSubscriptionTokenResponse,
  CreateCurriculumPlanRequest,
  CreateSemesterCalendarRequest,
  CreateTeachingAssignmentRequest,
  CurriculumPlanResponse,
  GenerateTimetableDraftResult,
  GenerateTimetableRequest,
  GetSemesterCalendarQueryRequest,
  IcsCalendarEvent,
  ListRescheduleRequestsQuery,
  ListTeachingAssignmentsQueryRequest,
  RejectRescheduleRequest,
  RescheduleEventRequest,
  ReschedulePreviewResponse,
  RescheduleProposalInput,
  RescheduleRequestPage,
  RescheduleRequestResponse,
  SafeTeacherResponse,
  SaveTeacherSlotPreferencesRequest,
  SemesterCalendarResponse,
  TeacherSlotPreference,
  TeachingAssignmentResponse,
  TimetableVersionResponse,
  UpdateMeetingUrlRequest,
  UpdateTeachingAssignmentRequest,
} from '@core/types/timetable';
import { trimTrailingSlashes } from '@uni-hub/utils/url';
import { ApiClient, buildQueryString, type RequestOptions } from './api.request';
import { API_BASE_URL } from './api.storage';

const GENERATE_REQUEST_TIMEOUT_BUFFER_MS = 10_000;

export class TimetableApi extends ApiClient {
  // Timetable writes are not idempotent: a retry after a lost response would apply them twice.
  protected override request<T>(
    endpoint: string,
    requestOptions: RequestOptions = {},
  ): Promise<{ data: T }> {
    const isRead = (requestOptions.method ?? 'GET') === 'GET';

    return super.request<T>(endpoint, isRead ? requestOptions : { retries: 0, ...requestOptions });
  }

  async previewReschedule(
    payload: RescheduleProposalInput,
  ): Promise<{ data: ReschedulePreviewResponse }> {
    return this.request<ReschedulePreviewResponse>('/timetable/reschedule-preview', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async createRescheduleRequest(
    payload: RescheduleProposalInput,
  ): Promise<{ data: RescheduleRequestResponse }> {
    return this.request<RescheduleRequestResponse>('/timetable/my/reschedule-requests', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async listMyRescheduleRequests(
    query: ListRescheduleRequestsQuery,
  ): Promise<{ data: RescheduleRequestPage }> {
    return this.request<RescheduleRequestPage>(
      `/timetable/my/reschedule-requests${buildQueryString(query)}`,
    );
  }

  async listRescheduleRequests(
    query: ListRescheduleRequestsQuery,
  ): Promise<{ data: RescheduleRequestPage }> {
    return this.request<RescheduleRequestPage>(
      `/timetable/reschedule-requests${buildQueryString(query)}`,
    );
  }

  async approveRescheduleRequest(id: string): Promise<{ data: RescheduleRequestResponse }> {
    return this.request<RescheduleRequestResponse>(
      `/timetable/reschedule-requests/${encodeURIComponent(id)}/approve`,
      {
        method: 'POST',
      },
    );
  }

  async rejectRescheduleRequest(
    id: string,
    explanation: string,
  ): Promise<{ data: RescheduleRequestResponse }> {
    return this.request<RescheduleRequestResponse>(
      `/timetable/reschedule-requests/${encodeURIComponent(id)}/reject`,
      {
        method: 'POST',
        body: JSON.stringify({ explanation } satisfies RejectRescheduleRequest),
      },
    );
  }

  async listPreferenceSemesters(): Promise<{ data: SemesterCalendarResponse[] }> {
    return this.request<SemesterCalendarResponse[]>('/timetable/my/slot-preferences/semesters');
  }

  async listSemesterSlotPreferences(
    semesterCalendarId: string,
  ): Promise<{ data: TeacherSlotPreference[] }> {
    return this.request<TeacherSlotPreference[]>(
      `/timetable/semester-calendar/${encodeURIComponent(semesterCalendarId)}/slot-preferences`,
    );
  }

  async getMySlotPreferences(
    semesterCalendarId: string,
  ): Promise<{ data: TeacherSlotPreference[] }> {
    return this.request<TeacherSlotPreference[]>(
      `/timetable/my/slot-preferences/${encodeURIComponent(semesterCalendarId)}`,
    );
  }

  async saveMySlotPreferences(
    semesterCalendarId: string,
    payload: SaveTeacherSlotPreferencesRequest,
  ): Promise<{ data: TeacherSlotPreference[] }> {
    return this.request<TeacherSlotPreference[]>(
      `/timetable/my/slot-preferences/${encodeURIComponent(semesterCalendarId)}`,
      { method: 'PUT', body: JSON.stringify(payload) },
    );
  }

  async adjustDraftSlot(
    versionId: string,
    payload: AdjustDraftSlotRequest,
  ): Promise<{ data: AdjustDraftSlotResponse }> {
    return this.request<AdjustDraftSlotResponse>(
      `/timetable/versions/${encodeURIComponent(versionId)}/slots`,
      { method: 'PATCH', body: JSON.stringify(payload) },
    );
  }

  async rescheduleEvent(
    eventId: string,
    payload: RescheduleEventRequest,
  ): Promise<{ data: ReschedulePreviewResponse }> {
    return this.request<ReschedulePreviewResponse>(
      `/timetable/events/${encodeURIComponent(eventId)}/reschedule`,
      { method: 'PATCH', body: JSON.stringify(payload) },
    );
  }

  async getMyScheduleEvents(): Promise<{ data: IcsCalendarEvent[] }> {
    return this.request<IcsCalendarEvent[]>('/timetable/my/events');
  }

  async listCurriculumPlans(): Promise<{ data: CurriculumPlanResponse[] }> {
    return this.request<CurriculumPlanResponse[]>('/timetable/curriculum-plans');
  }

  async createCurriculumPlan(
    payload: CreateCurriculumPlanRequest,
  ): Promise<{ data: CurriculumPlanResponse }> {
    return this.request<CurriculumPlanResponse>('/timetable/curriculum-plans', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async listTeachers(): Promise<{ data: SafeTeacherResponse[] }> {
    return this.request<SafeTeacherResponse[]>('/timetable/teachers');
  }

  async listAcademicGroups(): Promise<{ data: AcademicGroupResponse[] }> {
    return this.request<AcademicGroupResponse[]>('/timetable/groups');
  }

  async listAcademicStreams(): Promise<{ data: AcademicStreamResponse[] }> {
    return this.request<AcademicStreamResponse[]>('/timetable/streams');
  }

  async createTeachingAssignment(
    payload: CreateTeachingAssignmentRequest,
  ): Promise<{ data: TeachingAssignmentResponse }> {
    return this.request<TeachingAssignmentResponse>('/timetable/assignments', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async updateTeachingAssignment(
    id: string,
    payload: UpdateTeachingAssignmentRequest,
  ): Promise<{ data: TeachingAssignmentResponse }> {
    return this.request<TeachingAssignmentResponse>(
      `/timetable/assignments/${encodeURIComponent(id)}`,
      {
        method: 'PUT',
        body: JSON.stringify(payload),
      },
    );
  }

  async deleteTeachingAssignment(id: string): Promise<{ data: ArchiveTeachingAssignmentResponse }> {
    return this.request<ArchiveTeachingAssignmentResponse>(
      `/timetable/assignments/${encodeURIComponent(id)}`,
      {
        method: 'DELETE',
      },
    );
  }

  async listTeachingAssignments(planId: string): Promise<{ data: TeachingAssignmentResponse[] }> {
    const query = buildQueryString({
      curriculumPlanId: planId,
    } satisfies ListTeachingAssignmentsQueryRequest);

    return this.request<TeachingAssignmentResponse[]>(`/timetable/assignments${query}`);
  }

  async configureSemesterCalendar(
    payload: CreateSemesterCalendarRequest,
  ): Promise<{ data: SemesterCalendarResponse }> {
    return this.request<SemesterCalendarResponse>('/timetable/calendar', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async getSemesterCalendar(
    academicYear: string,
    semester: number,
  ): Promise<{ data: SemesterCalendarResponse }> {
    const query = buildQueryString({
      academicYear,
      semester,
    } satisfies GetSemesterCalendarQueryRequest);

    return this.request<SemesterCalendarResponse>(`/timetable/calendar${query}`, { retries: 0 });
  }

  async generateTimetableDraft(
    planId: string,
    options?: GenerateTimetableRequest,
  ): Promise<{ data: GenerateTimetableDraftResult }> {
    const timeoutMs =
      (options?.timeoutMs ?? DEFAULT_TIMEOUT_MS) + GENERATE_REQUEST_TIMEOUT_BUFFER_MS;

    return this.request<GenerateTimetableDraftResult>(
      `/timetable/plans/${encodeURIComponent(planId)}/generate`,
      {
        method: 'POST',
        body: JSON.stringify(options ?? {}),
        timeoutMs,
      },
    );
  }

  async publishTimetableVersion(versionId: string): Promise<{ data: TimetableVersionResponse }> {
    return this.request<TimetableVersionResponse>(
      `/timetable/versions/${encodeURIComponent(versionId)}/publish`,
      {
        method: 'POST',
      },
    );
  }

  async updateMeetingUrl(
    assignmentId: string,
    meetingUrl: string | null,
  ): Promise<{ data: TeachingAssignmentResponse }> {
    return this.request<TeachingAssignmentResponse>(
      `/timetable/assignments/${encodeURIComponent(assignmentId)}/meeting-url`,
      {
        method: 'PUT',
        body: JSON.stringify({ meetingUrl } satisfies UpdateMeetingUrlRequest),
      },
    );
  }

  async createSubscriptionToken(): Promise<{ data: CalendarSubscriptionTokenResponse }> {
    return this.request<CalendarSubscriptionTokenResponse>('/timetable/calendar/tokens', {
      method: 'POST',
    });
  }

  async rotateSubscriptionToken(): Promise<{ data: CalendarSubscriptionTokenResponse }> {
    return this.request<CalendarSubscriptionTokenResponse>('/timetable/calendar/tokens/rotate', {
      method: 'POST',
    });
  }

  getIcsFeedUrl(token: string): string {
    const encodedToken = encodeURIComponent(token);
    const normalizedBase = trimTrailingSlashes(API_BASE_URL);
    const feedPath = `${normalizedBase}/timetable/calendar/feed/${encodedToken}`;

    if (API_BASE_URL.startsWith('/') && typeof window !== 'undefined') {
      return new URL(feedPath, window.location.origin).toString();
    }

    return feedPath;
  }
}

export const timetableApi = new TimetableApi();
