import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  MAX_PAIRS_PER_SATURDAY,
  TIMETABLE_CONFLICT_CODE,
  TIMETABLE_TEACHING_TYPE,
  TIMETABLE_WEEKDAY,
} from '../../constants/timetable.ts';
import type {
  ScheduledEvent,
  SemesterCalendarConfig,
  TeachingDemand,
} from '../../types/timetable.ts';
import { getSemesterOfYear, isReservedSlot } from '../study-semester.ts';
import {
  compactAutomaticSaturdays,
  generateCompactTimetableCandidates,
} from '../timetable-compaction.ts';
import { checkTimetableConflicts } from '../timetable-conflicts.ts';
import { generateTimetableCandidates } from '../timetable-solver.ts';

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

const calendar: SemesterCalendarConfig = {
  startDate: '2026-09-07',
  teachingWeeks: 16,
  excludedDates: [],
  makeupSaturdays: [],
};

const lecture = (index: number, studySemester?: number): TeachingDemand => ({
  id: `row-${index}`,
  disciplineTitle: `Course ${index}`,
  teachingType: TIMETABLE_TEACHING_TYPE.LECTURE,
  teacherId: `teacher-${index}`,
  groupIds: ['group'],
  academicHours: 32,
  studySemester,
});

describe('reserved elective slot', () => {
  const demands = (studySemester?: number): TeachingDemand[] =>
    Array.from({ length: 22 }, (_, index) => lecture(index, studySemester));
  const usesReservedSlot = (events: ScheduledEvent[]): boolean =>
    events.some(
      (event) => new Date(`${event.date}T00:00:00Z`).getUTCDay() === 3 && event.pair === 3,
    );

  test('is used by a crowded semester that has no reservation', () => {
    const result = generateTimetableCandidates({ calendar, demands: demands() });

    assert.ok(result.ok);
    assert.equal(usesReservedSlot(result.candidates[0].events), true);
  });

  test('stays free of classes in semesters 4 to 6', () => {
    const result = generateTimetableCandidates({ calendar, demands: demands(5) });

    assert.ok(result.ok);
    assert.equal(usesReservedSlot(result.candidates[0].events), false);
  });

  test('is a hard conflict for a class placed there afterwards', () => {
    const event: ScheduledEvent = {
      id: 'moved',
      teachingAssignmentId: 'row',
      disciplineTitle: 'Course',
      teachingType: TIMETABLE_TEACHING_TYPE.LECTURE,
      groupIds: ['group'],
      date: '2026-09-09',
      pair: 3,
      studySemester: 4,
    };

    assert.deepEqual(
      checkTimetableConflicts({ events: [event] }).hardConflicts.map(({ code }) => code),
      [TIMETABLE_CONFLICT_CODE.RESERVED_SLOT_OCCUPIED],
    );
    assert.equal(
      checkTimetableConflicts({ events: [{ ...event, studySemester: 3 }] }).isValid,
      true,
    );
  });
});

