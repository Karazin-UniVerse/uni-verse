import type { StudentProfile } from '@core/types/student';
import type {
  MoodleCourse,
  Grade,
  Assignment,
  MoodleEvent,
  NotificationsResponse,
  CourseStatistics,
  CourseSection,
  SubmissionStatus,
  UploadedFile,
} from '@core/types/moodle';
import { ApiClient, buildQueryString, type RequestOptions } from './api.request';

// Longer than the backend's own wait for Moodle (MOODLE_TIMEOUT, 15 s), so its answer arrives first.
const SUBMIT_REQUEST_TIMEOUT_MS = 20_000;
// Gives a slow connection time to send the largest file the backend accepts (10 MB request body).
// The Next.js proxy still drops a request after 30 s without traffic.
const UPLOAD_REQUEST_TIMEOUT_MS = 60_000;

export interface GetAssignmentsParams {
  dateFrom?: number;
  dateTo?: number;
  semester?: string;
  sortByDate?: 'asc' | 'desc';
  status?: 'completed' | 'not_completed';
  year?: string;
  includeStatus?: boolean;
}

export class MoodleApi extends ApiClient {
  getCourses(): Promise<{ data: MoodleCourse[] }> {
    return this.request<MoodleCourse[]>('/moodle/courses');
  }

  getGrades(): Promise<{ data: { grades: Grade[] } }> {
    return this.request<{ grades: Grade[] }>('/moodle/grades');
  }

  getAssignments(params?: GetAssignmentsParams): Promise<{ data: Assignment[] }> {
    return this.request<Assignment[]>(
      `/moodle/assignments${buildQueryString(params as Record<string, unknown>)}`,
    );
  }

  getEvents(): Promise<{ data: MoodleEvent[] }> {
    return this.request<MoodleEvent[]>('/moodle/events');
  }

  getNotifications(): Promise<{ data: NotificationsResponse }> {
    return this.request<NotificationsResponse>('/moodle/notifications');
  }

  getStatistics(): Promise<{ data: CourseStatistics }> {
    return this.request<CourseStatistics>('/moodle/statistics');
  }

  getProfile(options?: RequestOptions): Promise<{ data: StudentProfile }> {
    return this.request<StudentProfile>('/moodle/profile', options);
  }

  getCourseContents(courseId: number): Promise<{ data: CourseSection[] }> {
    return this.request<CourseSection[]>(`/moodle/courses/${courseId}/contents`);
  }

  getAssignmentStatus(assignId: number): Promise<{ data: SubmissionStatus }> {
    return this.request<SubmissionStatus>(`/moodle/assignments/${assignId}/status`);
  }

  submitAssignment(
    assignId: number,
    text?: string,
    fileItemId?: number,
  ): Promise<{ data: unknown }> {
    return this.request<unknown>(`/moodle/assignments/${assignId}/submission`, {
      method: 'POST',
      body: JSON.stringify({ text, fileItemId }),
      timeoutMs: SUBMIT_REQUEST_TIMEOUT_MS,
    });
  }

  uploadFile(filename: string, filebase64: string): Promise<{ data: UploadedFile[] }> {
    return this.request<UploadedFile[]>('/moodle/files/upload', {
      method: 'POST',
      body: JSON.stringify({ filename, filebase64 }),
      timeoutMs: UPLOAD_REQUEST_TIMEOUT_MS,
    });
  }

  downloadFile(fileUrl: string): Promise<Blob> {
    return this.requestBlob(`/moodle/files/download${buildQueryString({ url: fileUrl })}`);
  }
}

export const moodleApi = new MoodleApi();
