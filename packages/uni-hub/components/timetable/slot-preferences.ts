import { SLOT_PREFERENCE, type SlotPreference } from '@core/constants/timetable';
import type { SlotPreferenceItem } from '@core/types/timetable';
import type { SlotPreferenceUpdate } from './TeacherSlotPreferences.types';
import styles from './TeacherSlotPreferences.module.scss';

export const PREFERENCE_TONE_CLASS: Readonly<Record<SlotPreference, string>> = {
  [SLOT_PREFERENCE.PREFERRED]: styles.preferred,
  [SLOT_PREFERENCE.UNDESIRABLE]: styles.undesirable,
};

/** Preferences that occur on a day, preferred first, for the day tab marks. */
export const getDayMarks = (slots: SlotPreferenceItem[], weekday: number): SlotPreference[] =>
  [SLOT_PREFERENCE.PREFERRED, SLOT_PREFERENCE.UNDESIRABLE].filter((preference) =>
    slots.some((slot) => slot.weekday === weekday && slot.preference === preference),
  );

export const countSlotPreferences = (
  slots: SlotPreferenceItem[],
): { preferred: number; undesirable: number } => ({
  preferred: slots.filter((slot) => slot.preference === SLOT_PREFERENCE.PREFERRED).length,
  undesirable: slots.filter((slot) => slot.preference === SLOT_PREFERENCE.UNDESIRABLE).length,
});

/** Neutral, then preferred, then undesirable, then neutral again. */
export const getNextSlotPreference = (current?: SlotPreference): SlotPreference | undefined => {
  if (current === undefined) {
    return SLOT_PREFERENCE.PREFERRED;
  }

  return current === SLOT_PREFERENCE.PREFERRED ? SLOT_PREFERENCE.UNDESIRABLE : undefined;
};

/** Replaces one slot's preference; no preference means neutral and removes the slot. */
export const setSlotPreference = ({
  slots,
  weekday,
  pair,
  preference,
}: SlotPreferenceUpdate): SlotPreferenceItem[] => {
  const remaining = slots.filter((slot) => slot.weekday !== weekday || slot.pair !== pair);

  return preference ? [...remaining, { weekday, pair, preference }] : remaining;
};

export const findSlotPreference = (
  slots: SlotPreferenceItem[],
  weekday: number,
  pair: number,
): SlotPreference | undefined =>
  slots.find((slot) => slot.weekday === weekday && slot.pair === pair)?.preference;

export const getPreferenceStateKey = (
  preference?: SlotPreference,
): 'preferences.preferred' | 'preferences.undesirable' | 'preferences.neutral' => {
  if (preference === SLOT_PREFERENCE.PREFERRED) {
    return 'preferences.preferred';
  }

  return preference === SLOT_PREFERENCE.UNDESIRABLE
    ? 'preferences.undesirable'
    : 'preferences.neutral';
};
