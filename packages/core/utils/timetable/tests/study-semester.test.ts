import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { TIMETABLE_WEEKDAY } from '../../../constants/timetable.ts';
import { getSemesterOfYear, isReservedSlot } from '../study-semester.ts';

const WEDNESDAY_PAIR_THREE = {
  weekday: TIMETABLE_WEEKDAY.WEDNESDAY,
  firstPair: 3,
  lastPair: 3,
};

describe('study semester rules', () => {
  test('reserves Wednesday pair 3 only in semesters 4 to 6', () => {
    for (const studySemester of [4, 5, 6]) {
      assert.equal(isReservedSlot({ studySemester, ...WEDNESDAY_PAIR_THREE }), true);
    }

    for (const studySemester of [undefined, 1, 3, 7, 8]) {
      assert.equal(isReservedSlot({ studySemester, ...WEDNESDAY_PAIR_THREE }), false);
    }
  });

  test('reserves only that weekday and pair, including a span that covers it', () => {
    const base = { studySemester: 4, ...WEDNESDAY_PAIR_THREE };

    assert.equal(isReservedSlot({ ...base, weekday: TIMETABLE_WEEKDAY.THURSDAY }), false);
    assert.equal(isReservedSlot({ ...base, firstPair: 4, lastPair: 4 }), false);
    assert.equal(isReservedSlot({ ...base, firstPair: 2, lastPair: 3 }), true);
  });

  test('derives the semester of the year from the study semester', () => {
    assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 8].map(getSemesterOfYear), [1, 2, 1, 2, 1, 2, 1, 2]);
  });

  test('throws RangeError for non-positive or non-integer study semester', () => {
    for (const invalid of [0, -1, -2, 1.5, Number.NaN]) {
      assert.throws(() => getSemesterOfYear(invalid), RangeError);
    }
  });
});
