import {
  DAYS_PER_WEEK,
  ISO_DATE_LENGTH,
  ISO_DATE_PATTERN,
  MS_PER_DAY,
} from '../../constants/date.ts';
import {
  ACADEMIC_HOURS_PER_PAIR,
  ACADEMIC_YEAR_PATTERN,
  EXAM_PAIR_COUNT,
  FIRST_LATE_PAIR,
  LAST_PAIR,
  PAIR_SCHEDULE,
  TIMETABLE_PHASE_ORDER,
  TIMETABLE_SKIP_REASON,
  TIMETABLE_TEACHING_TYPE,
  TIMETABLE_TIME_ZONE,
  TIMETABLE_VALIDATION_ERROR,
  TIMETABLE_WEEK_PARITY,
  TIMETABLE_WEEKDAY,
} from '../../constants/timetable.ts';
import type { PairNumber, TimetableValidationError } from '../../constants/timetable.ts';
import type {
  DatedSlotOccurrence,
  ExpandSlotParams,
  ExpandSlotResult,
  PairInstantsResult,
  PairsFromHoursResult,
  ScheduledEvent,
  SemesterCalendarConfig,
  SkippedSlotOccurrence,
  WeeklyPairCountsParams,
  WeeklyPairCountsResult,
} from '../../types/timetable.ts';
import type {
  CollectMakeupsParams,
  CreateScheduledEventParams,
  ValidatedCalendarInputs,
} from '../../types/timetable-solver.ts';

const TIME_ZONE_FORMAT = new Intl.DateTimeFormat('en-US', {
  timeZone: TIMETABLE_TIME_ZONE,
  hourCycle: 'h23',
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  hour: 'numeric',
  minute: 'numeric',
  second: 'numeric',
});

export function formatIsoDate(dateMs: number): string {
  return new Date(dateMs).toISOString().slice(0, ISO_DATE_LENGTH);
}

/** Strictly parses `YYYY-MM-DD` into UTC-midnight milliseconds; rejects dates like 2026-02-30. */
export function parseIsoDate(date: string): number | null {
  if (!ISO_DATE_PATTERN.test(date)) {
    return null;
  }

  const dateMs = Date.parse(`${date}T00:00:00Z`);

  return Number.isNaN(dateMs) || formatIsoDate(dateMs) !== date ? null : dateMs;
}

/** Checks `YYYY/YYYY` format and enforces consecutive academic years (`endYear === startYear + 1`). */
export function isValidAcademicYear(value: string): boolean {
  if (!ACADEMIC_YEAR_PATTERN.test(value)) {
    return false;
  }

  const [startYear, endYear] = value.split('/').map(Number);

  return endYear === startYear + 1;
}

export function isPairNumber(pair: number): pair is PairNumber {
  return Object.hasOwn(PAIR_SCHEDULE, pair);
}

function getTimeZoneOffsetMs(instantMs: number): number {
  const parts = Object.fromEntries(
    TIME_ZONE_FORMAT.formatToParts(instantMs).map(({ type, value }): [string, number] => [
      type,
      Number(value),
    ]),
  );
  const wallClockMs = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second,
  );

  return wallClockMs - instantMs;
}

/** Resolves a local `HH:mm` on a calendar date through timezone rules, never a fixed offset. */
function getLocalInstant(dateMs: number, time: string): Date {
  const [hours, minutes] = time.split(':').map(Number);
  const wallClockMs = new Date(dateMs).setUTCHours(hours, minutes);
  // The second lookup corrects the offset when the first guess lands across a DST change.
  const approximateInstantMs = wallClockMs - getTimeZoneOffsetMs(wallClockMs);

  return new Date(wallClockMs - getTimeZoneOffsetMs(approximateInstantMs));
}

export function getPairsFromAcademicHours(academicHours: number): PairsFromHoursResult {
  if (!Number.isInteger(academicHours) || academicHours <= 0) {
    return { ok: false, error: TIMETABLE_VALIDATION_ERROR.INVALID_ACADEMIC_HOURS };
  }

  if (academicHours % ACADEMIC_HOURS_PER_PAIR !== 0) {
    return { ok: false, error: TIMETABLE_VALIDATION_ERROR.ODD_ACADEMIC_HOURS };
  }

  return { ok: true, pairs: academicHours / ACADEMIC_HOURS_PER_PAIR };
}

