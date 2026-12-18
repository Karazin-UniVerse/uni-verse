import type { KeyboardEvent } from 'react';
import { DAYS_PER_WEEK, ISO_DATE_LENGTH, MS_PER_DAY } from '@core/constants/date';
import {
  ADJUST_SLOT_ERROR,
  GENERATE_TIMETABLE_ERROR,
  SLOT_PREFERENCE,
  TIMETABLE_TEACHING_TYPE,
  TIMETABLE_WEEK_PARITY,
  TIMETABLE_WEEKDAY,
  type SlotPreference,
  type TimetableTeachingType,
  type TimetableWeekParity,
} from '@core/constants/timetable';
import type { AcademicGroupResponse } from '@core/types/academic-groups';
import type { ScheduledEvent, TeacherSlotPreference } from '@core/types/timetable';
import {
  formatIsoDate,
  getEventSpan,
  isPairNumber,
  moveWithinTeachingWeek,
  parseIsoDate,
} from '@core/utils/timetable/calendar';
import { checkTimetableConflicts, getPrecedenceConflicts } from '@core/utils/timetable/conflicts';
import type { FormatMessage } from '@uni-hub/i18n/LanguageContext';
import {
  getTeachingTypeLabelKey,
  isKnownTeachingType,
  normalizeTeachingType,
  PAIR_NUMBERS,
} from '@uni-hub/utils/timetable';
import type { PreferenceIndex, PreviewEvent, TeachingTypeKey } from './SchedulePreview.types';

export const PREVIEW_DAYS = [
  TIMETABLE_WEEKDAY.MONDAY,
  TIMETABLE_WEEKDAY.TUESDAY,
  TIMETABLE_WEEKDAY.WEDNESDAY,
  TIMETABLE_WEEKDAY.THURSDAY,
  TIMETABLE_WEEKDAY.FRIDAY,
  TIMETABLE_WEEKDAY.SATURDAY,
] as const;

export const DAY_LABEL_KEYS = [
  'timetable.dayMon',
  'timetable.dayTue',
  'timetable.dayWed',
  'timetable.dayThu',
  'timetable.dayFri',
  'timetable.daySat',
] as const;

const TEACHING_TYPE_KEY_MAP: Readonly<Record<TimetableTeachingType, TeachingTypeKey>> = {
  [TIMETABLE_TEACHING_TYPE.LECTURE]: 'lecture',
  [TIMETABLE_TEACHING_TYPE.PRACTICAL]: 'practice',
  [TIMETABLE_TEACHING_TYPE.LABORATORY]: 'lab',
  [TIMETABLE_TEACHING_TYPE.SEMINAR]: 'seminar',
  // The preview has four colour tones; an exam is a whole-stream sitting, so it takes the lecture tone.
  [TIMETABLE_TEACHING_TYPE.EXAM]: 'lecture',
};

const isPreviewWeekday = (day: number): boolean =>
  day >= TIMETABLE_WEEKDAY.MONDAY && day <= TIMETABLE_WEEKDAY.SATURDAY;

export const getEventWeekday = (event: ScheduledEvent): number | null => {
  const dateMs = parseIsoDate(event.date.slice(0, ISO_DATE_LENGTH));
  const day = dateMs === null ? Number.NaN : new Date(dateMs).getUTCDay();

  return isPreviewWeekday(day) ? day : null;
};

const getEventDedupeKey = (event: PreviewEvent): string => {
  if (event.teachingAssignmentId) {
    return event.teachingAssignmentId;
  }

  const groupPart = event.groupIds.join(',');

  return `${event.disciplineTitle}|${event.teachingType}|${event.teacherId}|${groupPart}|${event.subgroupId ?? ''}|${event.streamId ?? ''}`;
};

type RegisterSlotParams = {
  slots: Map<string, PreviewEvent[]>;
  seenPerSlot: Map<string, Set<string>>;
  slotKey: string;
  dedupeKey: string;
  event: PreviewEvent;
};

const registerEventInSlot = ({
  slots,
  seenPerSlot,
  slotKey,
  dedupeKey,
  event,
}: RegisterSlotParams): void => {
  const seen = seenPerSlot.get(slotKey) ?? new Set<string>();

  seenPerSlot.set(slotKey, seen);

  if (seen.has(dedupeKey)) {
    return;
  }

  seen.add(dedupeKey);

  const list = slots.get(slotKey) ?? [];

  list.push(event);
  slots.set(slotKey, list);
};

