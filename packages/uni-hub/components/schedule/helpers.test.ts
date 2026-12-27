import { afterEach, describe, it, expect, vi } from 'vitest';
import {
  addDays,
  startOfWeek,
  isSameDay,
  indexScheduleEvents,
  getMonthGridDays,
  getPairNumber,
  getDaySummary,
  getEventPairs,
  getPairSlotEvents,
  getWeekDays,
  groupDayEvents,
  formatKyivIsoDate,
  formatScheduleDate,
  formatScheduleTime,
  generateICSContent,
  exportToICS,
} from './helpers';

import type { ScheduleEvent } from './ScheduleView.types';

describe('schedule helpers', () => {
  const originalTimeZone = process.env.TZ;

  afterEach(() => {
    if (originalTimeZone === undefined) {
      delete process.env.TZ;
    } else {
      process.env.TZ = originalTimeZone;
    }
  });

  describe('addDays', () => {
    it('adds positive days correctly', () => {
      const baseDate = new Date(2026, 0, 15);
      const result = addDays(baseDate, 5);

      expect(result.getDate()).toBe(20);
      expect(result.getMonth()).toBe(0);
    });

    it('subtracts days when given a negative number', () => {
      const baseDate = new Date(2026, 0, 15);
      const result = addDays(baseDate, -5);

      expect(result.getDate()).toBe(10);
      expect(result.getMonth()).toBe(0);
    });

    it('crosses month and year boundaries properly', () => {
      const baseDate = new Date(2025, 11, 31);
      const result = addDays(baseDate, 1);

      expect(result.getFullYear()).toBe(2026);
      expect(result.getMonth()).toBe(0);
      expect(result.getDate()).toBe(1);
    });
  });

  describe('startOfWeek', () => {
    it('returns the preceding Monday for a midweek date', () => {
      // 2026-01-14 is a Wednesday
      const wednesday = new Date(2026, 0, 14, 14, 30);
      const monday = startOfWeek(wednesday);

      expect(monday.getDay()).toBe(1); // Monday
      expect(monday.getDate()).toBe(12);
      expect(monday.getHours()).toBe(0);
      expect(monday.getMinutes()).toBe(0);
      expect(monday.getSeconds()).toBe(0);
    });

    it('returns the same day at midnight when given a Monday', () => {
      // 2026-01-12 is a Monday
      const mondayInput = new Date(2026, 0, 12, 10, 0);
      const monday = startOfWeek(mondayInput);

      expect(monday.getDay()).toBe(1);
      expect(monday.getDate()).toBe(12);
      expect(monday.getHours()).toBe(0);
    });

    it('returns the Monday 6 days prior when given a Sunday', () => {
      // 2026-01-18 is a Sunday
      const sunday = new Date(2026, 0, 18, 12, 0);
      const monday = startOfWeek(sunday);

      expect(monday.getDay()).toBe(1);
      expect(monday.getDate()).toBe(12);
    });
  });

  describe('isSameDay', () => {
    it('returns true for dates with identical year, month, and day regardless of time', () => {
      const dateA = new Date(2026, 4, 10, 8, 30);
      const dateB = new Date(2026, 4, 10, 21, 45);

      expect(isSameDay(dateA, dateB)).toBe(true);
    });

    it('returns false for dates on different days', () => {
      const dateA = new Date(2026, 4, 10);
      const dateB = new Date(2026, 4, 11);

      expect(isSameDay(dateA, dateB)).toBe(false);
    });

    it('returns false for dates in different months or years', () => {
      const dateA = new Date(2025, 4, 10);
      const dateB = new Date(2026, 4, 10);

      expect(isSameDay(dateA, dateB)).toBe(false);
    });

    it('returns false when rightDate is null or undefined', () => {
      const dateA = new Date(2026, 4, 10);

      expect(isSameDay(dateA, null)).toBe(false);
      expect(isSameDay(dateA, undefined)).toBe(false);
    });
  });

  describe('calendar grids', () => {
    it('lists Monday to Saturday of the week', () => {
      const days = getWeekDays(new Date(2026, 10, 13));

      expect(days.map((day) => day.getDate())).toEqual([9, 10, 11, 12, 13, 14]);
    });

    it('covers the month with six teaching weeks starting on Monday', () => {
      const days = getMonthGridDays(new Date(2026, 10, 13));

      expect(days).toHaveLength(36);
      expect(days[0]).toEqual(new Date(2026, 9, 26));
      expect(days.at(-1)).toEqual(new Date(2026, 11, 5));
    });
  });

  it('indexes events in chronological order by the university date across midnight', () => {
    process.env.TZ = 'Pacific/Honolulu';
    const early: ScheduleEvent = {
      id: 'early',
      title: 'Math',
      type: 'lecture',
      start: new Date('2027-01-03T22:30Z'),
      end: new Date('2027-01-03T23:50Z'),
      location: '',
    };
    const late = { ...early, id: 'late', start: new Date('2027-01-04T10:00Z') };

    const index = indexScheduleEvents([late, early]);

    expect(index.get('2027-01-04')).toEqual([early, late]);
    expect(index.has('2027-01-03')).toBe(false);
  });

  describe('getPairNumber', () => {
    it('should use the Kyiv bell schedule when the browser is in Berlin', () => {
      process.env.TZ = 'Europe/Berlin';

      const eventStart = new Date('2027-01-04T10:00:00Z');

      expect(getPairNumber(eventStart)).toBe(3);
    });

    it('should map a Kyiv start time to its bell-schedule pair', () => {
      expect(getPairNumber(new Date('2026-11-13T06:30:00Z'))).toBe(1);
      expect(getPairNumber(new Date('2026-11-13T10:00:00Z'))).toBe(3);
      expect(getPairNumber(new Date('2026-11-13T09:45:00Z'))).toBe(3);
      expect(getPairNumber(new Date('2026-11-13T19:00:00Z'))).toBe(7);
    });
  });

  describe('groupDayEvents', () => {
    it('merges classes of one discipline and keeps the earliest start', () => {
      const base = { end: new Date(2026, 10, 13, 9, 50), location: '' };
      const groups = groupDayEvents([
        {
          ...base,
          id: 'b',
          title: 'Чисельні методи',
          start: new Date(2026, 10, 13, 10, 10),
          type: 'practice',
        },
        {
          ...base,
          id: 'a',
          title: 'Чисельні методи',
          start: new Date(2026, 10, 13, 8, 30),
          type: 'lecture',
        },
        {
          ...base,
          id: 'c',
          title: 'Філософія',
          start: new Date(2026, 10, 13, 9, 0),
          type: 'seminar',
        },
      ]);

      expect(groups.map(({ title, types }) => [title, types])).toEqual([
        ['Чисельні методи', ['practice', 'lecture']],
        ['Філософія', ['seminar']],
      ]);
      expect(groups[0].start).toEqual(new Date(2026, 10, 13, 8, 30));
    });
  });

  describe('formatScheduleDate and formatScheduleTime', () => {
    it('formats dates according to locale and format options', () => {
      const date = new Date(2026, 0, 15, 12, 0);
      const formatted = formatScheduleDate(date, { month: 'numeric', day: 'numeric' }, 'uk-UA');

      expect(formatted).toBeDefined();
      expect(typeof formatted).toBe('string');
    });

    it('formats time in Europe/Kyiv regardless of browser timezone', () => {
      process.env.TZ = 'America/New_York';
      const date = new Date('2026-01-15T12:05:00Z');
      const formatted = formatScheduleTime(date, 'uk-UA');

      expect(formatted).toBe('14:05');
    });
  });

  describe('getEventPairs, getPairSlotEvents, getDaySummary and formatKyivIsoDate', () => {
    it('returns all occupied pairs for multi-pair events', () => {
      const twoPairExam: ScheduleEvent = {
        id: 'exam-1',
        title: 'Algorithms Exam',
        type: 'exam',
        start: new Date('2026-01-15T06:30:00Z'),
        end: new Date('2026-01-15T09:30:00Z'),
        location: 'Room 101',
        pairSpan: 2,
      };

      expect(getEventPairs(twoPairExam)).toEqual([1, 2]);
    });

    it('formats Kyiv ISO date across UTC midnight boundaries', () => {
      process.env.TZ = 'Pacific/Honolulu';

      expect(formatKyivIsoDate(new Date('2027-01-03T22:30:00Z'))).toBe('2027-01-04');
    });

    const buildEvent = (id: string, startIso: string, pairSpan?: number): ScheduleEvent => ({
      id,
      title: id,
      type: 'lecture',
      start: new Date(startIso),
      end: new Date(startIso),
      location: '',
      pairSpan,
    });

    it('splits a pair into starting and continuing events', () => {
      const exam = buildEvent('exam', '2026-01-15T06:30:00Z', 2);
      const second = buildEvent('second', '2026-01-15T08:10:00Z');

      expect(getPairSlotEvents([exam, second], 1)).toEqual({ starting: [exam], continuing: [] });
      expect(getPairSlotEvents([exam, second], 2)).toEqual({
        starting: [second],
        continuing: [exam],
      });
    });

    it('summarizes a day by last pair, unique pairs and time range', () => {
      const exam = buildEvent('exam', '2026-01-15T06:30:00Z', 2);
      const overlap = buildEvent('overlap', '2026-01-15T08:10:00Z');

      expect(getDaySummary([exam, overlap])).toEqual({
        lastPair: 2,
        occupiedPairs: 2,
        earliestStart: exam.start,
        latestEnd: overlap.end,
      });
      expect(getDaySummary([])).toEqual({
        lastPair: 0,
        occupiedPairs: 0,
        earliestStart: null,
        latestEnd: null,
      });
    });
  });

  describe('generateICSContent and exportToICS', () => {
    const sampleEvents: ScheduleEvent[] = [
      {
        id: 'test-event-1',
        title: 'Math, Logic & AI; Lecture',
        start: new Date('2026-02-01T08:30:00.000Z'),
        end: new Date('2026-02-01T09:50:00.000Z'),
        type: 'lecture',
        location: 'Room 101, Building 2',
      },
    ];

    it('generates a valid iCalendar VCALENDAR string with escaped fields and UTC event times', () => {
      const ics = generateICSContent(sampleEvents);

      expect(ics).toContain('BEGIN:VCALENDAR');
      expect(ics).toContain('VERSION:2.0');
      expect(ics).toContain('X-WR-TIMEZONE:Europe/Kyiv');
      expect(ics).toContain('TZID:Europe/Kyiv');
      expect(ics).toContain('BEGIN:VEVENT');
      expect(ics).toContain('UID:test-event-1@timetable.universe.karazin.ua');
      expect(ics).toContain('DTSTART:20260201T083000Z');
      expect(ics).toContain('DTEND:20260201T095000Z');
      expect(ics).toContain('SUMMARY:[Лекція] Math\\, Logic & AI\\; Lecture');
      expect(ics).toContain('LOCATION:Room 101\\, Building 2');
      expect(ics).toContain('END:VEVENT');
      expect(ics).toContain('END:VCALENDAR');
    });

    it('safely handles non-browser environment without throwing', () => {
      expect(() => exportToICS(sampleEvents)).not.toThrow();
    });

    it('triggers file download when window and document are defined', () => {
      const clickMock = vi.fn();
      const removeMock = vi.fn();
      const mockElement = {
        href: '',
        setAttribute: vi.fn(),
        click: clickMock,
        remove: removeMock,
      };

      const mockDocument = {
        body: {
          appendChild: vi.fn((node) => node),
        },
        createElement: vi.fn().mockReturnValue(mockElement),
      };

      const createObjectURLMock = vi.fn().mockReturnValue('blob:mock-url');
      const revokeObjectURLMock = vi.fn();

      vi.stubGlobal('document', mockDocument);
      vi.stubGlobal('window', {});
      vi.stubGlobal('URL', {
        createObjectURL: createObjectURLMock,
        revokeObjectURL: revokeObjectURLMock,
      });

      exportToICS(sampleEvents);

      expect(mockDocument.createElement).toHaveBeenCalledWith('a');
      expect(mockDocument.body.appendChild).toHaveBeenCalledWith(mockElement);
      expect(clickMock).toHaveBeenCalled();
      expect(removeMock).toHaveBeenCalled();
      expect(createObjectURLMock).toHaveBeenCalled();
      expect(revokeObjectURLMock).toHaveBeenCalledWith('blob:mock-url');

      vi.unstubAllGlobals();
    });
  });
});
