import { useQuery, type QueryObserverResult } from '@tanstack/react-query';
import { ISO_DATE_LENGTH } from '@core/constants/date';
import { TIMETABLE_TEACHING_TYPE, type TimetableTeachingType } from '@core/constants/timetable';
import type { IcsCalendarEvent } from '@core/types/timetable';
import { getPairInstants } from '@core/utils/timetable/calendar';
import type { ScheduleEvent } from '@uni-hub/components/schedule/ScheduleView.types';
import { useCurrentUser } from '@uni-hub/hooks/useCurrentUser';
import { myScheduleEventsQueryOptions } from '@uni-hub/queries/timetable/queries';
import { normalizeTeachingType } from '@uni-hub/utils/timetable';

export interface UseMyScheduleOptions {
  enabled?: boolean;
}

export interface UseMyScheduleResult {
  events: ScheduleEvent[];
  isLoading: boolean;
  isError: boolean;
  refetch: () => Promise<QueryObserverResult<ScheduleEvent[], Error>>;
}

const SCHEDULE_EVENT_TYPE_BY_NORMALIZED: Readonly<
  Record<TimetableTeachingType, ScheduleEvent['type']>
> = {
  [TIMETABLE_TEACHING_TYPE.LECTURE]: 'lecture',
  [TIMETABLE_TEACHING_TYPE.LABORATORY]: 'lab',
  [TIMETABLE_TEACHING_TYPE.PRACTICAL]: 'practice',
  [TIMETABLE_TEACHING_TYPE.SEMINAR]: 'seminar',
  [TIMETABLE_TEACHING_TYPE.EXAM]: 'exam',
};

const KNOWN_RAW_TEACHING_TYPES = new Set([
  'LECTURE',
  'PRACTICAL',
  'PRACTICE',
  'LABORATORY',
  'LAB',
  'SEMINAR',
  'EXAM',
]);

function toScheduleEventType(rawType?: string): ScheduleEvent['type'] {
  if (!rawType) {
    return 'other';
  }

  const normalizedKey = rawType.trim().toUpperCase();

  if (!KNOWN_RAW_TEACHING_TYPES.has(normalizedKey)) {
    return 'other';
  }

  return SCHEDULE_EVENT_TYPE_BY_NORMALIZED[normalizeTeachingType(rawType)];
}

function mapScheduleEvents(rawEvents: IcsCalendarEvent[]): ScheduleEvent[] {
  const mapped: ScheduleEvent[] = [];

  for (const event of rawEvents) {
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
    });
  }

  return mapped;
}

export function useMySchedule({ enabled = true }: UseMyScheduleOptions = {}): UseMyScheduleResult {
  const { userId } = useCurrentUser();
  const baseQuery = myScheduleEventsQueryOptions(userId);
  const query = useQuery({
    ...baseQuery,
    enabled: Boolean(userId) && enabled,
    select: mapScheduleEvents,
  });

  return {
    events: query.data ?? [],
    isLoading: query.isLoading,
    isError: query.isError,
    refetch: query.refetch,
  };
}
