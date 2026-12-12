import assert from 'node:assert/strict';
import test, { describe } from 'node:test';
import {
  TIMETABLE_CONFLICT_CODE,
  TIMETABLE_SOFT_PENALTY_CODE,
  TIMETABLE_TEACHING_TYPE,
} from '../../../constants/timetable.ts';
import type { ConflictReport, ScheduledEvent } from '../../../types/timetable.ts';
import { checkTimetableConflicts, hasStudentIntersection } from '../conflicts.ts';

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

    test('exam interval compares non-adjacent exams of one bucket', () => {
      const report = checkTimetableConflicts({
        events: [
          exam('whole', '2026-09-07'),
          exam('s2', '2026-09-08', { studentIds: ['s2'] }),
          exam('s1', '2026-09-08', { studentIds: ['s1'] }),
        ],
        fixedEventIds: new Set(['whole', 's2']),
      });

      assert.deepStrictEqual(
        report.hardConflicts.map(({ eventIds }) => eventIds),
        [['whole', 's1']],
      );
    });

    test('exam interval links a group-less stream exam with a grouped exam of the stream', () => {
      const report = checkTimetableConflicts({
        events: [
          exam('a', '2026-09-07', { groupIds: [], streamId: 'Stream1' }),
          exam('b', '2026-09-08', { groupIds: ['KS11', 'KS12'], streamId: 'Stream1' }),
        ],
      });
      const subgroupReport = checkTimetableConflicts({
        events: [
          exam('a', '2026-09-07', { groupIds: [], streamId: 'Stream1' }),
          exam('b', '2026-09-08', { subgroupId: 'KS11-1', streamId: 'Stream1' }),
        ],
      });

      assert.deepStrictEqual(hardCodes(report), [TIMETABLE_CONFLICT_CODE.EXAM_INTERVAL_VIOLATION]);
      assert.deepStrictEqual(hardCodes(subgroupReport), [
        TIMETABLE_CONFLICT_CODE.EXAM_INTERVAL_VIOLATION,
      ]);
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

  test('reports duplicate event ids even when the duplicated id is fixed', () => {
    const report = checkTimetableConflicts({
      events: [makeEvent({ id: 'dup' }), makeEvent({ id: 'dup', date: '2026-09-08' })],
      fixedEventIds: new Set(['dup']),
    });

    assert.deepStrictEqual(hardCodes(report), [TIMETABLE_CONFLICT_CODE.INVALID_EVENT_SLOT]);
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
      assert.deepStrictEqual(streamOnly.hardConflicts[0].details, {
        participant: 'stream:Stream1',
        freeDays: 0,
      });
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