/**
 * Expands a pair total into per-week pair counts for the five dean-office approved patterns
 * (SG-259 curriculum workload spec):
 * 1. `pairs === weeks`: one pair every week.
 * 2. `pairs === parityWeeks`: every other week (`NUMERATOR` or `DENOMINATOR`).
 * 3. `weeks % 4 === 0 && pairs === (3 * weeks) / 4`: half the semester weekly, the other half
 *    every other week (`WEEKLY_FIRST` or `ALTERNATING_FIRST`).
 * 4. `pairs === weeks + parityWeeks`: weekly, with a second pair on parity weeks.
 * 5. `weeks % 4 === 0 && pairs === weeks + 2`: weekly, with two extra pairs in weeks 0 and `weeks / 2`.
 *
 * Any other total returns `UNSUPPORTED_PATTERN` instead of inventing week assignments.
 */
export function getWeeklyPairCounts({
  pairs,
  weeks,
  parity = TIMETABLE_WEEK_PARITY.NUMERATOR,
  order = TIMETABLE_PHASE_ORDER.WEEKLY_FIRST,
}: WeeklyPairCountsParams): WeeklyPairCountsResult {
  if (!Number.isInteger(pairs) || pairs <= 0 || !Number.isInteger(weeks) || weeks <= 0) {
    return { ok: false, error: TIMETABLE_VALIDATION_ERROR.INVALID_PAIR_OR_WEEK_COUNT };
  }

  const parityRemainder = parity === TIMETABLE_WEEK_PARITY.NUMERATOR ? 0 : 1;
  const isParityWeek = (weekIndex: number): boolean => weekIndex % 2 === parityRemainder;
  const parityWeeks = Array.from({ length: weeks }, (_, weekIndex): number => weekIndex).filter(
    isParityWeek,
  ).length;

  if (pairs === weeks) {
    return { ok: true, counts: Array.from({ length: weeks }, (): number => 1) };
  }

  if (pairs === parityWeeks) {
    return {
      ok: true,
      counts: Array.from({ length: weeks }, (_, weekIndex): number =>
        Number(isParityWeek(weekIndex)),
      ),
    };
  }

  if (weeks % 4 === 0 && pairs === weeks / 2 + weeks / 4) {
    const half = weeks / 2;
    const isWeeklyPhase = (weekIndex: number): boolean =>
      order === TIMETABLE_PHASE_ORDER.WEEKLY_FIRST ? weekIndex < half : weekIndex >= half;

    return {
      ok: true,
      counts: Array.from({ length: weeks }, (_, weekIndex): number =>
        isWeeklyPhase(weekIndex) || isParityWeek(weekIndex) ? 1 : 0,
      ),
    };
  }

  if (pairs === weeks + parityWeeks) {
    return {
      ok: true,
      counts: Array.from({ length: weeks }, (_, weekIndex): number =>
        isParityWeek(weekIndex) ? 2 : 1,
      ),
    };
  }

  if (weeks % 4 === 0 && pairs === weeks + 2) {
    const extraWeeks = new Set([0, Math.floor(weeks / 2)]);

    return {
      ok: true,
      counts: Array.from({ length: weeks }, (_, weekIndex): number =>
        extraWeeks.has(weekIndex) ? 2 : 1,
      ),
    };
  }

  return { ok: false, error: TIMETABLE_VALIDATION_ERROR.UNSUPPORTED_PATTERN };
}

/**
 * Spreads any number of pairs over the weeks as evenly as possible: every week gets the same base
 * share and the remainder goes to evenly spaced weeks, starting with the first week so that a
 * lecture is never later than the practices of its discipline. The generator falls back to it when
 * no named pattern of `getWeeklyPairCounts` fits the hours.
 */
