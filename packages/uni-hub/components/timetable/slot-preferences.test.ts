import { describe, expect, it } from 'vitest';
import {
  countSlotPreferences,
  findSlotPreference,
  getDayMarks,
  getNextSlotPreference,
  getPreferenceStateKey,
  setSlotPreference,
} from './slot-preferences';

describe('slot preferences', () => {
  it('cycles neutral, preferred, undesirable, neutral', () => {
    expect(getNextSlotPreference()).toBe('PREFERRED');
    expect(getNextSlotPreference('PREFERRED')).toBe('UNDESIRABLE');
    expect(getNextSlotPreference('UNDESIRABLE')).toBeUndefined();
  });

  it('replaces one slot and removes it when set to neutral', () => {
    const slots = [{ weekday: 1, pair: 1, preference: 'PREFERRED' as const }];
    const updated = setSlotPreference({ slots, weekday: 1, pair: 1, preference: 'UNDESIRABLE' });

    expect(updated).toEqual([{ weekday: 1, pair: 1, preference: 'UNDESIRABLE' }]);
    expect(findSlotPreference(updated, 1, 1)).toBe('UNDESIRABLE');
    expect(setSlotPreference({ slots: updated, weekday: 1, pair: 1 })).toEqual([]);
  });

  it('lists the marks of a day and counts preferences', () => {
    const slots = [
      { weekday: 2, pair: 1, preference: 'UNDESIRABLE' as const },
      { weekday: 2, pair: 3, preference: 'PREFERRED' as const },
      { weekday: 3, pair: 1, preference: 'PREFERRED' as const },
    ];

    expect(getDayMarks(slots, 2)).toEqual(['PREFERRED', 'UNDESIRABLE']);
    expect(getDayMarks(slots, 1)).toEqual([]);
    expect(countSlotPreferences(slots)).toEqual({ preferred: 2, undesirable: 1 });
  });

  it('maps a preference to its label key', () => {
    expect(getPreferenceStateKey('PREFERRED')).toBe('preferences.preferred');
    expect(getPreferenceStateKey('UNDESIRABLE')).toBe('preferences.undesirable');
    expect(getPreferenceStateKey()).toBe('preferences.neutral');
  });
});
