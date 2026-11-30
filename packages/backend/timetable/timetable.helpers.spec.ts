import { ConflictException } from '@nestjs/common';
import type { SemesterCalendar, TimetableEvent } from '@universe/database';
import {
  dateWindowWhere,
  parseAutomaticMakeupDays,
  parseMakeupSaturdayDates,
  parseMakeupSaturdays,
  toScheduledEvent,
} from './timetable.helpers';

describe('parseMakeupSaturdays', () => {
  const calendar = {
    makeupSaturdays: [
      { date: '2027-10-09', followsWeekday: 3 },
      { date: '2027-10-16' },
      { followsWeekday: 2 },
      { date: 'not-a-date', followsWeekday: 2 },
      { date: '2027-10-23', followsWeekday: 6 },
      { date: '2027-10-30', followsWeekday: 1.5 },
    ],
  } as unknown as SemesterCalendar;

  it('combines manual and version-specific automatic dates without changing the calendar', () => {
    expect(parseMakeupSaturdayDates(null, ['2026-09-12'])).toEqual(
      new Set(['2026-09-12']),
    );
    expect(parseMakeupSaturdayDates(null)).toEqual(new Set());
  });

  it('keeps valid followsWeekday, defaults omitted weekday to Monday, and ignores invalid entries', () => {
    expect(parseMakeupSaturdays(calendar)).toEqual([
      { date: '2027-10-09', followsWeekday: 3 },
      { date: '2027-10-16', followsWeekday: 1 },
    ]);
    expect(parseMakeupSaturdayDates(calendar)).toEqual(
      new Set(['2027-10-09', '2027-10-16']),
    );
  });

  it('returns nothing without a calendar', () => {
    expect(parseMakeupSaturdays(null)).toEqual([]);
  });
});

describe('parseAutomaticMakeupDays', () => {
  it('reloads valid source dates without taking the target week parity', () => {
    const entries = [{ date: '2026-09-12', sourceDate: '2026-12-21' }];

    expect(parseAutomaticMakeupDays(entries)).toEqual(entries);
    expect(parseAutomaticMakeupDays([])).toEqual([]);
    expect(parseAutomaticMakeupDays()).toEqual([]);
  });

  it.each([
    null,
    { date: '2026-09-12' },
    [{ date: '2026-09-12', sourceDate: '2026-12-27' }],
    [{ date: '2026-09-14', sourceDate: '2026-12-21' }],
    [{ date: '2026-02-30', sourceDate: '2026-12-21' }],
    [
      { date: '2026-09-12', sourceDate: '2026-12-21' },
      { date: '2026-09-12', sourceDate: '2026-12-22' },
    ],
  ])('rejects malformed or duplicate saved templates %p', (value) => {
    expect(() => parseAutomaticMakeupDays(value)).toThrow(ConflictException);
  });
});

describe('toScheduledEvent and dateWindowWhere', () => {
  it('throws ConflictException when an event is missing teachingType', () => {
    const malformedEvent = {
      id: 'evt-1',
      teachingAssignmentId: 'assign-1',
      date: new Date('2026-09-07'),
      pair: 1,
      pairSpan: 1,
      teachingTypeSnapshot: null,
      disciplineTitleSnapshot: 'Math',
      teacherIdSnapshot: null,
      teachingAssignment: null,
    } as unknown as TimetableEvent;

    expect(() => toScheduledEvent(malformedEvent, new Set())).toThrow(
      ConflictException,
    );
  });

  it('builds half-open date windows', () => {
    const start = new Date('2026-09-07');
    const end = new Date('2026-12-28');

    expect(dateWindowWhere(start, end)).toEqual({ gte: start, lt: end });
  });
});