export function getEvenWeeklyPairCounts(pairs: number, weeks: number): number[] {
  const base = Math.floor(pairs / weeks);
  const remainder = pairs - base * weeks;

  return Array.from(
    { length: weeks },
    (_, weekIndex): number =>
      base +
      Math.ceil(((weekIndex + 1) * remainder) / weeks) -
      Math.ceil((weekIndex * remainder) / weeks),
  );
}

export function getPairInstants(date: string, pair: number): PairInstantsResult {
  if (!isPairNumber(pair)) {
    return { ok: false, error: TIMETABLE_VALIDATION_ERROR.INVALID_PAIR_NUMBER };
  }

  const dateMs = parseIsoDate(date);

  if (dateMs === null) {
    return { ok: false, error: TIMETABLE_VALIDATION_ERROR.INVALID_DATE };
  }

  return {
    ok: true,
    start: getLocalInstant(dateMs, PAIR_SCHEDULE[pair].start),
    end: getLocalInstant(dateMs, PAIR_SCHEDULE[pair].end),
  };
}

/** Teaching weeks run seven days from the semester start, whatever weekday it falls on. */
export function getTeachingWeekdayMs(startMs: number, weekIndex: number, weekday: number): number {
  const daysFromStart = (weekday - new Date(startMs).getUTCDay() + DAYS_PER_WEEK) % DAYS_PER_WEEK;

  return startMs + (weekIndex * DAYS_PER_WEEK + daysFromStart) * MS_PER_DAY;
}

export function getTeachingWeekIndex(startMs: number, dateMs: number): number {
  return Math.floor((dateMs - startMs) / (DAYS_PER_WEEK * MS_PER_DAY));
}

export function moveWithinTeachingWeek(startMs: number, eventMs: number, weekday: number): number {
  return getTeachingWeekdayMs(startMs, getTeachingWeekIndex(startMs, eventMs), weekday);
}

/** The first day after the last teaching week. */
export function getSemesterEndMs(startMs: number, teachingWeeks: number): number {
  return startMs + teachingWeeks * DAYS_PER_WEEK * MS_PER_DAY;
}

function parseDates(dates: string[]): number[] | null {
  const parsed: number[] = [];

  for (const date of dates) {
    const dateMs = parseIsoDate(date);

    if (dateMs === null) {
      return null;
    }

    parsed.push(dateMs);
  }

  return parsed;
}

export function parseSemesterCalendar(
  calendar: SemesterCalendarConfig,
): { ok: true; data: ValidatedCalendarInputs } | { ok: false; error: TimetableValidationError } {
  const startMs = parseIsoDate(calendar.startDate);
  const excludedMs = parseDates(calendar.excludedDates);
  const makeupMs = parseDates(calendar.makeupSaturdays.map(({ date }): string => date));

  if (startMs === null || excludedMs === null || makeupMs === null) {
    return { ok: false, error: TIMETABLE_VALIDATION_ERROR.INVALID_DATE };
  }

  if (!Number.isInteger(calendar.teachingWeeks) || calendar.teachingWeeks <= 0) {
    return { ok: false, error: TIMETABLE_VALIDATION_ERROR.INVALID_SEMESTER_CONFIG };
  }

  return {
    ok: true,
    data: { startMs, excluded: new Set(excludedMs), makeupMs },
  };
}

function validateSlotInputs({
  weekday,
  pair,
  weeklyCounts,
  calendar,
  isSaturdayOnly,
}: Required<ExpandSlotParams>):
  { ok: true; data: ValidatedCalendarInputs } | { ok: false; error: TimetableValidationError } {
  if (
    !Number.isInteger(weekday) ||
    weekday < TIMETABLE_WEEKDAY.MONDAY ||
    weekday > TIMETABLE_WEEKDAY.SATURDAY
  ) {
    return { ok: false, error: TIMETABLE_VALIDATION_ERROR.INVALID_WEEKDAY };
  }

  if (isSaturdayOnly !== (weekday === TIMETABLE_WEEKDAY.SATURDAY)) {
    return { ok: false, error: TIMETABLE_VALIDATION_ERROR.SATURDAY_DISCIPLINE_MISMATCH };
  }

  if (!isPairNumber(pair)) {
    return { ok: false, error: TIMETABLE_VALIDATION_ERROR.INVALID_PAIR_NUMBER };
  }

  const parsedCalendar = parseSemesterCalendar(calendar);

  if (!parsedCalendar.ok) {
    return parsedCalendar;
  }

  const hasValidCounts =
    weeklyCounts.length === calendar.teachingWeeks &&
    weeklyCounts.every((count): boolean => Number.isInteger(count) && count >= 0);

  if (!hasValidCounts) {
    return { ok: false, error: TIMETABLE_VALIDATION_ERROR.INVALID_SEMESTER_CONFIG };
  }

  return parsedCalendar;
}

