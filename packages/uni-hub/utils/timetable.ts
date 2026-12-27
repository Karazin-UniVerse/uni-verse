import {
  PAIR_SCHEDULE,
  TIMETABLE_TEACHING_TYPE,
  type PairNumber,
  type TimetableTeachingType,
} from '@core/constants/timetable';
import type { ScheduleEventType } from '@core/types';
import type { FormatMessage } from '@uni-hub/i18n/LanguageContext';
import type { TranslationKey } from '@uni-hub/i18n/translations';

export const PAIR_NUMBERS = Object.keys(PAIR_SCHEDULE).map(Number) as PairNumber[];

const REFERENCE_MONDAY_YEAR = 2024;
const REFERENCE_MONDAY_MONTH_INDEX = 0;
const REFERENCE_MONDAY_DAY = 1;

const RAW_TEACHING_TYPE_MAP: Readonly<Record<string, TimetableTeachingType>> = {
  LECTURE: TIMETABLE_TEACHING_TYPE.LECTURE,
  PRACTICAL: TIMETABLE_TEACHING_TYPE.PRACTICAL,
  PRACTICE: TIMETABLE_TEACHING_TYPE.PRACTICAL,
  LABORATORY: TIMETABLE_TEACHING_TYPE.LABORATORY,
  LAB: TIMETABLE_TEACHING_TYPE.LABORATORY,
  SEMINAR: TIMETABLE_TEACHING_TYPE.SEMINAR,
  EXAM: TIMETABLE_TEACHING_TYPE.EXAM,
};

const TEACHING_TYPE_LABEL_KEYS: Record<
  TimetableTeachingType | ScheduleEventType,
  { full: TranslationKey; short: TranslationKey }
> = {
  LECTURE: { full: 'timetable.typeLecture', short: 'timetable.typeLectureShort' },
  lecture: { full: 'timetable.typeLecture', short: 'timetable.typeLectureShort' },
  PRACTICAL: { full: 'timetable.typePractical', short: 'timetable.typePracticalShort' },
  practice: { full: 'timetable.typePractical', short: 'timetable.typePracticalShort' },
  LABORATORY: { full: 'timetable.typeLaboratory', short: 'timetable.typeLaboratoryShort' },
  lab: { full: 'timetable.typeLaboratory', short: 'timetable.typeLaboratoryShort' },
  SEMINAR: { full: 'timetable.typeSeminar', short: 'timetable.typeSeminarShort' },
  seminar: { full: 'timetable.typeSeminar', short: 'timetable.typeSeminarShort' },
  EXAM: { full: 'schedule.typeExam', short: 'schedule.typeExam' },
  exam: { full: 'schedule.typeExam', short: 'schedule.typeExam' },
  consultation: { full: 'schedule.typeOther', short: 'schedule.typeOther' },
};

/** Formats localized weekday names starting from Monday using UTC so results stay timezone-independent. */
export function getWeekdayNames(
  localeTag: string,
  format: 'short' | 'long',
  count: number,
): string[] {
  if (count <= 0) {
    return [];
  }

  const formatter = new Intl.DateTimeFormat(localeTag, { weekday: format, timeZone: 'UTC' });

  return Array.from({ length: count }, (_, index) => {
    const name = formatter.format(
      new Date(
        Date.UTC(REFERENCE_MONDAY_YEAR, REFERENCE_MONDAY_MONTH_INDEX, REFERENCE_MONDAY_DAY + index),
      ),
    );

    return name.charAt(0).toUpperCase() + name.slice(1);
  });
}

/** Formats a `YYYY-MM-DD` calendar date for display without shifting it by the local time zone. */
export function formatDateLabel(isoDate: string, localeTag: string): string {
  return new Intl.DateTimeFormat(localeTag, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${isoDate}T00:00:00Z`));
}

/** Builds select options for pairs 1..7 with localized bell-schedule ranges. */
export function buildPairOptions(
  formatMessage: FormatMessage,
): Array<{ value: string; label: string }> {
  return PAIR_NUMBERS.map((pair) => {
    const slot = PAIR_SCHEDULE[pair];

    return {
      value: String(pair),
      label: formatMessage('timetable.pairOptionLabel', {
        pair,
        start: slot.start,
        end: slot.end,
      }),
    };
  });
}

/** Whether a raw backend/UI teaching type string maps to a known teaching type. */
export function isKnownTeachingType(rawType: string): boolean {
  return Object.hasOwn(RAW_TEACHING_TYPE_MAP, rawType.trim().toUpperCase());
}

/** Normalizes raw backend/UI teaching type strings into canonical `TimetableTeachingType` values. */
export function normalizeTeachingType(rawType?: string): TimetableTeachingType {
  if (!rawType) {
    return TIMETABLE_TEACHING_TYPE.LECTURE;
  }

  return RAW_TEACHING_TYPE_MAP[rawType.trim().toUpperCase()] ?? TIMETABLE_TEACHING_TYPE.LECTURE;
}

/** Maps a canonical or schedule teaching type to its localized full or short translation key. */
export function getTeachingTypeLabelKey(
  type: TimetableTeachingType | ScheduleEventType,
  variant: 'full' | 'short',
): TranslationKey {
  return TEACHING_TYPE_LABEL_KEYS[type][variant];
}
