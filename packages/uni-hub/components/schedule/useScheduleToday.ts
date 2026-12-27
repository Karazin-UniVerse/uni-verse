import { useMemo, useSyncExternalStore } from 'react';
import { MS_PER_MINUTE } from '@core/constants/date';
import { formatKyivIsoDate, parseLocalDate } from './helpers';

function subscribeToMinutes(callback: () => void): () => void {
  const intervalId = setInterval(callback, MS_PER_MINUTE);

  return () => clearInterval(intervalId);
}

const getKyivToday = (): string => formatKyivIsoDate(new Date());

const getServerToday = (): null => null;

/** Today in Kyiv, where classes are held, as a local date; null during SSR and hydration. */
export function useScheduleToday(): Date | null {
  const isoDate = useSyncExternalStore(subscribeToMinutes, getKyivToday, getServerToday);

  return useMemo(() => (isoDate ? parseLocalDate(isoDate) : null), [isoDate]);
}
