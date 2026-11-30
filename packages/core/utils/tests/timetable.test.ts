import assert from 'node:assert/strict';
import test, { describe } from 'node:test';
import {
  TIMETABLE_CONFLICT_CODE,
  TIMETABLE_PHASE_ORDER,
  TIMETABLE_SKIP_REASON,
  TIMETABLE_SOFT_PENALTY_CODE,
  TIMETABLE_TEACHING_TYPE,
  TIMETABLE_VALIDATION_ERROR,
  TIMETABLE_WEEK_PARITY,
  TIMETABLE_WEEKDAY,
} from '../../constants/timetable.ts';
import type { TimetableValidationError } from '../../constants/timetable.ts';
import type {
  ConflictReport,
  ExpandSlotParams,
  ExpandSlotResult,
  PairInstantsResult,
  ScheduledEvent,
  SemesterCalendarConfig,
} from '../../types/timetable.ts';
import {
  createScheduledEvent,
  expandSlotOccurrences,
  getEvenWeeklyPairCounts,
  getExamInstants,
  getPairInstants,
  getPairsFromAcademicHours,
  getSemesterEndMs,
  getTeachingWeekdayMs,
  getWeeklyPairCounts,
  isValidAcademicYear,
} from '../timetable-calendar.ts';
import { checkTimetableConflicts, hasStudentIntersection } from '../timetable-conflicts.ts';

const sum = (counts: number[]): number => counts.reduce((total, count) => total + count, 0);

const toIsoRange = (result: PairInstantsResult): string[] => {
  assert.ok(result.ok);

  return [result.start.toISOString(), result.end.toISOString()];
};

