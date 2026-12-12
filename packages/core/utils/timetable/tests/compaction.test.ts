import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  MAX_PAIRS_PER_SATURDAY,
  TIMETABLE_TEACHING_TYPE,
  TIMETABLE_WEEKDAY,
} from '../../../constants/timetable.ts';
import type {
  ScheduledEvent,
  SemesterCalendarConfig,
  TeachingDemand,
} from '../../../types/timetable.ts';
import { compactAutomaticSaturdays, generateCompactTimetableCandidates } from '../compaction.ts';
import { checkTimetableConflicts } from '../conflicts.ts';
import { generateTimetableCandidates } from '../solver.ts';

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

  test('ranks a zero-violation candidate ahead of a cheaper one with preference violations', () => {
    const preferences = Array.from({ length: 5 }, (_, day) =>
      Array.from({ length: 5 }, (_, pair) => ({
        teacherId: 'teacher',
        semesterCalendarId: 'semester',
        weekday: day + 1,
        pair: pair + 1,
        preference: 'UNDESIRABLE' as const,
      })),
    )
      .flat()
      .filter((preference) => preference.weekday !== 1 || preference.pair !== 3);
    const compact = generateCompactTimetableCandidates({
      calendar: { ...calendar, teachingWeeks: 1 },
      fixedEvents: [
        {
          id: 'fixed-first-pair',
          teachingAssignmentId: 'fixed',
          disciplineTitle: 'Fixed',
          teachingType: TIMETABLE_TEACHING_TYPE.LECTURE,
          teacherId: 'fixed-teacher',
          groupIds: ['group'],
          date: '2026-09-07',
          pair: 1,
        },
      ],
      demands: [{ ...lecture(0), teacherId: 'teacher', academicHours: 2 }],
      preferences,
      options: { maxCandidates: 2 },
    });

    assert.ok(compact.ok);
    assert.strictEqual(compact.candidates.length, 2);
    assert.strictEqual(compact.candidates[0].preferenceViolations?.length, 0);
    assert.ok(compact.candidates[0].penaltyScore > compact.candidates[1].penaltyScore);
  });

  test('does not move a generated lecture after a fixed practice of the same course', () => {
    const makeupEvent = (event: Partial<ScheduledEvent> & { id: string }): ScheduledEvent => ({
      teachingAssignmentId: event.id,
      disciplineTitle: 'Other',
      teachingType: TIMETABLE_TEACHING_TYPE.LECTURE,
      teacherId: `teacher-${event.id}`,
      groupIds: ['other'],
      date: '2026-09-19',
      pair: 1,
      isMakeupSaturday: true,
      ...event,
    });
    const generatedLecture = makeupEvent({
      id: 'lecture',
      disciplineTitle: 'Physics',
      groupIds: ['group'],
      date: '2026-09-12',
    });
    const compacted = compactAutomaticSaturdays({
      candidate: {
        events: [
          generatedLecture,
          makeupEvent({ id: 'other-1' }),
          makeupEvent({ id: 'other-2', pair: 2 }),
        ],
        automaticMakeupDates: ['2026-09-12', '2026-09-19'],
        penaltyScore: 0,
      },
      fixedEvents: [
        {
          id: 'fixed-practice',
          teachingAssignmentId: 'fixed-practice',
          disciplineTitle: 'Physics',
          teachingType: TIMETABLE_TEACHING_TYPE.PRACTICAL,
          teacherId: 'practice-teacher',
          groupIds: ['group'],
          date: '2026-09-15',
          pair: 1,
        },
      ],
      unavailability: [],
      deadline: Date.now() + 2000,
    });
    const lectureAfterCompaction = compacted.events.find(
      (event) => event.teachingAssignmentId === 'lecture',
    );

    assert.strictEqual(lectureAfterCompaction?.date, '2026-09-12');
  });
});
