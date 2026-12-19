import assert from 'node:assert/strict';
import test, { describe } from 'node:test';
import { OCCUPANCY_KIND, TIMETABLE_TEACHING_TYPE } from '../../../constants/timetable.ts';
import type { ScheduledEvent, TeachingDemand } from '../../../types/timetable.ts';
import type {
  SaturdayCompletionContext,
  SchedulableDemandLayer,
} from '../../../types/timetable-solver.ts';
import { completeMissing, completeSourceDays } from '../saturday-compensation.ts';

const USED_SATURDAY = '2026-09-12';
const FREE_SATURDAY = '2026-09-19';

const makeDemand = (id: string, isSaturdayOnly?: boolean): TeachingDemand => ({
  id,
  disciplineTitle: 'Algebra',
  teachingType: TIMETABLE_TEACHING_TYPE.PRACTICAL,
  groupIds: ['KS11'],
  academicHours: 2,
  teacherId: `teacher-${id}`,
  isSaturdayOnly,
});

const makeUnit = (demand: TeachingDemand, unitIndex: number): SchedulableDemandLayer => ({
  nominalWeeklyCounts: [],
  demand,
  demandIndex: unitIndex,
  layerIndex: 0,
  requiredPairs: 1,
  unitIndex,
  weeklyCounts: [],
});

const makeFixedEvent = (pair: number): ScheduledEvent => ({
  id: `fixed-${pair}`,
  teachingAssignmentId: `assignment-${pair}`,
  disciplineTitle: 'Physics',
  teachingType: TIMETABLE_TEACHING_TYPE.PRACTICAL,
  teacherId: `teacher-fixed-${pair}`,
  groupIds: ['KS11'],
  date: USED_SATURDAY,
  pair,
  isMakeupSaturday: true,
});