export const buildPreviewSlots = (events: PreviewEvent[]): Map<string, PreviewEvent[]> => {
  const slots = new Map<string, PreviewEvent[]>();
  const seenPerSlot = new Map<string, Set<string>>();
  const hasRegularEvents = events.some((event) => !event.isMakeupSaturday);

  for (const event of events) {
    // The preview is one typical week; makeup Saturdays repeat weekday classes, so they only show when nothing else is scheduled.
    if (hasRegularEvents && event.isMakeupSaturday) {
      continue;
    }

    const weekday = getEventWeekday(event);

    if (!weekday) {
      continue;
    }

    const dedupeKey = getEventDedupeKey(event);

    for (let offset = 0; offset < getEventSpan(event); offset += 1) {
      const pair = event.pair + offset;

      if (!isPairNumber(pair)) {
        continue;
      }

      registerEventInSlot({
        slots,
        seenPerSlot,
        slotKey: `${weekday}-${pair}`,
        dedupeKey,
        event,
      });
    }
  }

  return slots;
};

/** Counts classes, not pairs: a two-pair class is one class. */
export const countDayEvents = (slots: Map<string, PreviewEvent[]>, weekday: number): number =>
  new Set(PAIR_NUMBERS.flatMap((pair) => slots.get(`${weekday}-${pair}`) ?? [])).size;

export const getTeachingTypeKey = (type: string): TeachingTypeKey =>
  TEACHING_TYPE_KEY_MAP[normalizeTeachingType(type)];

// An unknown backend type reads as "Other", never as a lecture.
export const getTeachingTypeLabel = (type: string, formatMessage: FormatMessage): string =>
  formatMessage(
    getTeachingTypeLabelKey(
      isKnownTeachingType(type) ? normalizeTeachingType(type) : 'consultation',
      'short',
    ),
  );

const resolveSubgroupName = (
  rawSubgroup: string,
  academicGroups: AcademicGroupResponse[],
): string => {
  for (const group of academicGroups) {
    const matched = group.subgroups?.find(
      (sub) => sub.id === rawSubgroup || sub.name === rawSubgroup,
    );

    if (matched) {
      return matched.name;
    }
  }

  return rawSubgroup;
};

export const getTargetBadges = (
  event: PreviewEvent,
  academicGroups: AcademicGroupResponse[],
  formatMessage: FormatMessage,
): string[] => {
  const badges: string[] = [];

  if (event.streamName || event.streamId) {
    badges.push(
      formatMessage('timetable.streamBadge', {
        stream: event.streamName || event.streamId || '',
      }),
    );
  }

  const rawGroups = event.groupIds;

  if (rawGroups.length > 0) {
    const resolvedGroups = rawGroups.map((groupId) => {
      const matched = academicGroups.find(
        (group) => group.id === groupId || group.code === groupId,
      );

      return matched?.code ?? groupId;
    });

    badges.push(resolvedGroups.join(', '));
  }

  const rawSubgroup = event.subgroupName || event.subgroupId;

  if (rawSubgroup) {
    badges.push(
      formatMessage('timetable.subgroupBadge', {
        subgroup: resolveSubgroupName(rawSubgroup, academicGroups),
      }),
    );
  }

  return badges;
};

export const buildPreferenceIndex = (preferences: TeacherSlotPreference[]): PreferenceIndex => {
  const index: PreferenceIndex = new Map();

  for (const { teacherId, weekday, pair, preference } of preferences) {
    const slots = index.get(teacherId) ?? new Map<string, SlotPreference>();

    slots.set(`${weekday}-${pair}`, preference);
    index.set(teacherId, slots);
  }

  return index;
};

export const getSlotPreference = (
  index: PreferenceIndex,
  teacherId: string | undefined,
  slotKey: string,
): SlotPreference | undefined => (teacherId ? index.get(teacherId)?.get(slotKey) : undefined);

type PreviewEventFlagsParams = {
  event: PreviewEvent;
  slotKey: string;
  preferences: PreferenceIndex;
  highlightTeacherId?: string;
};

/** Dims other teachers' classes and marks classes in a slot their teacher marked undesirable. */
export const getPreviewEventFlags = ({
  event,
  slotKey,
  preferences,
  highlightTeacherId,
}: PreviewEventFlagsParams): { isDimmed: boolean; isUndesirable: boolean } => ({
  isDimmed: Boolean(highlightTeacherId) && event.teacherId !== highlightTeacherId,
  isUndesirable:
    getSlotPreference(preferences, event.teacherId, slotKey) === SLOT_PREFERENCE.UNDESIRABLE,
});

export function getSourceWeekParity(
  sourceDate: string,
  semesterStartDate: string,
): TimetableWeekParity {
  const sourceMs = parseIsoDate(sourceDate.slice(0, ISO_DATE_LENGTH));
  const startMs = parseIsoDate(semesterStartDate.slice(0, ISO_DATE_LENGTH));

  if (sourceMs === null || startMs === null) {
    return TIMETABLE_WEEK_PARITY.NUMERATOR;
  }

  const week = Math.max(0, Math.floor((sourceMs - startMs) / (DAYS_PER_WEEK * MS_PER_DAY)));

  return week % 2 === 0 ? TIMETABLE_WEEK_PARITY.NUMERATOR : TIMETABLE_WEEK_PARITY.DENOMINATOR;
}

