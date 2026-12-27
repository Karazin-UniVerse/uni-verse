import type React from 'react';
import { DAYS_PER_WEEK, SUNDAY } from '@core/constants/date';
import {
  ICS_DEFAULT_CALENDAR_NAME,
  LAST_PAIR,
  PAIR_SCHEDULE,
  TIMETABLE_TIME_ZONE,
  TIMETABLE_WEEKDAY,
  type PairNumber,
} from '@core/constants/timetable';
import type { IcsCalendarEvent } from '@core/types/timetable';
import { generateIcsCalendar } from '@core/utils/timetable/ics';
import { getWeekdayNames, PAIR_NUMBERS } from '@uni-hub/utils/timetable';

import type { ScheduleEvent, ScheduleEventGroup } from './ScheduleView.types';

const TEACHING_DAYS_PER_WEEK = 6;
const MONTH_GRID_WEEKS = 6;
const MINUTES_PER_HOUR = 60;

export const addDays = (date: Date, days: number): Date => {
  const dateCopy = new Date(date);

  dateCopy.setDate(dateCopy.getDate() + days);

  return dateCopy;
};

export const startOfWeek = (date: Date): Date => {
  const dateCopy = new Date(date);
  const day = dateCopy.getDay();
  const diff = day === 0 ? -6 : 1 - day;

  dateCopy.setDate(dateCopy.getDate() + diff);
  dateCopy.setHours(0, 0, 0, 0);

  return dateCopy;
};

/** The schedule has no Sundays, so a Sunday stands for the Monday after it. */
export const toTeachingDay = (date: Date): Date =>
  date.getDay() === SUNDAY ? addDays(date, 1) : date;

export const getPreviousTeachingDay = (date: Date): Date =>
  addDays(date, date.getDay() === TIMETABLE_WEEKDAY.MONDAY ? -2 : -1);

/** Monday to Saturday of the week that contains the date; Sunday classes are forbidden (SUNDAY_CLASS_FORBIDDEN). */
export const getWeekDays = (date: Date): Date[] => {
  const monday = startOfWeek(date);

  return Array.from({ length: TEACHING_DAYS_PER_WEEK }, (_, index) => addDays(monday, index));
};

/** Six Monday-to-Saturday weeks covering the month of the date. */
export const getMonthGridDays = (date: Date): Date[] => {
  const monday = startOfWeek(new Date(date.getFullYear(), date.getMonth(), 1));

  return Array.from({ length: MONTH_GRID_WEEKS }, (_, week) =>
    getWeekDays(addDays(monday, week * DAYS_PER_WEEK)),
  ).flat();
};

const toMinutes = (clock: string): number => {
  const [hours, minutes] = clock.split(':').map(Number);

  return hours * MINUTES_PER_HOUR + minutes;
};

const kyivClockFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: TIMETABLE_TIME_ZONE,
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

const kyivDateFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: TIMETABLE_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export function formatKyivIsoDate(date: Date): string {
  return kyivDateFormatter.format(date);
}

/** Local midnight of an ISO date; `new Date(isoDate)` would read it as UTC and could shift the day. */
export function parseLocalDate(isoDate: string): Date {
  const [year, month, day] = isoDate.split('-').map(Number);

  return new Date(year, month - 1, day);
}

/** The bell-schedule pair an event belongs to: the first pair that has not ended at its start. */
export const getPairNumber = (date: Date): PairNumber => {
  const clock = kyivClockFormatter.format(date);
  const minutes = toMinutes(clock);

  return PAIR_NUMBERS.find((pair) => minutes < toMinutes(PAIR_SCHEDULE[pair].end)) ?? LAST_PAIR;
};

/** Returns all bell-schedule pairs occupied by an event, accounting for multi-pair spans. */
export function getEventPairs(event: ScheduleEvent): PairNumber[] {
  const startPair = getPairNumber(event.start);
  const lastPair = startPair + (event.pairSpan ?? 1) - 1;

  return PAIR_NUMBERS.filter((pair) => pair >= startPair && pair <= lastPair);
}

/** Splits a pair's events into those starting in it and those continuing from an earlier pair. */
export function getPairSlotEvents(
  events: ScheduleEvent[],
  pair: PairNumber,
): { starting: ScheduleEvent[]; continuing: ScheduleEvent[] } {
  const starting: ScheduleEvent[] = [];
  const continuing: ScheduleEvent[] = [];

  for (const event of events) {
    const occupiedPairs = getEventPairs(event);

    if (occupiedPairs[0] === pair) {
      starting.push(event);
    } else if (occupiedPairs.includes(pair)) {
      continuing.push(event);
    }
  }

  return { starting, continuing };
}

/** Collapses classes of one discipline on a day into one entry, keeping the earliest start. */
export const groupDayEvents = (events: ScheduleEvent[]): ScheduleEventGroup[] => {
  const groups = new Map<string, ScheduleEventGroup>();

  for (const event of events) {
    const group = groups.get(event.title);

    if (!group) {
      groups.set(event.title, {
        key: event.id,
        title: event.title,
        start: event.start,
        types: [event.type],
      });
      continue;
    }

    if (!group.types.includes(event.type)) {
      group.types.push(event.type);
    }

    if (event.start < group.start) {
      group.start = event.start;
    }
  }

  return [...groups.values()].sort((left, right) => left.start.getTime() - right.start.getTime());
};