function collectMakeupSaturdays({
  makeupSaturdays,
  makeupMs,
  startMs,
  teachingWeeks,
  weekday,
}: CollectMakeupsParams):
  | { ok: true; makeups: Array<{ dateMs: number; weekIndex: number }> }
  | { ok: false; error: TimetableValidationError } {
  const makeupDates = new Set<number>();
  const makeups: Array<{ dateMs: number; weekIndex: number }> = [];

  for (const [entryIndex, { followsWeekday }] of makeupSaturdays.entries()) {
    const dateMs = makeupMs[entryIndex];
    const weekIndex = Math.floor((dateMs - startMs) / MS_PER_DAY / DAYS_PER_WEEK);
    const isSaturday =
      dateMs === getTeachingWeekdayMs(startMs, weekIndex, TIMETABLE_WEEKDAY.SATURDAY);
    const isFollowsValid =
      Number.isInteger(followsWeekday) &&
      followsWeekday >= TIMETABLE_WEEKDAY.MONDAY &&
      followsWeekday < TIMETABLE_WEEKDAY.SATURDAY;
    const isValidMakeup =
      isSaturday &&
      isFollowsValid &&
      weekIndex >= 0 &&
      weekIndex < teachingWeeks &&
      !makeupDates.has(dateMs);

    if (!isValidMakeup) {
      return { ok: false, error: TIMETABLE_VALIDATION_ERROR.INVALID_MAKEUP_SATURDAY };
    }

    makeupDates.add(dateMs);

    if (followsWeekday === weekday) {
      makeups.push({ dateMs, weekIndex });
    }
  }

  return { ok: true, makeups };
}

export function isValidSemesterCalendar(calendar: SemesterCalendarConfig): boolean {
  const parsed = parseSemesterCalendar(calendar);

  if (!parsed.ok) {
    return false;
  }

  return collectMakeupSaturdays({
    makeupSaturdays: calendar.makeupSaturdays,
    makeupMs: parsed.data.makeupMs,
    startMs: parsed.data.startMs,
    teachingWeeks: calendar.teachingWeeks,
    weekday: TIMETABLE_WEEKDAY.MONDAY,
  }).ok;
}

/**
 * Expands one weekly slot into dated occurrences. `weeklyCounts` already encodes week parity,
 * so a week with a zero count never yields a regular occurrence. Week `n` is the seven days from
 * `startDate + 7n`, so every weekday occurs once per week whatever day the semester starts on.
 * Excluded dates go to `skipped`. A makeup Saturday is an additional day running the
 * timetable of the weekday it follows; it does not replace that weekday in its own week.
 */
