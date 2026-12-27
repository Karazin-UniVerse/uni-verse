import { useCallback, useState } from 'react';
import type { PopoverPlacement } from '../components/una/Popover/Popover.types';

const MIN_SPACE_ABOVE = 110;

const FLIPPED_DOWN: Partial<Record<PopoverPlacement, PopoverPlacement>> = {
  'top-end': 'bottom-end',
  'top-start': 'bottom-start',
};

function resolvePlacement(
  placement: PopoverPlacement,
  rect: DOMRect,
  windowHeight: number,
): PopoverPlacement {
  const spaceAbove = rect.top;
  const spaceBelow = windowHeight - rect.bottom;
  const isCramped = spaceAbove < MIN_SPACE_ABOVE && spaceBelow > spaceAbove;

  return (isCramped && FLIPPED_DOWN[placement]) || placement;
}

type UsePopoverPlacementResult = {
  resolvedPlacement: PopoverPlacement;
  updatePlacement: (element: HTMLElement) => void;
};

export function usePopoverPlacement(placement: PopoverPlacement): UsePopoverPlacementResult {
  const [resolvedPlacement, setResolvedPlacement] = useState<PopoverPlacement>(placement);

  const updatePlacement = useCallback(
    (element: HTMLElement): void => {
      setResolvedPlacement(
        resolvePlacement(placement, element.getBoundingClientRect(), window.innerHeight),
      );
    },
    [placement],
  );

  return { resolvedPlacement, updatePlacement };
}
