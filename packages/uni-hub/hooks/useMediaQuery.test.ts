import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import { BREAKPOINTS } from '@core/constants/breakpoints';
import { useMediaQuery } from './useMediaQuery';

describe('useMediaQuery hook', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('should return serverFallback when matchMedia is not matching', () => {
    const { result } = renderHook(() => useMediaQuery(BREAKPOINTS.md, 'less', false));

    expect(result.current).toBe(false);
  });

  it('should respect true serverFallback', () => {
    const { result } = renderHook(() => useMediaQuery(BREAKPOINTS.md, 'wider', true));

    expect(result.current).toBe(true);
  });

  it('should support readable comparison-first signature', () => {
    const { result: mobileResult } = renderHook(() => useMediaQuery('less', BREAKPOINTS.md, false));
    const { result: desktopResult } = renderHook(() =>
      useMediaQuery('wider', BREAKPOINTS.md, true),
    );

    expect(mobileResult.current).toBe(false);
    expect(desktopResult.current).toBe(true);
  });

  it('should handle raw query string with fallback', () => {
    const { result } = renderHook(() => useMediaQuery('(min-width: 1024px)', true));

    expect(result.current).toBe(true);
  });

  // Must match the narrower-than and wider-than mixins in packages/ui/breakpoints.scss.
  it.each([
    { comparison: 'less', expectedQuery: `(max-width: ${BREAKPOINTS.md - 1}px)` },
    { comparison: 'wider', expectedQuery: `(min-width: ${BREAKPOINTS.md}px)` },
  ] as const)(
    'should query $expectedQuery for "$comparison" in both argument orders',
    ({ comparison, expectedQuery }) => {
      const matchMedia = vi.spyOn(window, 'matchMedia');

      renderHook(() => [
        useMediaQuery(comparison, BREAKPOINTS.md),
        useMediaQuery(BREAKPOINTS.md, comparison),
      ]);

      expect(new Set(matchMedia.mock.calls.flat())).toEqual(new Set([expectedQuery]));
    },
  );

  it('should default to "less" when the comparison is omitted', () => {
    const matchMedia = vi.spyOn(window, 'matchMedia');

    renderHook(() => useMediaQuery(BREAKPOINTS.md));

    expect(matchMedia).toHaveBeenCalledWith(`(max-width: ${BREAKPOINTS.md - 1}px)`);
  });

  it('should pass a raw query string to matchMedia unchanged', () => {
    const matchMedia = vi.spyOn(window, 'matchMedia');

    renderHook(() => useMediaQuery('(max-width: 768px)'));

    expect(matchMedia).toHaveBeenCalledWith('(max-width: 768px)');
  });
});
