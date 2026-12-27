import { SUNDAY } from '../../constants/date.ts';
import {
  LAST_PAIR,
  RESCHEDULE_ERROR,
  RESCHEDULE_SCOPE,
  TIMETABLE_TEACHING_TYPE,
  TIMETABLE_WEEKDAY,
} from '../../constants/timetable.ts';
import type { RescheduleError } from '../../constants/timetable.ts';
import type {
  BuildRescheduleChangesParams,
  BuildRescheduleChangesResult,
  RescheduleOccurrenceChange,
  ScheduledEvent,
} from '../../types/timetable.ts';
import type { ValidateOccurrenceMoveParams } from '../../types/timetable-solver.ts';
import {
  formatIsoDate,
  getEventSpan,
  getPairInstants,
  getSemesterEndMs,
  parseIsoDate,
  parseSemesterCalendar,
} from './calendar.ts';

function sameSeries(selected: ScheduledEvent, event: ScheduledEvent): boolean {
  const selectedMs = parseIsoDate(selected.date);
  const eventMs = parseIsoDate(event.date);

  if (selectedMs === null || eventMs === null) {
    return false;
  }

  return (
    selected.teachingAssignmentId === event.teachingAssignmentId &&
    selected.teacherId === event.teacherId &&
    selected.teachingType === event.teachingType &&
    selected.subgroupId === event.subgroupId &&
    selected.streamId === event.streamId &&
    selected.pair === event.pair &&
    getEventSpan(selected) === getEventSpan(event) &&
    new Date(selectedMs).getUTCDay() === new Date(eventMs).getUTCDay() &&
    selected.groupIds.length === event.groupIds.length &&
    selected.groupIds.every((groupId): boolean => event.groupIds.includes(groupId))
  );
}

function validateOccurrenceMove({
  event,
  offset,
  newPair,
  startMs,
  endMs,
  calendar,
  now,
}: ValidateOccurrenceMoveParams):
  { ok: true; change: RescheduleOccurrenceChange } | { ok: false; error: RescheduleError } {
  const sourceDateMs = parseIsoDate(event.date);

  if (sourceDateMs === null || newPair + getEventSpan(event) - 1 > LAST_PAIR) {
    return { ok: false, error: RESCHEDULE_ERROR.INVALID_TARGET };
  }

  const targetDateMs = sourceDateMs + offset;
  const date = formatIsoDate(targetDateMs);
  const weekday = new Date(targetDateMs).getUTCDay();
  const sourceInstants = getPairInstants(event.date, event.pair);
  const targetInstants = getPairInstants(date, newPair);

  if (!sourceInstants.ok || !targetInstants.ok) {
    return { ok: false, error: RESCHEDULE_ERROR.INVALID_TARGET };
  }

  if (sourceInstants.start <= now || targetInstants.start <= now) {
    return { ok: false, error: RESCHEDULE_ERROR.STARTED_EVENT };
  }

  const isMakeup =
    calendar.makeupSaturdays.some((entry): boolean => entry.date === date) ||
    calendar.automaticMakeupDates?.includes(date) === true;
  const isExamOnSaturday =
    event.teachingType === TIMETABLE_TEACHING_TYPE.EXAM && weekday === TIMETABLE_WEEKDAY.SATURDAY;
  const isOutsideCalendar =
    targetDateMs < startMs ||
    targetDateMs >= endMs ||
    calendar.excludedDates.includes(date) ||
    weekday === SUNDAY ||
    (weekday === TIMETABLE_WEEKDAY.SATURDAY && !isMakeup && !event.isSaturdayOnly) ||
    (event.isSaturdayOnly && weekday !== TIMETABLE_WEEKDAY.SATURDAY) ||
    isExamOnSaturday;

  if (isOutsideCalendar) {
    return { ok: false, error: RESCHEDULE_ERROR.OUTSIDE_CALENDAR };
  }

  return {
    ok: true,
    change: {
      eventId: event.id,
      oldDate: event.date,
      oldPair: event.pair,
      newDate: date,
      newPair,
    },
  };
}

/** Caller supplies only active occurrences from the selected published version. */
export function buildRescheduleChanges({
  eventId,
  events,
  newDate,
  newPair,
  scope,
  calendar,
  now,
}: BuildRescheduleChangesParams): BuildRescheduleChangesResult {
  const selected = events.find((event): boolean => event.id === eventId);

  if (!selected) {
    return { ok: false, error: RESCHEDULE_ERROR.EVENT_NOT_FOUND };
  }

  const target = getPairInstants(newDate, newPair);
  const selectedMs = parseIsoDate(selected.date);
  const targetMs = parseIsoDate(newDate);

  if (!target.ok || selectedMs === null || targetMs === null) {
    return { ok: false, error: RESCHEDULE_ERROR.INVALID_TARGET };
  }

  if (selected.date === newDate && selected.pair === newPair) {
    return { ok: false, error: RESCHEDULE_ERROR.NO_CHANGE };
  }

  const parsedCalendar = parseSemesterCalendar(calendar);

  if (!parsedCalendar.ok) {
    return { ok: false, error: RESCHEDULE_ERROR.OUTSIDE_CALENDAR };
  }

  const { startMs } = parsedCalendar.data;

  const offset = targetMs - selectedMs;
  const endMs = getSemesterEndMs(startMs, calendar.teachingWeeks);
  const series = events
    .filter(
      (event): boolean =>
        event.id === eventId ||
        (scope === RESCHEDULE_SCOPE.SERIES &&
          event.date >= selected.date &&
          sameSeries(selected, event)),
    )
    .sort(
      (left, right): number =>
        left.date.localeCompare(right.date) || left.id.localeCompare(right.id),
    );
  const changes: RescheduleOccurrenceChange[] = [];

  for (const event of series) {
    const result = validateOccurrenceMove({
      event,
      offset,
      newPair,
      startMs,
      endMs,
      calendar,
      now,
    });

    if (!result.ok) {
      return result;
    }

    changes.push(result.change);
  }

  return { ok: true, changes };
}
