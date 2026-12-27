import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { MS_PER_MINUTE } from '@core/constants/date';
import { toLocalDateKey } from '@uni-hub/utils/gamification';
import { useScheduleToday } from './useScheduleToday';

describe('useScheduleToday', () => {
  const originalTimeZone = process.env.TZ;

  afterEach(() => {
    vi.useRealTimers();

    if (originalTimeZone === undefined) {
      delete process.env.TZ;
    } else {
      process.env.TZ = originalTimeZone;
    }
  });

  it('follows the Kyiv date, not the browser date, and updates at Kyiv midnight', () => {
    process.env.TZ = 'America/New_York';
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-11T21:59:30Z'));

    const { result } = renderHook(() => useScheduleToday());

    expect(result.current && toLocalDateKey(result.current)).toBe('2026-11-11');

    act(() => {
      vi.advanceTimersByTime(MS_PER_MINUTE);
    });

    expect(result.current && toLocalDateKey(result.current)).toBe('2026-11-12');
  });
});