export function expandSlotOccurrences({
  weekday,
  pair,
  weeklyCounts,
  calendar,
  isSaturdayOnly = false,
}: ExpandSlotParams): ExpandSlotResult {
  const validated = validateSlotInputs({
    weekday,
    pair,
    weeklyCounts,
    calendar,
    isSaturdayOnly,
  });

  if (!validated.ok) {
    return validated;
  }

  const { startMs, excluded, makeupMs } = validated.data;
  const makeupsResult = collectMakeupSaturdays({
    makeupSaturdays: calendar.makeupSaturdays,
    makeupMs,
    startMs,
    teachingWeeks: calendar.teachingWeeks,
    weekday,
  });

  if (!makeupsResult.ok) {
    return makeupsResult;
  }

  const occurrences: DatedSlotOccurrence[] = [];
  const skipped: SkippedSlotOccurrence[] = [];

  const place = (dateMs: number, weekIndex: number, isMakeup: boolean): void => {
    const date = formatIsoDate(dateMs);

    if (excluded.has(dateMs)) {
      skipped.push({ date, weekIndex, pair, reason: TIMETABLE_SKIP_REASON.EXCLUDED_DATE });

      return;
    }

    if (isMakeup) {
      occurrences.push({ date, weekIndex, pair, isMakeup: true, originalWeekday: weekday });

      return;
    }

    occurrences.push({ date, weekIndex, pair });
  };

  for (let weekIndex = 0; weekIndex < calendar.teachingWeeks; weekIndex += 1) {
    if (weeklyCounts[weekIndex] > 0) {
      place(getTeachingWeekdayMs(startMs, weekIndex, weekday), weekIndex, false);
    }
  }

  for (const { dateMs, weekIndex } of makeupsResult.makeups) {
    place(dateMs, weekIndex, true);
  }

  occurrences.sort((first, second): number => first.date.localeCompare(second.date));
  skipped.sort((first, second): number => first.date.localeCompare(second.date));

  return { ok: true, occurrences, skipped };
}

/** An exam is one event spanning consecutive pairs and the break between them. */
export function getExamInstants(date: string, startPair: number): PairInstantsResult {
  const endPair = startPair + EXAM_PAIR_COUNT - 1;

  if (!isPairNumber(startPair) || !isPairNumber(endPair)) {
    return { ok: false, error: TIMETABLE_VALIDATION_ERROR.INVALID_EXAM_START_PAIR };
  }

  const dateMs = parseIsoDate(date);

  if (dateMs === null) {
    return { ok: false, error: TIMETABLE_VALIDATION_ERROR.INVALID_DATE };
  }

  return {
    ok: true,
    start: getLocalInstant(dateMs, PAIR_SCHEDULE[startPair].start),
    end: getLocalInstant(dateMs, PAIR_SCHEDULE[endPair].end),
  };
}

/** Pairs 6-7 are taught only with the dean's late-slot authorization. */
export function getLastAllowedPair(hasLateSlotAuthorization?: boolean): number {
  return hasLateSlotAuthorization ? LAST_PAIR : FIRST_LATE_PAIR - 1;
}

export function getEventSpan(event: ScheduledEvent): number {
  return (
    event.pairSpan ?? (event.teachingType === TIMETABLE_TEACHING_TYPE.EXAM ? EXAM_PAIR_COUNT : 1)
  );
}

export function getScheduledEventId(
  teachingAssignmentId: string,
  date: string,
  pair: number,
): string {
  return `${teachingAssignmentId}-${date}-${pair}`;
}

export function moveToMakeupSaturday(
  event: ScheduledEvent,
  date: string,
  pair: number,
): ScheduledEvent {
  return {
    ...event,
    id: getScheduledEventId(event.teachingAssignmentId, date, pair),
    date,
    pair,
    isMakeupSaturday: true,
  };
}

/** Builds a clean `ScheduledEvent` from a `TeachingDemand`, copying `studySemester` and dropping demand-only fields. */
export function createScheduledEvent({
  demand,
  date,
  pair,
  isMakeupSaturday,
}: CreateScheduledEventParams): ScheduledEvent {
  return {
    id: getScheduledEventId(demand.id, date, pair),
    teachingAssignmentId: demand.id,
    disciplineTitle: demand.disciplineTitle,
    teachingType: demand.teachingType,
    teacherId: demand.teacherId,
    groupIds: demand.groupIds,
    date,
    pair,
    subgroupId: demand.subgroupId,
    streamId: demand.streamId,
    studentIds: demand.studentIds,
    hasLateSlotAuthorization: demand.hasLateSlotAuthorization,
    isSaturdayOnly: demand.isSaturdayOnly,
    isMakeupSaturday,
    studySemester: demand.studySemester,
  };
}
