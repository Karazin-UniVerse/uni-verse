import { afterEach, describe, expect, it, vi } from 'vitest';
import { TIMETABLE_TEACHING_TYPE } from '@core/constants/timetable';
import type { FormatMessage } from '@uni-hub/i18n/LanguageContext';
import {
  buildPairOptions,
  getTeachingTypeLabelKey,
  getWeekdayNames,
  normalizeTeachingType,
} from './timetable';

describe('timetable utils', () => {
  const originalTimeZone = process.env.TZ;

  afterEach(() => {
    if (originalTimeZone === undefined) {
      delete process.env.TZ;
    } else {
      process.env.TZ = originalTimeZone;
    }
  });

  describe('getWeekdayNames', () => {
    it('returns deterministic Monday-start weekday names regardless of local timezone', () => {
      process.env.TZ = 'America/Los_Angeles';
      expect(getWeekdayNames('en-US', 'short', 6)).toEqual([
        'Mon',
        'Tue',
        'Wed',
        'Thu',
        'Fri',
        'Sat',
      ]);

      process.env.TZ = 'Pacific/Auckland';
      expect(getWeekdayNames('en-US', 'long', 5)).toEqual([
        'Monday',
        'Tuesday',
        'Wednesday',
        'Thursday',
        'Friday',
      ]);
    });

    it('returns an empty list for non-positive counts', () => {
      expect(getWeekdayNames('en-US', 'short', 0)).toEqual([]);
      expect(getWeekdayNames('en-US', 'short', -2)).toEqual([]);
    });
  });

  describe('buildPairOptions', () => {
    it('builds options for all 7 pairs using timetable.pairOptionLabel', () => {
      const formatMessage: FormatMessage = vi.fn(
        (key, values) => `${key}:${values?.pair}:${values?.start}-${values?.end}`,
      );

      const options = buildPairOptions(formatMessage);

      expect(options).toHaveLength(7);
      expect(options[0]).toEqual({
        value: '1',
        label: 'timetable.pairOptionLabel:1:08:30-09:50',
      });
      expect(options[6]).toEqual({
        value: '7',
        label: 'timetable.pairOptionLabel:7:18:40-20:00',
      });
    });
  });

  describe('normalizeTeachingType', () => {
    it('normalizes canonical and legacy teaching type variants', () => {
      expect(normalizeTeachingType('LECTURE')).toBe(TIMETABLE_TEACHING_TYPE.LECTURE);
      expect(normalizeTeachingType('lecture')).toBe(TIMETABLE_TEACHING_TYPE.LECTURE);
      expect(normalizeTeachingType('PRACTICAL')).toBe(TIMETABLE_TEACHING_TYPE.PRACTICAL);
      expect(normalizeTeachingType('practice')).toBe(TIMETABLE_TEACHING_TYPE.PRACTICAL);
      expect(normalizeTeachingType('LABORATORY')).toBe(TIMETABLE_TEACHING_TYPE.LABORATORY);
      expect(normalizeTeachingType('lab')).toBe(TIMETABLE_TEACHING_TYPE.LABORATORY);
      expect(normalizeTeachingType('seminar')).toBe(TIMETABLE_TEACHING_TYPE.SEMINAR);
      expect(normalizeTeachingType('exam')).toBe(TIMETABLE_TEACHING_TYPE.EXAM);
    });

    it('defaults missing or unknown values to LECTURE', () => {
      expect(normalizeTeachingType(undefined)).toBe(TIMETABLE_TEACHING_TYPE.LECTURE);
      expect(normalizeTeachingType('unknown')).toBe(TIMETABLE_TEACHING_TYPE.LECTURE);
    });
  });

  describe('getTeachingTypeLabelKey', () => {
    it('maps TimetableTeachingType and ScheduleEventType to full and short label keys', () => {
      expect(getTeachingTypeLabelKey('LECTURE', 'full')).toBe('timetable.typeLecture');
      expect(getTeachingTypeLabelKey('lecture', 'short')).toBe('timetable.typeLectureShort');
      expect(getTeachingTypeLabelKey('PRACTICAL', 'full')).toBe('timetable.typePractical');
      expect(getTeachingTypeLabelKey('practice', 'short')).toBe('timetable.typePracticalShort');
      expect(getTeachingTypeLabelKey('LABORATORY', 'full')).toBe('timetable.typeLaboratory');
      expect(getTeachingTypeLabelKey('lab', 'short')).toBe('timetable.typeLaboratoryShort');
      expect(getTeachingTypeLabelKey('SEMINAR', 'full')).toBe('timetable.typeSeminar');
      expect(getTeachingTypeLabelKey('seminar', 'short')).toBe('timetable.typeSeminarShort');
      expect(getTeachingTypeLabelKey('EXAM', 'full')).toBe('schedule.typeExam');
      expect(getTeachingTypeLabelKey('exam', 'short')).toBe('schedule.typeExam');
      expect(getTeachingTypeLabelKey('consultation', 'full')).toBe('schedule.typeOther');
      expect(getTeachingTypeLabelKey('consultation', 'short')).toBe('schedule.typeOther');
    });
  });
});
