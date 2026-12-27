import { describe, expect, it } from 'vitest';
import { getRovingTargetIndex } from './rovingFocus';

describe('roving focus helpers', () => {
  it('moves focus with arrows, Home and End, wrapping at the ends', () => {
    expect(getRovingTargetIndex('ArrowRight', 2, 3)).toBe(0);
    expect(getRovingTargetIndex('ArrowLeft', 0, 3)).toBe(2);
    expect(getRovingTargetIndex('Home', 2, 3)).toBe(0);
    expect(getRovingTargetIndex('End', 0, 3)).toBe(2);
    expect(getRovingTargetIndex('Enter', 0, 3)).toBeNull();
    expect(getRovingTargetIndex('ArrowRight', 0, 0)).toBeNull();
  });
});
