import { describe, expect, it, vi } from 'vitest';
import { TIMETABLE_TEACHING_TYPE } from '@core/constants/timetable';
import type { FormatMessage } from '@uni-hub/i18n/LanguageContext';
import {
  buildPairOptions,
  formatDateLabel,
  getTeachingTypeLabelKey,
  getWeekdayNames,
  normalizeTeachingType,
} from './timetable';

describe('timetable utils', () => {
  describe('getWeekdayNames', () => {
    it('returns Monday-start weekday names in the requested locale', () => {
      expect(getWeekdayNames('en-US', 'short', 6)).toEqual([
        'Mon',
        'Tue',
        'Wed',
        'Thu',
        'Fri',
        'Sat',
      ]);

      expect(getWeekdayNames('en-US', 'long', 5)).toEqual([
        'Monday',
        'Tuesday',
        'Wednesday',
        'Thursday',
        'Friday',
      ]);
    });

    it('capitalizes names in locales that write them in lower case', () => {
      expect(getWeekdayNames('uk-UA', 'long', 1)[0]).toBe('Понеділок');
    });

    it('returns an empty list for non-positive counts', () => {
      expect(getWeekdayNames('en-US', 'short', 0)).toEqual([]);
      expect(getWeekdayNames('en-US', 'short', -2)).toEqual([]);
    });
  });

  describe('formatDateLabel', () => {
    it('keeps the calendar day in every locale', () => {
      expect(formatDateLabel('2027-10-04', 'en-US')).toBe('Oct 4, 2027');
      expect(formatDateLabel('2027-10-04', 'uk-UA')).toContain('4');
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
