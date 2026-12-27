import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { usePopoverPlacement } from '../usePopoverPlacement';

function createElementWithRect(top: number, bottom: number): HTMLElement {
  const element = document.createElement('button');

  vi.spyOn(element, 'getBoundingClientRect').mockReturnValue({
    top,
    bottom,
    left: 0,
    right: 100,
    width: 100,
    height: bottom - top,
    x: 0,
    y: top,
    toJSON: () => ({}),
  });

  return element;
}

describe('usePopoverPlacement', () => {
  it('returns the initial placement before updatePlacement is called', () => {
    const { result } = renderHook(() => usePopoverPlacement('top-end'));

    expect(result.current.resolvedPlacement).toBe('top-end');
  });

  it('flips top-end to bottom-end when space above is cramped and space below is larger', () => {
    vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(800);

    const { result } = renderHook(() => usePopoverPlacement('top-end'));
    const trigger = createElementWithRect(40, 80);

    act(() => {
      result.current.updatePlacement(trigger);
    });

    expect(result.current.resolvedPlacement).toBe('bottom-end');
  });

  it('flips top-start to bottom-start when space above is cramped and space below is larger', () => {
    vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(800);

    const { result } = renderHook(() => usePopoverPlacement('top-start'));
    const trigger = createElementWithRect(40, 80);

    act(() => {
      result.current.updatePlacement(trigger);
    });

    expect(result.current.resolvedPlacement).toBe('bottom-start');
  });

  it('keeps top-end when there is sufficient space above', () => {
    vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(800);

    const { result } = renderHook(() => usePopoverPlacement('top-end'));
    const trigger = createElementWithRect(200, 240);

    act(() => {
      result.current.updatePlacement(trigger);
    });

    expect(result.current.resolvedPlacement).toBe('top-end');
  });

  it('keeps bottom-end unchanged even near the top of the viewport', () => {
    vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(800);

    const { result } = renderHook(() => usePopoverPlacement('bottom-end'));
    const trigger = createElementWithRect(40, 80);

    act(() => {
      result.current.updatePlacement(trigger);
    });

    expect(result.current.resolvedPlacement).toBe('bottom-end');
  });
});