export type HasAdjustmentConflictParams = {
  adjustingEvent: PreviewEvent | null;
  events: ScheduledEvent[] | undefined;
  semesterStartDate: string | undefined;
  excludedDates: string[] | undefined;
  targetWeekday: number;
  targetPair: number;
};

export function hasAdjustmentConflict({
  adjustingEvent,
  events,
  semesterStartDate,
  excludedDates,
  targetWeekday,
  targetPair,
}: HasAdjustmentConflictParams): boolean {
  if (!adjustingEvent || !events || !semesterStartDate) {
    return false;
  }

  const startMs = parseIsoDate(semesterStartDate.slice(0, ISO_DATE_LENGTH));

  if (startMs === null) {
    return false;
  }

  const adjustingWeekday = getEventWeekday(adjustingEvent);
  const excluded = new Set(excludedDates);
  const projected = events.map((event) => {
    if (
      event.teachingAssignmentId !== adjustingEvent.teachingAssignmentId ||
      getEventWeekday(event) !== adjustingWeekday ||
      event.pair !== adjustingEvent.pair
    ) {
      return event;
    }

    const eventMs = parseIsoDate(event.date.slice(0, ISO_DATE_LENGTH));

    if (eventMs === null) {
      return event;
    }

    const movedDate = formatIsoDate(moveWithinTeachingWeek(startMs, eventMs, targetWeekday));

    return { ...event, date: movedDate, pair: targetPair };
  });

  if (projected.some((event, index) => event !== events[index] && excluded.has(event.date))) {
    return true;
  }

  const report = checkTimetableConflicts({ events: projected });

  return (
    !report.isValid ||
    getPrecedenceConflicts(report, new Set(projected.map((event) => event.id))).length > 0
  );
}

/** Solver failures the dean can act on get their own explanation; the rest keep the server text. */
export function describeGenerationError(failure: unknown, formatMessage: FormatMessage): string {
  const message = failure instanceof Error ? failure.message : '';

  if (message.includes(GENERATE_TIMETABLE_ERROR.TIMEOUT)) {
    return formatMessage('timetable.generateTimeout');
  }

  if (message.includes(GENERATE_TIMETABLE_ERROR.INVALID_INPUT)) {
    return formatMessage('timetable.generateInvalidInput');
  }

  if (message.includes(GENERATE_TIMETABLE_ERROR.NO_FEASIBLE_SOLUTION)) {
    return formatMessage('timetable.generateNoSolution');
  }

  return message
    ? formatMessage('timetable.generateErrorDetail', { message })
    : formatMessage('timetable.generateError');
}

export function describeAdjustError(failure: unknown, formatMessage: FormatMessage): string {
  if (!(failure instanceof Error)) {
    return formatMessage('timetable.adjustError');
  }

  if (failure.message.includes(ADJUST_SLOT_ERROR.SOURCE_DAY_REGENERATION_REQUIRED)) {
    return formatMessage('timetable.sourceDayRegenerationRequired');
  }

  return failure.message || formatMessage('timetable.adjustError');
}

export function getRovingTargetIndex(
  key: string,
  currentIndex: number,
  length: number,
): number | null {
  if (length <= 0) {
    return null;
  }

  const lastIndex = length - 1;
  const targetIndexByKey: Record<string, number> = {
    ArrowRight: currentIndex === lastIndex ? 0 : currentIndex + 1,
    ArrowLeft: currentIndex === 0 ? lastIndex : currentIndex - 1,
    Home: 0,
    End: lastIndex,
  };

  return targetIndexByKey[key] ?? null;
}

const ROVING_CONTAINER_BY_ROLE: Readonly<Record<string, string>> = {
  tab: 'tablist',
  radio: 'radiogroup',
};

// Radio groups also follow the vertical arrows; tabs here are horizontal only.
const RADIO_DIRECTION_KEYS: Readonly<Record<string, string>> = {
  ArrowDown: 'ArrowRight',
  ArrowUp: 'ArrowLeft',
};

type RovingKeyDownParams = {
  event: KeyboardEvent<HTMLElement>;
  currentIndex: number;
  count: number;
  onMove: (targetIndex: number) => void;
};

/** Arrow, Home and End keys move the selection and focus inside a tablist or radiogroup. */
export function handleRovingKeyDown({
  event,
  currentIndex,
  count,
  onMove,
}: RovingKeyDownParams): void {
  const role = event.currentTarget.getAttribute('role') ?? '';
  const key = role === 'radio' ? (RADIO_DIRECTION_KEYS[event.key] ?? event.key) : event.key;
  const targetIndex = getRovingTargetIndex(key, currentIndex, count);
  const container = event.currentTarget.closest(`[role="${ROVING_CONTAINER_BY_ROLE[role]}"]`);

  if (targetIndex === null || !container) {
    return;
  }

  event.preventDefault();
  onMove(targetIndex);
  container.querySelectorAll<HTMLElement>(`[role="${role}"]`)[targetIndex]?.focus();
}
