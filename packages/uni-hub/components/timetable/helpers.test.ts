import { describe, expect, it } from 'vitest';
import type { FormatMessage } from '@uni-hub/i18n/LanguageContext';
import {
  buildPreferenceIndex,
  buildPreviewSlots,
  countDayEvents,
  describeAdjustError,
  describeGenerationError,
  getEventWeekday,
  getRovingTargetIndex,
  getSlotPreference,
  getSourceWeekParity,
  getTargetBadges,
  getTeachingTypeKey,
  getTeachingTypeLabel,
  hasAdjustmentConflict,
} from './helpers';
import type { PreviewEvent } from './SchedulePreview.types';

const createEvent = (overrides: Partial<PreviewEvent>): PreviewEvent => ({
  id: 'event-1',
  teachingAssignmentId: 'assignment-1',
  disciplineTitle: 'Algorithms',
  teachingType: 'LECTURE',
  groupIds: ['group-1'],
  date: '2026-11-09',
  pair: 1,
  ...overrides,
});

describe('timetable preview helpers', () => {
  it('labels known teaching types and shows an unknown one as other', () => {
    const formatMessage: FormatMessage = (key) => key;

    expect(getTeachingTypeLabel('practical', formatMessage)).toBe('timetable.typePracticalShort');
    expect(getTeachingTypeLabel('consultation', formatMessage)).toBe('schedule.typeOther');
  });

  it('derives the weekday from the event date', () => {
    expect(getEventWeekday(createEvent({ date: '2026-11-09' }))).toBe(1);
    expect(getEventWeekday(createEvent({ date: '2026-11-14' }))).toBe(6);
    expect(getEventWeekday(createEvent({ date: '2026-11-15' }))).toBeNull();
  });

  it('places a multi-pair event into every pair it spans', () => {
    const slots = buildPreviewSlots([createEvent({ pairSpan: 2 })]);

    expect(slots.get('1-1')).toHaveLength(1);
    expect(slots.get('1-2')).toHaveLength(1);
    expect(countDayEvents(slots, 1)).toBe(1);
    expect(countDayEvents(slots, 2)).toBe(0);
  });

  it('shows one entry per assignment in a slot', () => {
    const slots = buildPreviewSlots([
      createEvent({ id: 'event-1' }),
      createEvent({ id: 'event-2', date: '2026-11-16' }),
    ]);

    expect(slots.get('1-1')).toHaveLength(1);
  });

  it('shows makeup Saturdays only when nothing else is scheduled', () => {
    const makeup = createEvent({ id: 'makeup', date: '2026-11-14', isMakeupSaturday: true });

    expect(buildPreviewSlots([createEvent({}), makeup]).has('6-1')).toBe(false);
    expect(buildPreviewSlots([makeup]).get('6-1')).toEqual([makeup]);
  });

  it('maps API and UI teaching types to one key', () => {
    expect(getTeachingTypeKey('PRACTICAL')).toBe('practice');
    expect(getTeachingTypeKey('LABORATORY')).toBe('lab');
    expect(getTeachingTypeKey('SEMINAR')).toBe('seminar');
    expect(getTeachingTypeKey('LECTURE')).toBe('lecture');
    expect(getTeachingTypeKey('EXAM')).toBe('lecture');
  });

  it('builds stream, group and subgroup badges from ids', () => {
    const formatMessage: FormatMessage = (key, values) => `${key}:${Object.values(values ?? {})}`;
    const groups = [
      { id: 'group-1', code: 'KS-11', subgroups: [{ id: 'sub-1', name: 'A' }] },
    ] as never;

    expect(
      getTargetBadges(
        createEvent({ streamName: 'CS', subgroupId: 'sub-1' }),
        groups,
        formatMessage,
      ),
    ).toEqual(['timetable.streamBadge:CS', 'KS-11', 'timetable.subgroupBadge:A']);
  });

  it('indexes slot preferences by teacher and slot', () => {
    const index = buildPreferenceIndex([
      {
        teacherId: 'teacher-1',
        semesterCalendarId: 'calendar-1',
        weekday: 1,
        pair: 2,
        preference: 'PREFERRED',
      },
    ]);

    expect(getSlotPreference(index, 'teacher-1', '1-2')).toBe('PREFERRED');
    expect(getSlotPreference(index, 'teacher-1', '1-3')).toBeUndefined();
    expect(getSlotPreference(index, undefined, '1-2')).toBeUndefined();
  });

  it('moves focus with arrows, Home and End, wrapping at the ends', () => {
    expect(getRovingTargetIndex('ArrowRight', 2, 3)).toBe(0);
    expect(getRovingTargetIndex('ArrowLeft', 0, 3)).toBe(2);
    expect(getRovingTargetIndex('Home', 2, 3)).toBe(0);
    expect(getRovingTargetIndex('End', 0, 3)).toBe(2);
    expect(getRovingTargetIndex('Enter', 0, 3)).toBeNull();
    expect(getRovingTargetIndex('ArrowRight', 0, 0)).toBeNull();
  });
});

describe('hasAdjustmentConflict', () => {
  const monday = createEvent({ id: 'monday', teachingAssignmentId: 'assignment-1' });
  const tuesday = createEvent({
    id: 'tuesday',
    teachingAssignmentId: 'assignment-2',
    date: '2026-11-10',
  });
  const base = {
    adjustingEvent: monday,
    events: [monday, tuesday],
    semesterStartDate: '2026-11-09',
    excludedDates: [],
  };

  it('flags a move onto a slot the group already uses', () => {
    expect(hasAdjustmentConflict({ ...base, targetWeekday: 2, targetPair: 1 })).toBe(true);
    expect(hasAdjustmentConflict({ ...base, targetWeekday: 2, targetPair: 2 })).toBe(false);
  });

  it('flags a move onto an excluded date', () => {
    expect(
      hasAdjustmentConflict({
        ...base,
        excludedDates: ['2026-11-11'],
        targetWeekday: 3,
        targetPair: 1,
      }),
    ).toBe(true);
  });
});

describe('error descriptions', () => {
  const formatMessage: FormatMessage = (key, values) =>
    values ? `${key}:${Object.values(values)}` : key;

  it('explains solver failures the dean can act on', () => {
    expect(describeGenerationError(new Error('TIMEOUT'), formatMessage)).toBe(
      'timetable.generateTimeout',
    );
    expect(describeGenerationError(new Error('boom'), formatMessage)).toBe(
      'timetable.generateErrorDetail:boom',
    );
    expect(describeGenerationError('x', formatMessage)).toBe('timetable.generateError');
  });

  it('explains adjust failures', () => {
    expect(describeAdjustError(new Error('SOURCE_DAY_REGENERATION_REQUIRED'), formatMessage)).toBe(
      'timetable.sourceDayRegenerationRequired',
    );
    expect(describeAdjustError('x', formatMessage)).toBe('timetable.adjustError');
  });
});

describe('source teaching-week parity', () => {
  it('derives parity from a missing day rather than its replacement Saturday', () => {
    expect(getSourceWeekParity('2026-12-21', '2026-09-07')).toBe('DENOMINATOR');
    expect(getSourceWeekParity('2026-12-14', '2026-09-07')).toBe('NUMERATOR');
    expect(getSourceWeekParity('2026-12-21', '2026-09-09')).toBe('NUMERATOR');
  });
});
