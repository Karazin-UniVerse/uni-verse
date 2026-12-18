import type { KeyboardEvent } from 'react';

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