describe('timetable utils', () => {
  describe('getPairsFromAcademicHours', () => {
    test('counts one pair per two academic hours', () => {
      assert.deepStrictEqual(getPairsFromAcademicHours(32), { ok: true, pairs: 16 });
      assert.deepStrictEqual(getPairsFromAcademicHours(24), { ok: true, pairs: 12 });
      assert.deepStrictEqual(getPairsFromAcademicHours(16), { ok: true, pairs: 8 });
    });

    test('rejects odd hours instead of rounding', () => {
      assert.deepStrictEqual(getPairsFromAcademicHours(31), {
        ok: false,
        error: TIMETABLE_VALIDATION_ERROR.ODD_ACADEMIC_HOURS,
      });
    });

    test('rejects zero, negative, fractional and non-finite hours', () => {
      for (const hours of [0, -2, 2.5, Number.NaN, Number.POSITIVE_INFINITY]) {
        assert.deepStrictEqual(getPairsFromAcademicHours(hours), {
          ok: false,
          error: TIMETABLE_VALIDATION_ERROR.INVALID_ACADEMIC_HOURS,
        });
      }
    });
  });

  describe('teaching weeks', () => {
    const tuesday = Date.parse('2026-09-01T00:00:00Z');
    const isoOf = (dateMs: number): string => new Date(dateMs).toISOString().slice(0, 10);

    test('a week starting on Tuesday runs to the next Monday', () => {
      assert.equal(
        isoOf(getTeachingWeekdayMs(tuesday, 0, TIMETABLE_WEEKDAY.TUESDAY)),
        '2026-09-01',
      );
      assert.equal(
        isoOf(getTeachingWeekdayMs(tuesday, 0, TIMETABLE_WEEKDAY.SATURDAY)),
        '2026-09-05',
      );
      assert.equal(isoOf(getTeachingWeekdayMs(tuesday, 0, TIMETABLE_WEEKDAY.MONDAY)), '2026-09-07');
      assert.equal(
        isoOf(getTeachingWeekdayMs(tuesday, 15, TIMETABLE_WEEKDAY.MONDAY)),
        '2026-12-21',
      );
    });

    test('the semester ends seven days per teaching week after the start', () => {
      assert.equal(isoOf(getSemesterEndMs(tuesday, 16)), '2026-12-22');
    });
  });

  describe('getEvenWeeklyPairCounts', () => {
    test('keeps the total and differs by at most one pair between weeks', () => {
      for (const [pairs, weeks] of [
        [15, 16],
        [32, 16],
        [20, 14],
        [7, 16],
      ]) {
        const counts = getEvenWeeklyPairCounts(pairs, weeks);

        assert.equal(counts.length, weeks);
        assert.equal(
          counts.reduce((sum, count) => sum + count, 0),
          pairs,
        );
        assert.ok(Math.max(...counts) - Math.min(...counts) <= 1);
      }
    });

    test('spaces the remainder through the semester instead of bunching it at the start', () => {
      assert.deepEqual(getEvenWeeklyPairCounts(4, 8), [1, 0, 1, 0, 1, 0, 1, 0]);
    });

    test('always teaches in the first week, so a lecture never trails its practice', () => {
      assert.deepEqual(getEvenWeeklyPairCounts(15, 16), [...Array(15).fill(1), 0]);

      for (const pairs of [1, 7, 14, 15, 20, 31]) {
        assert.ok(getEvenWeeklyPairCounts(pairs, 16)[0] > 0);
      }
    });
  });

  describe('getWeeklyPairCounts', () => {
    test('32 hours over 16 weeks is one pair every week', () => {
      assert.deepStrictEqual(getWeeklyPairCounts({ pairs: 16, weeks: 16 }), {
        ok: true,
        counts: Array(16).fill(1),
      });
    });

    test('16 hours over 16 weeks alternates weeks, numerator by default', () => {
      const result = getWeeklyPairCounts({ pairs: 8, weeks: 16 });

      assert.ok(result.ok);
      assert.deepStrictEqual(
        result.counts,
        Array.from({ length: 16 }, (_, index) => (index % 2 === 0 ? 1 : 0)),
      );
    });

    test('16 hours over 16 weeks can use denominator weeks', () => {
      const result = getWeeklyPairCounts({
        pairs: 8,
        weeks: 16,
        parity: TIMETABLE_WEEK_PARITY.DENOMINATOR,
      });

      assert.ok(result.ok);
      assert.deepStrictEqual(
        result.counts,
        Array.from({ length: 16 }, (_, index) => (index % 2 === 1 ? 1 : 0)),
      );
    });

    test('24 hours over 16 weeks is eight weekly weeks then eight alternating weeks', () => {
      const result = getWeeklyPairCounts({ pairs: 12, weeks: 16 });

      assert.ok(result.ok);
      assert.deepStrictEqual(result.counts.slice(0, 8), Array(8).fill(1));
      assert.deepStrictEqual(result.counts.slice(8), [1, 0, 1, 0, 1, 0, 1, 0]);
      assert.strictEqual(sum(result.counts), 12);
    });

    test('24 hours over 16 weeks supports alternating weeks first', () => {
      const result = getWeeklyPairCounts({
        pairs: 12,
        weeks: 16,
        order: TIMETABLE_PHASE_ORDER.ALTERNATING_FIRST,
      });

      assert.ok(result.ok);
      assert.deepStrictEqual(result.counts.slice(0, 8), [1, 0, 1, 0, 1, 0, 1, 0]);
      assert.deepStrictEqual(result.counts.slice(8), Array(8).fill(1));
      assert.strictEqual(sum(result.counts), 12);
    });

    test('48 hours over 16 weeks is one weekly pair plus an extra pair every other week', () => {
      const result = getWeeklyPairCounts({ pairs: 24, weeks: 16 });

      assert.ok(result.ok);
      assert.deepStrictEqual(
        result.counts,
        Array.from({ length: 16 }, (_, index) => (index % 2 === 0 ? 2 : 1)),
      );
      assert.strictEqual(sum(result.counts), 24);
    });

    test('36 hours over 16 weeks is one weekly pair plus extra pairs in weeks 1 and 9', () => {
      const result = getWeeklyPairCounts({ pairs: 18, weeks: 16 });

      assert.ok(result.ok);
      assert.deepStrictEqual(
        result.counts,
        Array.from({ length: 16 }, (_, index) => (index === 0 || index === 8 ? 2 : 1)),
      );
      assert.strictEqual(sum(result.counts), 18);
    });

    test('reports an unsupported pattern instead of inventing weeks', () => {
      // 19 pairs over 16 weeks matches no approved pattern.
      assert.deepStrictEqual(getWeeklyPairCounts({ pairs: 19, weeks: 16 }), {
        ok: false,
        error: TIMETABLE_VALIDATION_ERROR.UNSUPPORTED_PATTERN,
      });
      // 16 pairs over 14 weeks cannot be placed without extra dates.
      assert.deepStrictEqual(getWeeklyPairCounts({ pairs: 16, weeks: 14 }), {
        ok: false,
        error: TIMETABLE_VALIDATION_ERROR.UNSUPPORTED_PATTERN,
      });
    });

    test('rejects invalid pair and week counts', () => {
      for (const input of [
        { pairs: 0, weeks: 16 },
        { pairs: 8, weeks: 0 },
        { pairs: 1.5, weeks: 16 },
        { pairs: 8, weeks: -1 },
      ]) {
        assert.deepStrictEqual(getWeeklyPairCounts(input), {
          ok: false,
          error: TIMETABLE_VALIDATION_ERROR.INVALID_PAIR_OR_WEEK_COUNT,
        });
      }
    });

    test('an odd week count gives the numerator one more lesson than the denominator', () => {
      const result = getWeeklyPairCounts({ pairs: 8, weeks: 15 });

      assert.ok(result.ok);
      assert.strictEqual(sum(result.counts), 8);
      assert.deepStrictEqual(
        result.counts,
        Array.from({ length: 15 }, (_, index) => (index % 2 === 0 ? 1 : 0)),
      );
      assert.deepStrictEqual(getWeeklyPairCounts({ pairs: 5, weeks: 15 }), {
        ok: false,
        error: TIMETABLE_VALIDATION_ERROR.UNSUPPORTED_PATTERN,
      });
    });
  });

  describe('getPairInstants', () => {
    test('resolves the bell schedule in Europe/Kyiv winter time (UTC+2)', () => {
      assert.deepStrictEqual(toIsoRange(getPairInstants('2025-01-15', 1)), [
        '2025-01-15T06:30:00.000Z',
        '2025-01-15T07:50:00.000Z',
      ]);
      assert.deepStrictEqual(toIsoRange(getPairInstants('2025-01-15', 7)), [
        '2025-01-15T16:40:00.000Z',
        '2025-01-15T18:00:00.000Z',
      ]);
    });

    test('follows the spring DST change on 2025-03-30', () => {
      assert.deepStrictEqual(toIsoRange(getPairInstants('2025-03-29', 1)), [
        '2025-03-29T06:30:00.000Z',
        '2025-03-29T07:50:00.000Z',
      ]);
      assert.deepStrictEqual(toIsoRange(getPairInstants('2025-03-30', 1)), [
        '2025-03-30T05:30:00.000Z',
        '2025-03-30T06:50:00.000Z',
      ]);
      assert.deepStrictEqual(toIsoRange(getPairInstants('2025-03-31', 1)), [
        '2025-03-31T05:30:00.000Z',
        '2025-03-31T06:50:00.000Z',
      ]);
    });

    test('follows the autumn DST change on 2025-10-26', () => {
      assert.deepStrictEqual(toIsoRange(getPairInstants('2025-10-25', 7)), [
        '2025-10-25T15:40:00.000Z',
        '2025-10-25T17:00:00.000Z',
      ]);
      assert.deepStrictEqual(toIsoRange(getPairInstants('2025-10-26', 1)), [
        '2025-10-26T06:30:00.000Z',
        '2025-10-26T07:50:00.000Z',
      ]);
      assert.deepStrictEqual(toIsoRange(getPairInstants('2025-10-27', 7)), [
        '2025-10-27T16:40:00.000Z',
        '2025-10-27T18:00:00.000Z',
      ]);
    });

    test('follows the 2026 DST changes (03-29 spring, 10-25 autumn)', () => {
      assert.deepStrictEqual(toIsoRange(getPairInstants('2026-03-28', 1)), [
        '2026-03-28T06:30:00.000Z',
        '2026-03-28T07:50:00.000Z',
      ]);
      assert.deepStrictEqual(toIsoRange(getPairInstants('2026-03-29', 1)), [
        '2026-03-29T05:30:00.000Z',
        '2026-03-29T06:50:00.000Z',
      ]);
      assert.deepStrictEqual(toIsoRange(getPairInstants('2026-10-24', 7)), [
        '2026-10-24T15:40:00.000Z',
        '2026-10-24T17:00:00.000Z',
      ]);
      assert.deepStrictEqual(toIsoRange(getPairInstants('2026-10-25', 1)), [
        '2026-10-25T06:30:00.000Z',
        '2026-10-25T07:50:00.000Z',
      ]);
    });

    test('every pair lasts 80 clock minutes', () => {
      for (const pair of [1, 2, 3, 4, 5, 6, 7]) {
        const result = getPairInstants('2025-10-27', pair);

        assert.ok(result.ok);
        assert.strictEqual(result.end.getTime() - result.start.getTime(), 80 * 60 * 1000);
      }
    });

    test('rejects pair numbers outside 1..7', () => {
      for (const pair of [0, 8, -1, 1.5, Number.NaN]) {
        assert.deepStrictEqual(getPairInstants('2025-01-15', pair), {
          ok: false,
          error: TIMETABLE_VALIDATION_ERROR.INVALID_PAIR_NUMBER,
        });
      }
    });

    test('rejects malformed and non-existent dates', () => {
      for (const date of [
        '2026-02-30',
        '2026-13-01',
        '2026-2-03',
        '03.02.2026',
        '2026-02-03T00:00:00Z',
        '',
      ]) {
        assert.deepStrictEqual(getPairInstants(date, 1), {
          ok: false,
          error: TIMETABLE_VALIDATION_ERROR.INVALID_DATE,
        });
      }
    });
  });

  describe('getExamInstants', () => {
    test('an exam on pairs 1 and 2 is one event from 08:30 to 11:30', () => {
      assert.deepStrictEqual(toIsoRange(getExamInstants('2025-01-15', 1)), [
        '2025-01-15T06:30:00.000Z',
        '2025-01-15T09:30:00.000Z',
      ]);
    });

    test('the last allowed start is pair 6, ending at 20:00', () => {
      assert.deepStrictEqual(toIsoRange(getExamInstants('2025-06-16', 6)), [
        '2025-06-16T14:00:00.000Z',
        '2025-06-16T17:00:00.000Z',
      ]);
    });

    test('rejects a start pair without a following pair and invalid pairs', () => {
      for (const startPair of [7, 0, 8, 1.5, Number.NaN]) {
        assert.deepStrictEqual(getExamInstants('2025-01-15', startPair), {
          ok: false,
          error: TIMETABLE_VALIDATION_ERROR.INVALID_EXAM_START_PAIR,
        });
      }
    });

    test('rejects an invalid date', () => {
      assert.deepStrictEqual(getExamInstants('2026-02-30', 1), {
        ok: false,
        error: TIMETABLE_VALIDATION_ERROR.INVALID_DATE,
      });
    });
  });

  describe('expandSlotOccurrences', () => {
    const WEEKS = 16;
    const weeklyCounts = Array<number>(WEEKS).fill(1);
    const calendar: SemesterCalendarConfig = {
      startDate: '2026-09-07',
      teachingWeeks: WEEKS,
      excludedDates: [],
      makeupSaturdays: [],
    };
    const expand = (overrides: Partial<ExpandSlotParams> = {}): ExpandSlotResult =>
      expandSlotOccurrences({
        weekday: TIMETABLE_WEEKDAY.WEDNESDAY,
        pair: 2,
        weeklyCounts,
        calendar,
        ...overrides,
      });
    const expectError = (result: ExpandSlotResult, error: TimetableValidationError): void => {
      assert.deepStrictEqual(result, { ok: false, error });
    };

    test('a weekly Wednesday slot yields one occurrence per week', () => {
      const result = expand();

      assert.ok(result.ok);
      assert.strictEqual(result.occurrences.length, WEEKS);
      assert.deepStrictEqual(result.occurrences[0], { date: '2026-09-09', weekIndex: 0, pair: 2 });
      assert.strictEqual(result.occurrences[15].date, '2026-12-23');
      assert.deepStrictEqual(result.skipped, []);
    });

    test('a midweek start counts teaching weeks from the start date', () => {
      const result = expand({ calendar: { ...calendar, startDate: '2026-09-10' } });

      assert.ok(result.ok);
      assert.strictEqual(result.occurrences.length, WEEKS);
      assert.deepStrictEqual(result.occurrences[0], { date: '2026-09-16', weekIndex: 0, pair: 2 });
      assert.strictEqual(result.occurrences.at(-1)?.date, '2026-12-30');
      assert.deepStrictEqual(result.skipped, []);
    });

    test('an excluded holiday is skipped and reported', () => {
      const result = expand({ calendar: { ...calendar, excludedDates: ['2026-10-14'] } });

      assert.ok(result.ok);
      assert.strictEqual(result.occurrences.length, WEEKS - 1);
      assert.deepStrictEqual(result.skipped, [
        { date: '2026-10-14', weekIndex: 5, pair: 2, reason: 'EXCLUDED_DATE' },
      ]);
    });

    test('a makeup Saturday is an additional occurrence, not a replacement', () => {
      const result = expand({
        weekday: TIMETABLE_WEEKDAY.MONDAY,
        calendar: {
          ...calendar,
          makeupSaturdays: [{ date: '2026-09-19', followsWeekday: TIMETABLE_WEEKDAY.MONDAY }],
        },
      });

      assert.ok(result.ok);
      assert.strictEqual(result.occurrences.length, WEEKS + 1);
      assert.deepStrictEqual(
        result.occurrences.slice(1, 3).map(({ date }) => date),
        ['2026-09-14', '2026-09-19'],
      );
      assert.deepStrictEqual(result.occurrences[2], {
        date: '2026-09-19',
        weekIndex: 1,
        pair: 2,
        isMakeup: true,
        originalWeekday: TIMETABLE_WEEKDAY.MONDAY,
      });
      assert.deepStrictEqual(result.skipped, []);
    });

    test('a makeup Saturday compensates a cancelled holiday Monday', () => {
      const result = expand({
        weekday: TIMETABLE_WEEKDAY.MONDAY,
        calendar: {
          ...calendar,
          excludedDates: ['2026-09-14'],
          makeupSaturdays: [{ date: '2026-10-03', followsWeekday: TIMETABLE_WEEKDAY.MONDAY }],
        },
      });

      assert.ok(result.ok);
      assert.strictEqual(result.occurrences.length, WEEKS);
      assert.deepStrictEqual(result.skipped, [
        {
          date: '2026-09-14',
          weekIndex: 1,
          pair: 2,
          reason: TIMETABLE_SKIP_REASON.EXCLUDED_DATE,
        },
      ]);
      assert.strictEqual(result.occurrences.filter(({ isMakeup }) => isMakeup).length, 1);
    });

    test('makeup Saturdays make up weeks lost to a shortened 14-week semester', () => {
      const result = expand({
        weekday: TIMETABLE_WEEKDAY.MONDAY,
        weeklyCounts: Array.from({ length: 14 }, () => 1),
        calendar: {
          ...calendar,
          teachingWeeks: 14,
          makeupSaturdays: [
            { date: '2026-10-03', followsWeekday: TIMETABLE_WEEKDAY.MONDAY },
            { date: '2026-10-10', followsWeekday: TIMETABLE_WEEKDAY.MONDAY },
          ],
        },
      });

      assert.ok(result.ok);
      assert.strictEqual(result.occurrences.length, WEEKS);
    });

    test('reports excluded regular and makeup dates', () => {
      const result = expand({
        weekday: TIMETABLE_WEEKDAY.MONDAY,
        calendar: {
          ...calendar,
          startDate: '2026-09-10',
          excludedDates: ['2026-09-14', '2026-10-03'],
          makeupSaturdays: [{ date: '2026-10-03', followsWeekday: TIMETABLE_WEEKDAY.MONDAY }],
        },
      });

      assert.ok(result.ok);
      assert.deepStrictEqual(
        result.skipped.map(({ date, reason }) => [date, reason]),
        [
          ['2026-09-14', TIMETABLE_SKIP_REASON.EXCLUDED_DATE],
          ['2026-10-03', TIMETABLE_SKIP_REASON.EXCLUDED_DATE],
        ],
      );
    });

    test('a makeup Saturday for another weekday does not affect this slot', () => {
      const result = expand({
        calendar: {
          ...calendar,
          makeupSaturdays: [{ date: '2026-09-19', followsWeekday: TIMETABLE_WEEKDAY.MONDAY }],
        },
      });

      assert.ok(result.ok);
      assert.strictEqual(result.occurrences.length, WEEKS);
      assert.ok(result.occurrences.every(({ isMakeup }) => isMakeup === undefined));
    });

    test('an excluded makeup Saturday is reported as skipped', () => {
      const result = expand({
        weekday: TIMETABLE_WEEKDAY.MONDAY,
        calendar: {
          ...calendar,
          excludedDates: ['2026-09-19'],
          makeupSaturdays: [{ date: '2026-09-19', followsWeekday: TIMETABLE_WEEKDAY.MONDAY }],
        },
      });

      assert.ok(result.ok);
      assert.strictEqual(result.occurrences.length, WEEKS);
      assert.deepStrictEqual(
        result.skipped.map(({ date, reason }) => [date, reason]),
        [['2026-09-19', TIMETABLE_SKIP_REASON.EXCLUDED_DATE]],
      );
    });

    test('a Saturday-only discipline occurs on Saturdays only', () => {
      const result = expand({ weekday: TIMETABLE_WEEKDAY.SATURDAY, isSaturdayOnly: true });

      assert.ok(result.ok);
      assert.strictEqual(result.occurrences.length, WEEKS);
      assert.strictEqual(result.occurrences[0].date, '2026-09-12');
      assert.ok(result.occurrences.every(({ date }) => new Date(date).getUTCDay() === 6));
    });

    test('rejects a weekday slot flagged Saturday-only and a Saturday slot not flagged', () => {
      expectError(
        expand({ weekday: TIMETABLE_WEEKDAY.MONDAY, isSaturdayOnly: true }),
        TIMETABLE_VALIDATION_ERROR.SATURDAY_DISCIPLINE_MISMATCH,
      );
      expectError(
        expand({ weekday: TIMETABLE_WEEKDAY.SATURDAY }),
        TIMETABLE_VALIDATION_ERROR.SATURDAY_DISCIPLINE_MISMATCH,
      );
    });

    test('an alternating slot occurs only in parity weeks', () => {
      const counts = getWeeklyPairCounts({ pairs: 8, weeks: WEEKS });

      assert.ok(counts.ok);

      const result = expand({ weeklyCounts: counts.counts });

      assert.ok(result.ok);
      assert.deepStrictEqual(
        result.occurrences.map(({ weekIndex }) => weekIndex),
        [0, 2, 4, 6, 8, 10, 12, 14],
      );
      assert.deepStrictEqual(result.skipped, []);
    });

    test('rejects an invalid weekday', () => {
      for (const weekday of [0, 7, 1.5, Number.NaN]) {
        expectError(expand({ weekday }), TIMETABLE_VALIDATION_ERROR.INVALID_WEEKDAY);
      }
    });

    test('rejects an invalid pair number', () => {
      expectError(expand({ pair: 8 }), TIMETABLE_VALIDATION_ERROR.INVALID_PAIR_NUMBER);
    });

    test('rejects invalid dates in the calendar', () => {
      expectError(
        expand({ calendar: { ...calendar, startDate: '2026-02-30' } }),
        TIMETABLE_VALIDATION_ERROR.INVALID_DATE,
      );
      expectError(
        expand({ calendar: { ...calendar, excludedDates: ['not-a-date'] } }),
        TIMETABLE_VALIDATION_ERROR.INVALID_DATE,
      );
    });

    test('rejects malformed semester config', () => {
      expectError(
        expand({ weeklyCounts: [1, 1] }),
        TIMETABLE_VALIDATION_ERROR.INVALID_SEMESTER_CONFIG,
      );
      expectError(
        expand({ calendar: { ...calendar, teachingWeeks: 0 }, weeklyCounts: [] }),
        TIMETABLE_VALIDATION_ERROR.INVALID_SEMESTER_CONFIG,
      );
      expectError(
        expand({ weeklyCounts: Array<number>(WEEKS).fill(-1) }),
        TIMETABLE_VALIDATION_ERROR.INVALID_SEMESTER_CONFIG,
      );
    });

    test('rejects malformed makeup Saturdays', () => {
      const makeup = (date: string, followsWeekday: number): SemesterCalendarConfig => ({
        ...calendar,
        makeupSaturdays: [{ date, followsWeekday }],
      });

      expectError(
        expand({ calendar: makeup('2026-09-18', 1) }),
        TIMETABLE_VALIDATION_ERROR.INVALID_MAKEUP_SATURDAY,
      );
      expectError(
        expand({ calendar: makeup('2027-09-18', 1) }),
        TIMETABLE_VALIDATION_ERROR.INVALID_MAKEUP_SATURDAY,
      );
    });

    test('rejects followsWeekday outside Monday..Friday', () => {
      for (const followsWeekday of [0, 6, 7, 1.5, Number.NaN]) {
        expectError(
          expand({
            calendar: { ...calendar, makeupSaturdays: [{ date: '2026-09-19', followsWeekday }] },
          }),
          TIMETABLE_VALIDATION_ERROR.INVALID_MAKEUP_SATURDAY,
        );
      }
    });

    test('rejects duplicate makeup Saturday dates', () => {
      expectError(
        expand({
          calendar: {
            ...calendar,
            makeupSaturdays: [
              { date: '2026-09-19', followsWeekday: TIMETABLE_WEEKDAY.MONDAY },
              { date: '2026-09-19', followsWeekday: TIMETABLE_WEEKDAY.TUESDAY },
            ],
          },
        }),
        TIMETABLE_VALIDATION_ERROR.INVALID_MAKEUP_SATURDAY,
      );
    });
  });
});

