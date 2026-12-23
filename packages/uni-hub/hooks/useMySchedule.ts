import { useQuery, type QueryObserverResult } from '@tanstack/react-query';
import { ISO_DATE_LENGTH } from '@core/constants/date';
import { TIMETABLE_TEACHING_TYPE, type TimetableTeachingType } from '@core/constants/timetable';
import type { ScheduleEventType } from '@core/types';
import type { IcsCalendarEvent } from '@core/types/timetable';
import { getPairInstants } from '@core/utils/timetable/calendar';
import type { ScheduleEvent } from '@uni-hub/components/schedule/ScheduleView.types';
import { useCurrentUser } from '@uni-hub/hooks/useCurrentUser';
import { hasLoadFailed } from '@uni-hub/queries/load-state';
import { myScheduleEventsQueryOptions } from '@uni-hub/queries/timetable/queries';
import { isKnownTeachingType, normalizeTeachingType } from '@uni-hub/utils/timetable';

export interface UseMyScheduleResult {
  events: ScheduleEvent[];
  isLoading: boolean;
  isError: boolean;
  isLoadFailed: boolean;
  refetch: () => Promise<QueryObserverResult<ScheduleEvent[], Error>>;
}

const SCHEDULE_EVENT_TYPE_BY_NORMALIZED: Readonly<
  Record<TimetableTeachingType, ScheduleEventType>
> = {
  [TIMETABLE_TEACHING_TYPE.LECTURE]: 'lecture',
  [TIMETABLE_TEACHING_TYPE.LABORATORY]: 'lab',
  [TIMETABLE_TEACHING_TYPE.PRACTICAL]: 'practice',
  [TIMETABLE_TEACHING_TYPE.SEMINAR]: 'seminar',
  [TIMETABLE_TEACHING_TYPE.EXAM]: 'exam',
};

function toScheduleEventType(rawType?: string): ScheduleEventType {
  return rawType && isKnownTeachingType(rawType)
    ? SCHEDULE_EVENT_TYPE_BY_NORMALIZED[normalizeTeachingType(rawType)]
    : 'consultation';
}

function mapScheduleEvents(rawEvents: IcsCalendarEvent[]): ScheduleEvent[] {
  const mapped: ScheduleEvent[] = [];

  for (const event of rawEvents) {
    // Cancelled classes stay in the feed for calendar apps, but the schedule page hides them.
    if (event.isCancelled || typeof event.date !== 'string' || typeof event.pair !== 'number') {
      continue;
    }

    const span = event.pairSpan ?? 1;

    if (!Number.isInteger(span) || span < 1) {
      continue;
    }

    const date = event.date.slice(0, ISO_DATE_LENGTH);
    const instants = getPairInstants(date, event.pair);
    const endInstants = getPairInstants(date, event.pair + span - 1);

    if (!instants.ok || !endInstants.ok || endInstants.end <= instants.start) {
      continue;
    }

    mapped.push({
      id: event.id,
      title: event.disciplineTitle,
      type: toScheduleEventType(event.teachingType),
      start: instants.start,
      end: endInstants.end,
      location: event.location ?? '',
      meetingUrl: event.meetingUrl || undefined,
      teachingAssignmentId: event.teachingAssignmentId,
      teacherName: event.teacherName,
      groupCodes: event.groupCodes,
      pairSpan: span,
      canEditMeetingUrl: event.canEditMeetingUrl,
      canReschedule: event.canReschedule,
    });
  }

  return mapped;
}

export function useMySchedule(): UseMyScheduleResult {
  const { userId } = useCurrentUser();
  const query = useQuery({ ...myScheduleEventsQueryOptions(userId), select: mapScheduleEvents });

  return {
    events: query.data ?? [],
    isLoading: query.isLoading,
    isError: query.isError,
    isLoadFailed: hasLoadFailed(query),
    refetch: query.refetch,
  };
}