describe('compact Saturdays', () => {
  const shortCalendar = { ...calendar, teachingWeeks: 14 };
  const demands = Array.from({ length: 5 }, (_, index) => lecture(index));

  test('uses fewer Saturdays than one per missing day and keeps every hour and rule', () => {
    const rotation = generateTimetableCandidates({ calendar: shortCalendar, demands });
    const compact = generateCompactTimetableCandidates({ calendar: shortCalendar, demands });

    assert.ok(rotation.ok && compact.ok);

    const candidate = compact.candidates[0];
    const saturdays = candidate.automaticMakeupDates ?? [];
    const perSaturday = new Map<string, number>();

    for (const event of candidate.events.filter(({ isMakeupSaturday }) => isMakeupSaturday)) {
      perSaturday.set(event.date, (perSaturday.get(event.date) ?? 0) + 1);
    }

    assert.ok(saturdays.length < (rotation.candidates[0].automaticMakeupDates?.length ?? 0));
    assert.equal(candidate.events.length, rotation.candidates[0].events.length);
    assert.deepEqual([...perSaturday.keys()].sort(), saturdays);
    assert.ok(Math.max(...perSaturday.values()) <= MAX_PAIRS_PER_SATURDAY);
    assert.deepEqual(candidate.automaticMakeupDays, []);
    assert.equal(checkTimetableConflicts({ events: candidate.events }).isValid, true);
  });

  test('keeps the rotation result when nothing can be merged', () => {
    // 3 lectures per weekday on a 14-week calendar: each rotated Saturday has 3 pairs, so merging
    // two Saturdays would reach 6 pairs (> MAX_PAIRS_PER_SATURDAY = 5) and is impossible.
    const unmergeable = Array.from({ length: 3 }, (_, index) => lecture(index));
    const preferences = unmergeable.map((item, index) => ({
      teacherId: item.teacherId!,
      semesterCalendarId: 'semester',
      weekday: TIMETABLE_WEEKDAY.MONDAY,
      pair: index + 1,
      preference: 'PREFERRED' as const,
    }));
    const rotation = generateTimetableCandidates({
      calendar: shortCalendar,
      demands: unmergeable,
      preferences,
    });
    const compact = generateCompactTimetableCandidates({
      calendar: shortCalendar,
      demands: unmergeable,
      preferences,
    });

    assert.ok(rotation.ok && compact.ok);
    assert.deepStrictEqual(
      compact.candidates[0].automaticMakeupDates,
      rotation.candidates[0].automaticMakeupDates,
    );
    assert.strictEqual(compact.candidates[0].events.length, rotation.candidates[0].events.length);
  });

  test('never places two occurrences of the same teachingAssignmentId onto the same Saturday slot', () => {
    const streamEvent = (date: string): ScheduledEvent => ({
      id: `stream-assign-${date}-1`,
      teachingAssignmentId: 'stream-assign',
      disciplineTitle: 'Algorithms',
      teachingType: TIMETABLE_TEACHING_TYPE.LECTURE,
      teacherId: 't1',
      groupIds: ['G1', 'G2'],
      streamId: 'S1',
      date,
      pair: 1,
      isMakeupSaturday: true,
    });
    const compacted = compactAutomaticSaturdays({
      candidate: {
        events: [streamEvent('2026-09-12'), streamEvent('2026-09-19')],
        automaticMakeupDates: ['2026-09-12', '2026-09-19'],
        penaltyScore: 0,
      },
      fixedEvents: [],
      unavailability: [],
      deadline: Date.now() + 2000,
    });

    assert.strictEqual(compacted.events.length, 2);
    assert.notStrictEqual(compacted.events[0].id, compacted.events[1].id);
    assert.ok(checkTimetableConflicts({ events: compacted.events }).isValid);
  });

  test('compacts stream Saturday events without falsely summing distinct groups', () => {
    const g1Events: ScheduledEvent[] = [
      {
        id: 'g1-1',
        teachingAssignmentId: 'a-g1-1',
        disciplineTitle: 'G1 A',
        teachingType: TIMETABLE_TEACHING_TYPE.PRACTICAL,
        teacherId: 't-g1-1',
        groupIds: ['G1'],
        date: '2026-09-12',
        pair: 1,
        isMakeupSaturday: true,
      },
      {
        id: 'g1-2',
        teachingAssignmentId: 'a-g1-2',
        disciplineTitle: 'G1 B',
        teachingType: TIMETABLE_TEACHING_TYPE.PRACTICAL,
        teacherId: 't-g1-2',
        groupIds: ['G1'],
        date: '2026-09-12',
        pair: 2,
        isMakeupSaturday: true,
      },
    ];
    const fixedEvents: ScheduledEvent[] = [
      {
        id: 'g2-1',
        teachingAssignmentId: 'a-g2-1',
        disciplineTitle: 'G2 A',
        teachingType: TIMETABLE_TEACHING_TYPE.PRACTICAL,
        teacherId: 't-g2-1',
        groupIds: ['G2'],
        date: '2026-09-12',
        pair: 1,
        isMakeupSaturday: true,
      },
      {
        id: 'g2-2',
        teachingAssignmentId: 'a-g2-2',
        disciplineTitle: 'G2 B',
        teachingType: TIMETABLE_TEACHING_TYPE.PRACTICAL,
        teacherId: 't-g2-2',
        groupIds: ['G2'],
        date: '2026-09-12',
        pair: 2,
        isMakeupSaturday: true,
      },
      {
        id: 'g2-3',
        teachingAssignmentId: 'a-g2-3',
        disciplineTitle: 'G2 C',
        teachingType: TIMETABLE_TEACHING_TYPE.PRACTICAL,
        teacherId: 't-g2-3',
        groupIds: ['G2'],
        date: '2026-09-12',
        pair: 3,
        isMakeupSaturday: true,
      },
    ];
    const streamToMove: ScheduledEvent = {
      id: 'stream-move-2026-09-19-1',
      teachingAssignmentId: 'stream-move',
      disciplineTitle: 'Stream Course',
      teachingType: TIMETABLE_TEACHING_TYPE.LECTURE,
      teacherId: 't-stream',
      groupIds: ['G1', 'G2'],
      streamId: 'S1',
      date: '2026-09-19',
      pair: 1,
      isMakeupSaturday: true,
    };
    const compacted = compactAutomaticSaturdays({
      candidate: {
        events: [...g1Events, streamToMove],
        automaticMakeupDates: ['2026-09-12', '2026-09-19'],
        penaltyScore: 0,
      },
      fixedEvents,
      unavailability: [],
      deadline: Date.now() + 2000,
    });
    const movedStream = compacted.events.find(
      (event) => event.teachingAssignmentId === 'stream-move',
    );

    assert.deepStrictEqual(compacted.automaticMakeupDates, ['2026-09-12']);
    assert.strictEqual(movedStream?.date, '2026-09-12');
    assert.strictEqual(movedStream?.pair, 4);
  });
});
