import {
  DEFAULT_ICS_FOLD_LIMIT,
  DEFAULT_PAIR_DURATION_MINUTES,
  EUROPE_KYIV_VTIMEZONE,
  EXAM_PAIR_COUNT,
  ICS_PRODID,
  MS_PER_MINUTE,
  TEACHING_TYPE_LABELS,
  TIMETABLE_TEACHING_TYPE,
  TIMETABLE_TIME_ZONE,
} from '../constants/timetable.ts';
import type { GenerateIcsOptions, IcsCalendarEvent } from '../types/timetable.ts';
import { getPairInstants, isPairNumber } from './timetable-calendar.ts';

const UTF8_ENCODER = new TextEncoder();

const KYIV_DATE_TIME_FORMAT = new Intl.DateTimeFormat('en-US', {
  timeZone: TIMETABLE_TIME_ZONE,
  hourCycle: 'h23',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

function isAllowedUrlCodePoint(codePoint: number): boolean {
  return (
    codePoint >= 32 &&
    codePoint !== 127 &&
    (codePoint < 0x80 || codePoint > 0x9f) &&
    codePoint !== 0x2028 &&
    codePoint !== 0x2029
  );
}

function stripDisallowedTextControls(value: string): string {
  return [...value]
    .filter((char): boolean => {
      const codePoint = char.codePointAt(0) ?? 0;

      return (
        isAllowedUrlCodePoint(codePoint) || codePoint === 9 || codePoint === 10 || codePoint === 13
      );
    })
    .join('');
}

function stripDisallowedUrlChars(url: string): string {
  return [...url]
    .filter((char): boolean => isAllowedUrlCodePoint(char.codePointAt(0) ?? 0))
    .join('');
}

function hasUnsafeUrlChars(url: string): boolean {
  return [...url].some((char): boolean => {
    const codePoint = char.codePointAt(0) ?? 0;

    return !isAllowedUrlCodePoint(codePoint) || char.trim().length === 0;
  });
}

export function isSafeMeetingUrl(url: string | null | undefined): boolean {
  if (!url) {
    return false;
  }

  const trimmed = url.trim();

  if (!trimmed || hasUnsafeUrlChars(trimmed)) {
    return false;
  }

  try {
    const parsed = new URL(trimmed);

    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function escapeIcsText(value: string): string {
  return stripDisallowedTextControls(value)
    .replaceAll('\\', '\\\\')
    .replaceAll('\r\n', '\\n')
    .replaceAll('\r', '\\n')
    .replaceAll('\n', '\\n')
    .replaceAll(';', '\\;')
    .replaceAll(',', '\\,');
}

export function sanitizeIcsUrl(url: string): string {
  const cleaned = stripDisallowedUrlChars(url).trim();

  return isSafeMeetingUrl(cleaned) ? cleaned : '';
}

export function foldLine(line: string, maxOctets: number = DEFAULT_ICS_FOLD_LIMIT): string {
  if (UTF8_ENCODER.encode(line).length <= maxOctets) {
    return line;
  }

  const parts: string[] = [];
  let currentChunk = '';
  let currentBytes = 0;
  let limit = maxOctets;

  for (const char of line) {
    const charBytes = UTF8_ENCODER.encode(char).length;

    if (currentBytes + charBytes > limit && currentChunk.length > 0) {
      parts.push(currentChunk);
      currentChunk = char;
      currentBytes = charBytes;
      limit = maxOctets - 1;
    } else {
      currentChunk += char;
      currentBytes += charBytes;
    }
  }

  if (currentChunk.length > 0) {
    parts.push(currentChunk);
  }

  return parts.join('\r\n ');
}

function formatUtcDateTime(date: Date): string {
  return `${date.toISOString().replaceAll('-', '').replaceAll(':', '').split('.')[0]}Z`;
}

function formatLocalDateTime(date: Date): string {
  const parts = Object.fromEntries(
    KYIV_DATE_TIME_FORMAT.formatToParts(date).map(({ type, value }): [string, string] => [
      type,
      value,
    ]),
  );

  return `${parts.year}${parts.month}${parts.day}T${parts.hour}${parts.minute}${parts.second}`;
}

function resolveEventTimes(event: IcsCalendarEvent): { dtstart: string; dtend: string } | null {
  if (event.start) {
    if (Number.isNaN(event.start.getTime())) {
      return null;
    }

    const end =
      event.end ?? new Date(event.start.getTime() + DEFAULT_PAIR_DURATION_MINUTES * MS_PER_MINUTE);

    if (Number.isNaN(end.getTime()) || end <= event.start) {
      return null;
    }

    return {
      dtstart: formatLocalDateTime(event.start),
      dtend: formatLocalDateTime(end),
    };
  }

  if (!event.date || event.pair === undefined || !isPairNumber(event.pair)) {
    return null;
  }

  const isExam =
    event.teachingType === TIMETABLE_TEACHING_TYPE.EXAM || event.teachingType === 'exam';
  const span = event.pairSpan ?? (isExam ? EXAM_PAIR_COUNT : 1);

  if (!Number.isInteger(span) || span < 1) {
    return null;
  }

  const endPair = event.pair + span - 1;

  if (!isPairNumber(endPair)) {
    return null;
  }

  const startResult = getPairInstants(event.date, event.pair);
  const endResult = getPairInstants(event.date, endPair);

  if (!startResult.ok || !endResult.ok || endResult.end <= startResult.start) {
    return null;
  }

  return {
    dtstart: formatLocalDateTime(startResult.start),
    dtend: formatLocalDateTime(endResult.end),
  };
}

function formatEventSummary(event: IcsCalendarEvent): string {
  if (!event.teachingType) {
    return event.disciplineTitle;
  }

  const typeLabel = TEACHING_TYPE_LABELS[event.teachingType] ?? event.teachingType;

  if (typeLabel && !event.disciplineTitle.startsWith(`[${typeLabel}]`)) {
    return `[${typeLabel}] ${event.disciplineTitle}`;
  }

  return event.disciplineTitle;
}

function buildEventDescription(event: IcsCalendarEvent, meetingUrl: string): string[] {
  const descriptionLines: string[] = [];

  if (event.teacherName) {
    descriptionLines.push(`Викладач: ${event.teacherName}`);
  }

  if (event.groupCodes && event.groupCodes.length > 0) {
    const label = event.groupCodes.length > 1 ? 'Групи' : 'Група';

    descriptionLines.push(`${label}: ${event.groupCodes.join(', ')}`);
  }

  if (meetingUrl) {
    descriptionLines.push(`Посилання: ${meetingUrl}`);
  }

  if (event.isCancelled) {
    descriptionLines.push('Статус: Скасовано');
  }

  if (event.description) {
    descriptionLines.push(event.description);
  }

  return descriptionLines;
}

function formatIcsEvent(event: IcsCalendarEvent, dtstamp: string): string[] {
  const times = resolveEventTimes(event);

  if (!times) {
    return [];
  }

  const rawUid = event.id.includes('@') ? event.id : `${event.id}@timetable.universe.karazin.ua`;
  const meetingUrl = event.meetingUrl ? sanitizeIcsUrl(event.meetingUrl) : '';
  const descriptionLines = buildEventDescription(event, meetingUrl);
  const rawSequence = event.sequence ?? 0;
  const sequence = Number.isFinite(rawSequence) ? Math.max(0, Math.trunc(rawSequence)) : 0;

  const eventLines: string[] = [
    'BEGIN:VEVENT',
    `UID:${escapeIcsText(rawUid)}`,
    `DTSTAMP:${dtstamp}`,
    `DTSTART;TZID=${TIMETABLE_TIME_ZONE}:${times.dtstart}`,
    `DTEND;TZID=${TIMETABLE_TIME_ZONE}:${times.dtend}`,
    `SUMMARY:${escapeIcsText(formatEventSummary(event))}`,
  ];

  if (descriptionLines.length > 0) {
    eventLines.push(`DESCRIPTION:${escapeIcsText(descriptionLines.join('\n'))}`);
  }

  if (event.location) {
    eventLines.push(`LOCATION:${escapeIcsText(event.location)}`);
  }

  if (meetingUrl) {
    eventLines.push(`URL:${meetingUrl}`);
  }

  eventLines.push(event.isCancelled ? 'STATUS:CANCELLED' : 'STATUS:CONFIRMED');
  eventLines.push(`SEQUENCE:${sequence}`);
  eventLines.push('END:VEVENT');

  return eventLines;
}

export function generateIcsCalendar(options: GenerateIcsOptions): string {
  const { events, calendarName, now = new Date() } = options;
  const dtstamp = formatUtcDateTime(now);

  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    `PRODID:${ICS_PRODID}`,
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
  ];

  if (calendarName) {
    lines.push(`X-WR-CALNAME:${escapeIcsText(calendarName)}`);
    lines.push(`NAME:${escapeIcsText(calendarName)}`);
  }

  lines.push(`X-WR-TIMEZONE:${TIMETABLE_TIME_ZONE}`);
  lines.push(EUROPE_KYIV_VTIMEZONE);

  for (const event of events) {
    lines.push(...formatIcsEvent(event, dtstamp));
  }

  lines.push('END:VCALENDAR');

  return `${lines
    .flatMap((line): string[] => line.split('\r\n'))
    .map((line): string => foldLine(line))
    .join('\r\n')}\r\n`;
}