const makeEvent = (overrides: Partial<ScheduledEvent> & { id: string }): ScheduledEvent => ({
  teachingAssignmentId: `assignment-${overrides.id}`,
  disciplineTitle: 'Algebra',
  teachingType: TIMETABLE_TEACHING_TYPE.PRACTICAL,
  teacherId: `teacher-${overrides.id}`,
  groupIds: ['KS11'],
  date: '2026-09-07',
  pair: 2,
  ...overrides,
});

const hardCodes = (report: ConflictReport): string[] =>
  report.hardConflicts.map(({ code }) => code);

const softCodes = (report: ConflictReport): string[] =>
  report.softPenalties.map(({ code }) => code);

describe('checkTimetableConflicts', () => {
  test('accepts an empty and a clean timetable', () => {
    assert.deepStrictEqual(checkTimetableConflicts({ events: [] }), {
      isValid: true,
      hardConflicts: [],
      softPenalties: [],
      totalPenaltyScore: 0,
    });
    assert.ok(
      checkTimetableConflicts({
        events: [makeEvent({ id: 'a' }), makeEvent({ id: 'b', groupIds: ['KS12'] })],
      }).isValid,
    );
  });

  test('reports a teacher double booking', () => {
    const report = checkTimetableConflicts({
      events: [
        makeEvent({ id: 'a', teacherId: 't1', groupIds: ['KS11'] }),
        makeEvent({ id: 'b', teacherId: 't1', groupIds: ['KS12'] }),
        makeEvent({ id: 'c', teacherId: 't1', groupIds: ['KS13'], pair: 3 }),
      ],
    });

    assert.deepStrictEqual(hardCodes(report), [TIMETABLE_CONFLICT_CODE.TEACHER_OVERLAP]);
    assert.deepStrictEqual(report.hardConflicts[0].eventIds, ['a', 'b']);
    assert.equal(report.isValid, false);
  });

  test('events without a teacher never clash on the teacher, but still clash on students', () => {
    const unassigned = (id: string, groupIds: string[]): ScheduledEvent => ({
      ...makeEvent({ id, groupIds }),
      teacherId: undefined,
    });

    assert.deepStrictEqual(
      hardCodes(
        checkTimetableConflicts({
          events: [unassigned('a', ['KS11']), unassigned('b', ['KS12'])],
        }),
      ),
      [],
    );
    assert.deepStrictEqual(
      hardCodes(
        checkTimetableConflicts({
          events: [unassigned('a', ['KS11']), unassigned('b', ['KS11'])],
        }),
      ),
      [TIMETABLE_CONFLICT_CODE.STUDENT_OVERLAP],
    );
  });

  test('detects conflict when an event is rescheduled to an occupied slot', () => {
    const originalEvent = makeEvent({
      id: 'ev-1',
      groupIds: ['KS11'],
      teacherId: 'prof-1',
      pair: 1,
    });
    const otherGroupEvent = makeEvent({
      id: 'ev-2',
      groupIds: ['KS12'],
      teacherId: 'prof-1',
      pair: 2,
    });
    const studentEvent = makeEvent({
      id: 'ev-3',
      groupIds: ['KS11'],
      teacherId: 'prof-2',
      pair: 3,
    });

    // Shifting ev-1 to pair 2 collides on teacher
    const shiftedToTeacher = { ...originalEvent, pair: 2 };

    assert.deepStrictEqual(
      hardCodes(checkTimetableConflicts({ events: [shiftedToTeacher, otherGroupEvent] })),
      [TIMETABLE_CONFLICT_CODE.TEACHER_OVERLAP],
    );

    // Shifting ev-1 to pair 3 collides on students
    const shiftedToStudents = { ...originalEvent, pair: 3 };

    assert.deepStrictEqual(
      hardCodes(checkTimetableConflicts({ events: [shiftedToStudents, studentEvent] })),
      [TIMETABLE_CONFLICT_CODE.STUDENT_OVERLAP],
    );

    // Shifting ev-1 to pair 4 has no conflict
    const shiftedToFree = { ...originalEvent, pair: 4 };

    assert.strictEqual(
      checkTimetableConflicts({ events: [shiftedToFree, otherGroupEvent, studentEvent] }).isValid,
      true,
    );
  });

  describe('student overlap', () => {
    const overlapCodes = (
      first: Partial<ScheduledEvent>,
      second: Partial<ScheduledEvent>,
    ): string[] =>
      hardCodes(
        checkTimetableConflicts({
          events: [makeEvent({ id: 'a', ...first }), makeEvent({ id: 'b', ...second })],
        }),
      );

    test('same group conflicts', () => {
      assert.deepStrictEqual(overlapCodes({}, {}), [TIMETABLE_CONFLICT_CODE.STUDENT_OVERLAP]);
    });

    test('whole group conflicts with its subgroup', () => {
      assert.deepStrictEqual(overlapCodes({ subgroupId: 'KS11-1' }, {}), [
        TIMETABLE_CONFLICT_CODE.STUDENT_OVERLAP,
      ]);
    });

    test('same subgroup conflicts', () => {
      assert.deepStrictEqual(overlapCodes({ subgroupId: 'KS11-1' }, { subgroupId: 'KS11-1' }), [
        TIMETABLE_CONFLICT_CODE.STUDENT_OVERLAP,
      ]);
    });

    test('same subgroup without groupIds detects overlap', () => {
      const report = checkTimetableConflicts({
        events: [
          makeEvent({ id: 'a', groupIds: [], subgroupId: 'KS11-1' }),
          makeEvent({ id: 'b', groupIds: [], subgroupId: 'KS11-1' }),
        ],
      });

      assert.ok(hardCodes(report).includes(TIMETABLE_CONFLICT_CODE.STUDENT_OVERLAP));
    });

    test('hasStudentIntersection handles subgroups correctly', () => {
      // (a) two events with the same defined subgroupId ALWAYS intersect
      assert.strictEqual(
        hasStudentIntersection(
          { groupIds: [], subgroupId: 'KS11-1' },
          { groupIds: [], subgroupId: 'KS11-1' },
        ),
        true,
      );

      // (b) different subgroups of the SAME group still do not intersect
      assert.strictEqual(
        hasStudentIntersection(
          { groupIds: ['KS11'], subgroupId: 'KS11-1' },
          { groupIds: ['KS11'], subgroupId: 'KS11-2' },
        ),
        false,
      );

      // whole group vs its subgroup still intersects
      assert.strictEqual(
        hasStudentIntersection(
          { groupIds: ['KS11'] },
          { groupIds: ['KS11'], subgroupId: 'KS11-1' },
        ),
        true,
      );
    });

    test('different subgroups of one group are allowed', () => {
      assert.deepStrictEqual(overlapCodes({ subgroupId: 'KS11-1' }, { subgroupId: 'KS11-2' }), []);
    });

    test('stream conflicts with each of its groups and their subgroups', () => {
      const stream = { groupIds: ['KS11', 'KS12'], streamId: 'Stream1' };

      assert.deepStrictEqual(overlapCodes(stream, { groupIds: ['KS12'] }), [
        TIMETABLE_CONFLICT_CODE.STUDENT_OVERLAP,
      ]);
      assert.deepStrictEqual(overlapCodes(stream, { groupIds: ['KS11'], subgroupId: 'KS11-2' }), [
        TIMETABLE_CONFLICT_CODE.STUDENT_OVERLAP,
      ]);
      assert.deepStrictEqual(overlapCodes(stream, { groupIds: ['KS13'] }), []);
    });

    test('distinct occurrences of the same stream assignment still conflict when overlapping', () => {
      const streamOccurrence = {
        groupIds: ['KS11', 'KS12'],
        streamId: 'Stream1',
        teachingAssignmentId: 'assign-stream',
      };

      assert.deepStrictEqual(overlapCodes(streamOccurrence, streamOccurrence), [
        TIMETABLE_CONFLICT_CODE.STUDENT_OVERLAP,
      ]);
    });

    test('explicit student sets decide the intersection', () => {
      assert.deepStrictEqual(overlapCodes({ studentIds: ['s1'] }, { studentIds: ['s2'] }), []);
      assert.deepStrictEqual(overlapCodes({ studentIds: ['s1'] }, { studentIds: ['s1', 's2'] }), [
        TIMETABLE_CONFLICT_CODE.STUDENT_OVERLAP,
      ]);
    });

    test('partially overlapping pair ranges conflict, other dates do not', () => {
      const exam = { teachingType: TIMETABLE_TEACHING_TYPE.EXAM, pair: 2 };

      assert.deepStrictEqual(overlapCodes(exam, { pair: 3 }), [
        TIMETABLE_CONFLICT_CODE.EXAM_STUDENT_OVERLAP,
      ]);
      assert.deepStrictEqual(overlapCodes(exam, { pair: 4 }), []);
      assert.deepStrictEqual(overlapCodes({}, { date: '2026-09-08' }), []);
    });
  });

  test('exam teacher overlap uses the exam code', () => {
    const report = checkTimetableConflicts({
      events: [
        makeEvent({ id: 'a', teachingType: TIMETABLE_TEACHING_TYPE.EXAM, teacherId: 't1' }),
        makeEvent({ id: 'b', teacherId: 't1', groupIds: ['KS12'], pair: 3 }),
      ],
    });

    assert.deepStrictEqual(hardCodes(report), [TIMETABLE_CONFLICT_CODE.EXAM_TEACHER_OVERLAP]);
  });

  test('only confirmed unavailability is a hard conflict', () => {
    const events = [makeEvent({ id: 'a', teacherId: 't1' })];
    const entry = { teacherId: 't1', date: '2026-09-07', pair: 2 };

    assert.deepStrictEqual(
      hardCodes(
        checkTimetableConflicts({ events, unavailability: [{ ...entry, isConfirmed: true }] }),
      ),
      [TIMETABLE_CONFLICT_CODE.CONFIRMED_UNAVAILABILITY],
    );
    assert.ok(
      checkTimetableConflicts({ events, unavailability: [{ ...entry, isConfirmed: false }] })
        .isValid,
    );
    assert.ok(
      checkTimetableConflicts({
        events,
        unavailability: [{ ...entry, pair: 3, isConfirmed: true }],
      }).isValid,
    );
  });

  test('pairs 6 and 7 need dean authorization', () => {
    for (const pair of [6, 7]) {
      assert.deepStrictEqual(
        hardCodes(checkTimetableConflicts({ events: [makeEvent({ id: 'a', pair })] })),
        [TIMETABLE_CONFLICT_CODE.UNAUTHORIZED_LATE_SLOT],
      );
      assert.ok(
        checkTimetableConflicts({
          events: [makeEvent({ id: 'a', pair, hasLateSlotAuthorization: true })],
        }).isValid,
      );
    }
  });

  describe('Saturday restriction', () => {
    const saturday = '2026-09-12';

    test('Saturday-only class is valid on Saturday and invalid on a weekday', () => {
      assert.ok(
        checkTimetableConflicts({
          events: [makeEvent({ id: 'a', date: saturday, isSaturdayOnly: true })],
        }).isValid,
      );
      assert.deepStrictEqual(
        hardCodes(
          checkTimetableConflicts({ events: [makeEvent({ id: 'a', isSaturdayOnly: true })] }),
        ),
        [TIMETABLE_CONFLICT_CODE.SATURDAY_RESTRICTION_VIOLATION],
      );
    });

    test('weekday class on Saturday needs an explicit makeup Saturday', () => {
      assert.deepStrictEqual(
        hardCodes(checkTimetableConflicts({ events: [makeEvent({ id: 'a', date: saturday })] })),
        [TIMETABLE_CONFLICT_CODE.SATURDAY_RESTRICTION_VIOLATION],
      );
      assert.ok(
        checkTimetableConflicts({
          events: [makeEvent({ id: 'a', date: saturday, isMakeupSaturday: true })],
        }).isValid,
      );
    });

    test('exam on Saturday is a hard violation (SATURDAY_RESTRICTION_VIOLATION)', () => {
      assert.deepStrictEqual(
        hardCodes(
          checkTimetableConflicts({
            events: [
              makeEvent({
                id: 'exam-sat',
                date: saturday,
                teachingType: TIMETABLE_TEACHING_TYPE.EXAM,
                pair: 1,
              }),
            ],
          }),
        ),
        [TIMETABLE_CONFLICT_CODE.SATURDAY_RESTRICTION_VIOLATION],
      );
    });
  });

  describe('exams', () => {
    const exam = (
      id: string,
      date: string,
      overrides: Partial<ScheduledEvent> = {},
    ): ScheduledEvent =>
      makeEvent({ id, date, teachingType: TIMETABLE_TEACHING_TYPE.EXAM, ...overrides });

    test('Monday and Tuesday exams of one group violate the interval', () => {
      const report = checkTimetableConflicts({
        events: [exam('a', '2026-09-07'), exam('b', '2026-09-08')],
      });

      assert.deepStrictEqual(hardCodes(report), [TIMETABLE_CONFLICT_CODE.EXAM_INTERVAL_VIOLATION]);
    });

    test('Monday and Wednesday exams are valid', () => {
      assert.ok(
        checkTimetableConflicts({ events: [exam('a', '2026-09-07'), exam('b', '2026-09-09')] })
          .isValid,
      );
    });

    test('exams of different groups are independent', () => {
      assert.ok(
        checkTimetableConflicts({
          events: [exam('a', '2026-09-07'), exam('b', '2026-09-08', { groupIds: ['KS12'] })],
        }).isValid,
      );
    });

    test('exam interval is checked per stream group', () => {
      const report = checkTimetableConflicts({
        events: [
          exam('a', '2026-09-07', { groupIds: ['KS11', 'KS12'], streamId: 'Stream1' }),
          exam('b', '2026-09-08', { groupIds: ['KS12'] }),
        ],
      });

      assert.deepStrictEqual(hardCodes(report), [TIMETABLE_CONFLICT_CODE.EXAM_INTERVAL_VIOLATION]);
    });

    test('exam must span two pairs and fit the day', () => {
      assert.deepStrictEqual(
        hardCodes(checkTimetableConflicts({ events: [exam('a', '2026-09-07', { pairSpan: 1 })] })),
        [TIMETABLE_CONFLICT_CODE.INVALID_EVENT_SLOT],
      );
      assert.deepStrictEqual(
        hardCodes(checkTimetableConflicts({ events: [exam('a', '2026-09-07', { pair: 7 })] })),
        [TIMETABLE_CONFLICT_CODE.INVALID_EVENT_SLOT],
      );
    });

    test('exam ending on pair 6 needs late authorization', () => {
      assert.deepStrictEqual(
        hardCodes(checkTimetableConflicts({ events: [exam('a', '2026-09-07', { pair: 5 })] })),
        [TIMETABLE_CONFLICT_CODE.UNAUTHORIZED_LATE_SLOT],
      );
    });
  });

  test('rejects invalid date and pair', () => {
    const report = checkTimetableConflicts({
      events: [makeEvent({ id: 'a', date: '2026-02-30' }), makeEvent({ id: 'b', pair: 8 })],
    });

    assert.deepStrictEqual(hardCodes(report), [
      TIMETABLE_CONFLICT_CODE.INVALID_EVENT_SLOT,
      TIMETABLE_CONFLICT_CODE.INVALID_EVENT_SLOT,
    ]);
  });

  test('rejects event with subgroupId but empty groupIds as MISSING_PARTICIPANTS', () => {
    const report = checkTimetableConflicts({
      events: [makeEvent({ id: 'a', subgroupId: 'KS11-1', groupIds: [] })],
    });

    assert.ok(hardCodes(report).includes(TIMETABLE_CONFLICT_CODE.MISSING_PARTICIPANTS));
  });

  test('rejects event with no participants at all as MISSING_PARTICIPANTS', () => {
    const report = checkTimetableConflicts({
      events: [makeEvent({ id: 'a', groupIds: [], studentIds: undefined, streamId: undefined })],
    });

    assert.ok(hardCodes(report).includes(TIMETABLE_CONFLICT_CODE.MISSING_PARTICIPANTS));
  });

  describe('soft penalties', () => {
    test('does not combine unrelated lessons into an unassigned teacher workload', () => {
      const events = Array.from({ length: 6 }, (_, index) =>
        makeEvent({
          id: `unassigned-${index}`,
          pair: index + 1,
          teacherId: undefined,
          groupIds: [`group-${index}`],
          teachingType: TIMETABLE_TEACHING_TYPE.LECTURE,
          hasLateSlotAuthorization: true,
        }),
      );
      const report = checkTimetableConflicts({ events });

      assert.ok(report.isValid);
      assert.ok(
        !report.softPenalties.some(
          (penalty) => penalty.code === TIMETABLE_SOFT_PENALTY_CODE.EXCESSIVE_DAILY_LOAD,
        ),
      );
    });

    const lecture = (id: string, date: string, pair = 1): ScheduledEvent =>
      makeEvent({
        id,
        date,
        pair,
        teachingType: TIMETABLE_TEACHING_TYPE.LECTURE,
        groupIds: ['KS11', 'KS12'],
      });

    test('practice before lecture is penalized, lecture first is not', () => {
      const penalized = checkTimetableConflicts({
        events: [makeEvent({ id: 'p', date: '2026-09-07' }), lecture('l', '2026-09-09')],
      });

      assert.ok(penalized.isValid);
      assert.deepStrictEqual(softCodes(penalized), [
        TIMETABLE_SOFT_PENALTY_CODE.PRACTICE_BEFORE_LECTURE,
      ]);
      assert.equal(penalized.totalPenaltyScore, 20);
      assert.deepStrictEqual(
        softCodes(
          checkTimetableConflicts({
            events: [lecture('l', '2026-09-07'), makeEvent({ id: 'p', date: '2026-09-09' })],
          }),
        ),
        [],
      );
    });

    test('practice on the same day after the lecture is fine, before it is not', () => {
      const lectureEvent = lecture('l', '2026-09-07', 2);

      assert.deepStrictEqual(
        softCodes(
          checkTimetableConflicts({
            events: [lectureEvent, makeEvent({ id: 'p', pair: 3, groupIds: ['KS11'] })],
          }),
        ),
        [],
      );
      assert.deepStrictEqual(
        softCodes(
          checkTimetableConflicts({
            events: [lectureEvent, makeEvent({ id: 'p', pair: 1, groupIds: ['KS11'] })],
          }),
        ),
        [TIMETABLE_SOFT_PENALTY_CODE.PRACTICE_BEFORE_LECTURE],
      );
    });

    test('one Friday lecture permits multiple practical classes in subsequent weeks', () => {
      const report = checkTimetableConflicts({
        events: [
          lecture('l', '2026-09-11'),
          makeEvent({ id: 'p1', date: '2026-09-14' }),
          makeEvent({ id: 'p2', date: '2026-09-15' }),
          makeEvent({ id: 'p3', date: '2026-09-21' }),
        ],
      });

      assert.ok(report.isValid);
      assert.deepStrictEqual(softCodes(report), []);
    });

    test('practice of another discipline is ignored', () => {
      assert.deepStrictEqual(
        softCodes(
          checkTimetableConflicts({
            events: [
              makeEvent({ id: 'p', disciplineTitle: 'Physics' }),
              lecture('l', '2026-09-09'),
            ],
          }),
        ),
        [],
      );
    });

    test('five pairs a day is penalized for the group and each teacher', () => {
      const events = [1, 2, 3, 4, 5].map((pair) =>
        makeEvent({ id: `e${pair}`, pair, teacherId: 't1', hasLateSlotAuthorization: true }),
      );
      const report = checkTimetableConflicts({
        events: events.map((event, index) => ({ ...event, groupIds: [`G${index}`] })),
      });
      const loaded = checkTimetableConflicts({
        events: events.map((event) => ({ ...event, teacherId: `t${event.pair}` })),
      });

      assert.deepStrictEqual(softCodes(report), [TIMETABLE_SOFT_PENALTY_CODE.EXCESSIVE_DAILY_LOAD]);
      assert.deepStrictEqual(softCodes(loaded), [TIMETABLE_SOFT_PENALTY_CODE.EXCESSIVE_DAILY_LOAD]);
      assert.equal(loaded.totalPenaltyScore, 10);
    });

    test('four pairs a day is not penalized', () => {
      const events = [1, 2, 3, 4].map((pair) => makeEvent({ id: `e${pair}`, pair }));

      assert.deepStrictEqual(softCodes(checkTimetableConflicts({ events })), []);
    });

    test('windows between pairs are penalized per free pair', () => {
      const report = checkTimetableConflicts({
        events: [makeEvent({ id: 'a', pair: 1 }), makeEvent({ id: 'b', pair: 4 })],
      });

      assert.deepStrictEqual(softCodes(report), [TIMETABLE_SOFT_PENALTY_CODE.SCHEDULE_WINDOW]);
      assert.equal(report.totalPenaltyScore, 10);
    });

    test('late Saturday-only slot is penalized', () => {
      const saturday = (pair: number): ScheduledEvent =>
        makeEvent({ id: 'a', date: '2026-09-12', pair, isSaturdayOnly: true });

      assert.deepStrictEqual(softCodes(checkTimetableConflicts({ events: [saturday(3)] })), []);
      assert.deepStrictEqual(softCodes(checkTimetableConflicts({ events: [saturday(4)] })), [
        TIMETABLE_SOFT_PENALTY_CODE.LATE_SATURDAY_SLOT,
      ]);
    });

    test('tracks daily load and schedule windows per subgroup without false cross-subgroup penalties', () => {
      const report = checkTimetableConflicts({
        events: [
          makeEvent({ id: 's1', subgroupId: 'KS11-1', pair: 1 }),
          makeEvent({ id: 's2', subgroupId: 'KS11-2', pair: 4 }),
        ],
      });

      assert.ok(report.isValid);
      assert.deepStrictEqual(softCodes(report), []);

      const wholeAndSub = checkTimetableConflicts({
        events: [
          makeEvent({ id: 'whole', pair: 1 }),
          makeEvent({ id: 'sub1', subgroupId: 'KS11-1', pair: 4 }),
        ],
      });

      assert.deepStrictEqual(softCodes(wholeAndSub), [TIMETABLE_SOFT_PENALTY_CODE.SCHEDULE_WINDOW]);
    });
  });

  describe('regression fixes', () => {
    test('rejects duplicate event IDs even for stream events', () => {
      const duplicate = makeEvent({
        id: 'dup-stream-1',
        teachingAssignmentId: 'assign-stream',
        groupIds: ['KS11', 'KS12'],
        streamId: 'Stream1',
      });
      const report = checkTimetableConflicts({ events: [duplicate, { ...duplicate }] });

      assert.strictEqual(report.isValid, false);
      assert.ok(hardCodes(report).includes(TIMETABLE_CONFLICT_CODE.INVALID_EVENT_SLOT));
    });

    test('falls back to groupIds/streamId when both events have empty studentIds', () => {
      assert.strictEqual(
        hasStudentIntersection(
          { groupIds: ['KS11'], studentIds: [] },
          { groupIds: ['KS11'], studentIds: [] },
        ),
        true,
      );
      assert.strictEqual(
        hasStudentIntersection(
          { groupIds: [], streamId: 'S1', studentIds: [] },
          { groupIds: [], streamId: 'S1', studentIds: [] },
        ),
        true,
      );
    });

    test('checks exam intervals per subgroup, studentIds, and streamId', () => {
      const disjointSubgroups = checkTimetableConflicts({
        events: [
          makeEvent({
            id: 'ex-1',
            date: '2026-09-07',
            teachingType: TIMETABLE_TEACHING_TYPE.EXAM,
            subgroupId: 'KS11-1',
          }),
          makeEvent({
            id: 'ex-2',
            date: '2026-09-08',
            teachingType: TIMETABLE_TEACHING_TYPE.EXAM,
            subgroupId: 'KS11-2',
          }),
        ],
      });

      assert.strictEqual(disjointSubgroups.isValid, true);

      const wholeAndSubgroup = checkTimetableConflicts({
        events: [
          makeEvent({
            id: 'ex-w',
            date: '2026-09-07',
            teachingType: TIMETABLE_TEACHING_TYPE.EXAM,
          }),
          makeEvent({
            id: 'ex-s',
            date: '2026-09-08',
            teachingType: TIMETABLE_TEACHING_TYPE.EXAM,
            subgroupId: 'KS11-1',
          }),
        ],
      });

      assert.deepStrictEqual(hardCodes(wholeAndSubgroup), [
        TIMETABLE_CONFLICT_CODE.EXAM_INTERVAL_VIOLATION,
      ]);

      const studentOnly = checkTimetableConflicts({
        events: [
          makeEvent({
            id: 'ex-st1',
            date: '2026-09-07',
            teachingType: TIMETABLE_TEACHING_TYPE.EXAM,
            groupIds: [],
            studentIds: ['s1'],
          }),
          makeEvent({
            id: 'ex-st2',
            date: '2026-09-08',
            teachingType: TIMETABLE_TEACHING_TYPE.EXAM,
            groupIds: [],
            studentIds: ['s1'],
          }),
        ],
      });

      assert.deepStrictEqual(hardCodes(studentOnly), [
        TIMETABLE_CONFLICT_CODE.EXAM_INTERVAL_VIOLATION,
      ]);

      const streamOnly = checkTimetableConflicts({
        events: [
          makeEvent({
            id: 'ex-str1',
            date: '2026-09-07',
            teachingType: TIMETABLE_TEACHING_TYPE.EXAM,
            groupIds: [],
            streamId: 'Stream1',
          }),
          makeEvent({
            id: 'ex-str2',
            date: '2026-09-08',
            teachingType: TIMETABLE_TEACHING_TYPE.EXAM,
            groupIds: [],
            streamId: 'Stream1',
          }),
        ],
      });

      assert.deepStrictEqual(hardCodes(streamOnly), [
        TIMETABLE_CONFLICT_CODE.EXAM_INTERVAL_VIOLATION,
      ]);
    });

    test('validates consecutive academic years and builds clean ScheduledEvents', () => {
      assert.strictEqual(isValidAcademicYear('2025/2026'), true);
      assert.strictEqual(isValidAcademicYear('2026/2020'), false);
      assert.strictEqual(isValidAcademicYear('2025/2025'), false);
      assert.strictEqual(isValidAcademicYear('2025-2026'), false);

      const event = createScheduledEvent({
        demand: {
          id: 'assign-1',
          disciplineTitle: 'Calculus',
          teachingType: TIMETABLE_TEACHING_TYPE.LECTURE,
          groupIds: ['KS11'],
          academicHours: 32,
          parity: TIMETABLE_WEEK_PARITY.NUMERATOR,
          order: TIMETABLE_PHASE_ORDER.WEEKLY_FIRST,
          studySemester: 5,
        },
        date: '2026-09-09',
        pair: 1,
      });

      assert.strictEqual(event.studySemester, 5);
      assert.strictEqual('academicHours' in event, false);
      assert.strictEqual('parity' in event, false);
      assert.strictEqual('order' in event, false);
    });

    test('enforces MAX_PAIRS_PER_SATURDAY (5 pairs) per group, subgroup, and teacher', () => {
      const makeSaturdayPair = (
        pair: number,
        overrides: Partial<ScheduledEvent> = {},
      ): ScheduledEvent =>
        makeEvent({
          id: `sat-${pair}-${overrides.subgroupId ?? 'group'}`,
          date: '2026-09-12',
          pair,
          isMakeupSaturday: true,
          hasLateSlotAuthorization: pair >= 6,
          ...overrides,
        });

      const fivePairsReport = checkTimetableConflicts({
        events: [1, 2, 3, 4, 5].map((pair) => makeSaturdayPair(pair)),
      });

      assert.strictEqual(fivePairsReport.isValid, true);
      assert.deepStrictEqual(hardCodes(fivePairsReport), []);

      const sixPairsReport = checkTimetableConflicts({
        events: [1, 2, 3, 4, 5, 6].map((pair) =>
          makeSaturdayPair(pair, { teacherId: `t-${pair}` }),
        ),
      });

      assert.strictEqual(sixPairsReport.isValid, false);
      assert.deepStrictEqual(hardCodes(sixPairsReport), [
        TIMETABLE_CONFLICT_CODE.SATURDAY_CAPACITY_EXCEEDED,
      ]);

      const disjointSubgroupsReport = checkTimetableConflicts({
        events: [
          ...[1, 2, 3].map((pair) =>
            makeSaturdayPair(pair, { subgroupId: 'KS11-1', teacherId: `t1-${pair}` }),
          ),
          ...[4, 5, 6].map((pair) =>
            makeSaturdayPair(pair, { subgroupId: 'KS11-2', teacherId: `t2-${pair}` }),
          ),
        ],
      });

      assert.strictEqual(disjointSubgroupsReport.isValid, true);
      assert.deepStrictEqual(hardCodes(disjointSubgroupsReport), []);

      const allFixedEvents = [1, 2, 3, 4, 5, 6].map((pair) =>
        makeSaturdayPair(pair, { teacherId: `t-${pair}` }),
      );
      const fixedOnlyReport = checkTimetableConflicts({
        events: allFixedEvents,
        fixedEventIds: new Set(allFixedEvents.map(({ id }) => id)),
      });

      assert.strictEqual(fixedOnlyReport.isValid, true);

      const oneNonFixedReport = checkTimetableConflicts({
        events: allFixedEvents,
        fixedEventIds: new Set(allFixedEvents.slice(0, 5).map(({ id }) => id)),
      });

      assert.deepStrictEqual(hardCodes(oneNonFixedReport), [
        TIMETABLE_CONFLICT_CODE.SATURDAY_CAPACITY_EXCEEDED,
      ]);
    });
  });
});