describe('completeMissing', () => {
  test('places a Saturday-only pair on a new Saturday after weekday overflow exhausts the automatic budget', () => {
    const weekdayDemand = makeDemand('weekday');
    const saturdayOnlyDemand = makeDemand('saturday-only', true);
    const fixedEvents = [1, 2, 3, 4].map(makeFixedEvent);
    const context: SaturdayCompletionContext = {
      units: [makeUnit(weekdayDemand, 0), makeUnit(saturdayOnlyDemand, 1)],
      capacityGroups: [
        {
          resource: { kind: OCCUPANCY_KIND.GROUP, id: 'KS11' },
          members: [0, 1],
          dateCapacities: [],
          pairCapacity: 5,
        },
      ],
      fixedEvents,
      fixedIds: new Set(fixedEvents.map(({ id }) => id)),
      confirmedUnavailability: [],
      saturdayDates: [USED_SATURDAY, FREE_SATURDAY],
      sourceSaturdayDates: [USED_SATURDAY, FREE_SATURDAY],
      maxAutomaticDates: 1,
      events: [],
      automaticMakeupDates: new Set([USED_SATURDAY]),
      automaticMakeupDays: [],
      orderedSourceDays: [],
      missing: [weekdayDemand, saturdayOnlyDemand],
      stats: { statesExplored: 0, timedOut: false, startTime: Date.now(), timeoutMs: 10_000 },
      getNewPrecedencePenalties: () => [],
    };

    assert.strictEqual(completeMissing(context, 0), true);
    assert.deepStrictEqual(
      context.events.map(({ teachingAssignmentId, date, pair }) => ({
        teachingAssignmentId,
        date,
        pair,
      })),
      [
        { teachingAssignmentId: 'weekday', date: USED_SATURDAY, pair: 5 },
        { teachingAssignmentId: 'saturday-only', date: FREE_SATURDAY, pair: 1 },
      ],
    );
    assert.deepStrictEqual([...context.automaticMakeupDates], [USED_SATURDAY]);
  });

  test('keeps searching later pairs after the group reaches its Saturday limit', () => {
    const makeElectiveEvent = (pair: number, studentId: string): ScheduledEvent => ({
      ...makeFixedEvent(pair),
      studentIds: [studentId],
    });
    const demand: TeachingDemand = {
      ...makeDemand('elective'),
      studentIds: ['s2'],
      hasLateSlotAuthorization: true,
    };
    const fixedEvents = [
      makeElectiveEvent(1, 's2'),
      makeElectiveEvent(2, 's2'),
      makeElectiveEvent(3, 's2'),
      makeElectiveEvent(4, 's2'),
      makeElectiveEvent(6, 's1'),
    ];
    const context: SaturdayCompletionContext = {
      units: [makeUnit(demand, 0)],
      capacityGroups: [],
      fixedEvents,
      fixedIds: new Set(fixedEvents.map(({ id }) => id)),
      confirmedUnavailability: [],
      saturdayDates: [USED_SATURDAY],
      sourceSaturdayDates: [USED_SATURDAY],
      maxAutomaticDates: 1,
      events: [],
      automaticMakeupDates: new Set([USED_SATURDAY]),
      automaticMakeupDays: [],
      orderedSourceDays: [],
      missing: [demand],
      stats: { statesExplored: 0, timedOut: false, startTime: Date.now(), timeoutMs: 10_000 },
      getNewPrecedencePenalties: () => [],
    };

    assert.strictEqual(completeMissing(context, 0), true);
    assert.deepStrictEqual(
      context.events.map(({ pair }) => pair),
      [6],
    );
  });

  test('lets an elective share the pair of another elective of the same group', () => {
    const elective: TeachingDemand = { ...makeDemand('elective'), studentIds: ['student-2'] };
    const fixedEvents = [1, 2, 3, 4, 5].map((pair): ScheduledEvent => ({
      ...makeFixedEvent(pair),
      studentIds: ['student-1'],
    }));
    const context: SaturdayCompletionContext = {
      units: [makeUnit(elective, 0)],
      capacityGroups: [
        {
          resource: { kind: OCCUPANCY_KIND.GROUP, id: 'KS11' },
          members: [0],
          dateCapacities: [],
          pairCapacity: 5,
        },
      ],
      fixedEvents,
      fixedIds: new Set(fixedEvents.map(({ id }) => id)),
      confirmedUnavailability: [],
      saturdayDates: [USED_SATURDAY],
      sourceSaturdayDates: [USED_SATURDAY],
      maxAutomaticDates: 1,
      events: [],
      automaticMakeupDates: new Set([USED_SATURDAY]),
      automaticMakeupDays: [],
      orderedSourceDays: [],
      missing: [elective],
      stats: { statesExplored: 0, timedOut: false, startTime: Date.now(), timeoutMs: 10_000 },
      getNewPrecedencePenalties: () => [],
    };

    assert.strictEqual(completeMissing(context, 0), true);
    assert.strictEqual(context.events.length, 1);
  });
});

describe('completeSourceDays', () => {
  const sourceEvent: ScheduledEvent = {
    ...makeFixedEvent(1),
    id: 'source',
    date: '2026-09-08',
    isMakeupSaturday: undefined,
  };
  const makeContext = (timeoutMs: number): SaturdayCompletionContext => ({
    units: [],
    capacityGroups: [],
    fixedEvents: [],
    fixedIds: new Set(),
    confirmedUnavailability: [],
    saturdayDates: [FREE_SATURDAY],
    sourceSaturdayDates: [FREE_SATURDAY],
    maxAutomaticDates: 1,
    events: [],
    automaticMakeupDates: new Set(),
    automaticMakeupDays: [],
    orderedSourceDays: [[sourceEvent.date, [sourceEvent]]],
    missing: [],
    stats: { statesExplored: 0, timedOut: false, startTime: Date.now(), timeoutMs },
    getNewPrecedencePenalties: () => [],
  });

  test('moves a source day to a free Saturday within the deadline', () => {
    const context = makeContext(10_000);

    assert.strictEqual(completeSourceDays(context, 0, 0), true);
    assert.deepStrictEqual(context.automaticMakeupDays, [
      { date: FREE_SATURDAY, sourceDate: sourceEvent.date },
    ]);
  });

  test('stops at the first state once the deadline has passed', () => {
    const context = makeContext(0);

    assert.strictEqual(completeSourceDays(context, 0, 0), false);
    assert.strictEqual(context.stats.timedOut, true);
    assert.strictEqual(context.stats.statesExplored, 1);
  });
});