/** The backend refuses to move a class that has started, so the action is not offered for it. */
export const disableStartedReschedule = (events: ScheduleEvent[], now: number): ScheduleEvent[] =>
  events.map((event) =>
    event.start.getTime() <= now ? { ...event, canReschedule: false } : event,
  );

export function indexScheduleEvents(events: ScheduleEvent[]): Map<string, ScheduleEvent[]> {
  const byDate = new Map<string, ScheduleEvent[]>();

  for (const event of events.toSorted(
    (first, second) => first.start.getTime() - second.start.getTime(),
  )) {
    const key = kyivDateFormatter.format(event.start);
    const day = byDate.get(key);

    if (day) {
      day.push(event);
    } else {
      byDate.set(key, [event]);
    }
  }

  return byDate;
}

export const isSameDay = (leftDate: Date, rightDate?: Date | null): boolean =>
  leftDate.getFullYear() === rightDate?.getFullYear() &&
  leftDate.getMonth() === rightDate?.getMonth() &&
  leftDate.getDate() === rightDate?.getDate();

export const generateICSContent = (
  events: ScheduleEvent[],
  options?: { calendarName?: string; now?: Date },
): string => {
  const icsEvents: IcsCalendarEvent[] = events.map((event) => ({
    id: event.id,
    disciplineTitle: event.title,
    teachingType: event.type,
    start: event.start,
    end: event.end,
    location: event.location,
    meetingUrl: event.meetingUrl,
    teacherName: event.teacherName,
    groupCodes: event.groupCodes,
  }));

  return generateIcsCalendar({
    events: icsEvents,
    calendarName: options?.calendarName ?? ICS_DEFAULT_CALENDAR_NAME,
    now: options?.now,
  });
};

export const exportToICS = (events: ScheduleEvent[]): void => {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return;
  }

  const icsContent = generateICSContent(events);
  const blob = new Blob([icsContent], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');

  link.href = url;
  link.setAttribute('download', 'karazin-schedule.ics');
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
};

const scheduleFormatters = new Map<string, Intl.DateTimeFormat>();

function getScheduleFormatter(
  locale: string,
  options: Intl.DateTimeFormatOptions,
): Intl.DateTimeFormat {
  const key = `${locale}|${JSON.stringify(options)}`;
  let formatter = scheduleFormatters.get(key);

  if (!formatter) {
    formatter = new Intl.DateTimeFormat(locale, options);
    scheduleFormatters.set(key, formatter);
  }

  return formatter;
}

export const formatScheduleDate = (
  date: Date,
  options: Intl.DateTimeFormatOptions,
  locale: string,
): string => getScheduleFormatter(locale, options).format(date);

export const formatScheduleTime = (date: Date, locale: string): string =>
  getScheduleFormatter(locale, {
    timeZone: TIMETABLE_TIME_ZONE,
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);

/** Daily summary: last occupied pair, number of occupied pairs, and the day's time range. */
export function getDaySummary(events: ScheduleEvent[]): {
  lastPair: number;
  occupiedPairs: number;
  earliestStart: Date | null;
  latestEnd: Date | null;
} {
  const pairs = events.flatMap((event) => getEventPairs(event));
  const starts = events.map((event) => event.start.getTime());
  const ends = events.map((event) => event.end.getTime());

  return {
    lastPair: Math.max(0, ...pairs),
    occupiedPairs: new Set(pairs).size,
    earliestStart: events.length > 0 ? new Date(Math.min(...starts)) : null,
    latestEnd: events.length > 0 ? new Date(Math.max(...ends)) : null,
  };
}

export function getScheduleWeekdays(locale: string): string[] {
  return getWeekdayNames(locale, 'short', TEACHING_DAYS_PER_WEEK);
}

type RadioGroupKeyDownParams<T extends string> = {
  event: React.KeyboardEvent<HTMLButtonElement>;
  options: readonly T[];
  currentIndex: number;
  onSelect: (value: T) => void;
};

export function handleRadioGroupKeyDown<T extends string>({
  event,
  options,
  currentIndex,
  onSelect,
}: RadioGroupKeyDownParams<T>): void {
  if (options.length === 0) {
    return;
  }

  let nextIndex: number | null = null;

  switch (event.key) {
    case 'ArrowRight':
    case 'ArrowDown':
      nextIndex = (currentIndex + 1) % options.length;
      break;
    case 'ArrowLeft':
    case 'ArrowUp':
      nextIndex = (currentIndex - 1 + options.length) % options.length;
      break;
    case 'Home':
      nextIndex = 0;
      break;
    case 'End':
      nextIndex = options.length - 1;
      break;
    default:
      return;
  }

  event.preventDefault();
  onSelect(options[nextIndex]);

  const radios = event.currentTarget
    .closest('[role="radiogroup"]')
    ?.querySelectorAll<HTMLButtonElement>('[role="radio"]');

  radios?.[nextIndex]?.focus();
}
