import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check } from 'lucide-react';
import clsx from 'clsx';
import type { DropdownOptionProps } from './Dropdown.types';
import styles from './DropdownOption.module.scss';

const TOOLTIP_OFFSET_PX = 8;
const TOOLTIP_VERTICAL_NUDGE_PX = 4;
const MIN_LEFT_SPACE_PX = 220;
const VIEWPORT_PADDING_PX = 12;
const TOOLTIP_HIDE_DELAY_MS = 120;

type TooltipPosition = {
  top: number;
  left: number;
  side: 'left' | 'top';
};

export const DropdownOption: React.FC<DropdownOptionProps> = ({
  children,
  isSelected,
  onSelect,
  icon,
  tabIndex,
  tooltip,
}) => {
  const [tooltipPosition, setTooltipPosition] = useState<TooltipPosition | null>(null);
  const tooltipRef = useRef<HTMLSpanElement | null>(null);
  const anchorRef = useRef<HTMLButtonElement | null>(null);
  const isHoveredRef = useRef(false);
  const isFocusedRef = useRef(false);
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tooltipId = useId();

  const clearHideTimer = (): void => {
    if (hideTimerRef.current !== null) {
      clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
  };

  useEffect(() => () => clearHideTimer(), []);

  useLayoutEffect(() => {
    if (!tooltipPosition || !tooltipRef.current || typeof window === 'undefined') {
      return;
    }

    const tooltipRect = tooltipRef.current.getBoundingClientRect();
    const tooltipWidth = tooltipRect.width;

    if (tooltipWidth <= 0) {
      return;
    }

    const clampedLeft =
      tooltipPosition.side === 'top'
        ? Math.max(
            VIEWPORT_PADDING_PX,
            Math.min(
              tooltipPosition.left,
              Math.max(VIEWPORT_PADDING_PX, window.innerWidth - tooltipWidth - VIEWPORT_PADDING_PX),
            ),
          )
        : Math.min(
            window.innerWidth - VIEWPORT_PADDING_PX,
            Math.max(tooltipWidth + VIEWPORT_PADDING_PX, tooltipPosition.left),
          );

    const clampedTop =
      tooltipPosition.side === 'top'
        ? Math.max(tooltipRect.height + VIEWPORT_PADDING_PX, tooltipPosition.top)
        : Math.max(
            tooltipRect.height / 2 + VIEWPORT_PADDING_PX,
            Math.min(
              tooltipPosition.top,
              window.innerHeight - tooltipRect.height / 2 - VIEWPORT_PADDING_PX,
            ),
          );

    if (clampedLeft !== tooltipPosition.left || clampedTop !== tooltipPosition.top) {
      setTooltipPosition((prev) =>
        prev ? { ...prev, left: clampedLeft, top: clampedTop } : prev,
      );
    }
  }, [tooltipPosition]);

  useEffect(() => {
    if (!tooltipPosition || typeof window === 'undefined') {
      return;
    }

    const updatePosition = (): void => {
      const anchor = anchorRef.current;

      if (!anchor) {
        return;
      }

      const rect = anchor.getBoundingClientRect();

      if (rect.bottom < 0 || rect.top > window.innerHeight) {
        setTooltipPosition(null);

        return;
      }

      showTooltip(anchor);
    };

    window.addEventListener('scroll', updatePosition, true);
    window.addEventListener('resize', updatePosition);

    return () => {
      window.removeEventListener('scroll', updatePosition, true);
      window.removeEventListener('resize', updatePosition);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [Boolean(tooltipPosition)]);

  const showTooltip = (target: HTMLElement): void => {
    if (!tooltip) {
      return;
    }

    const rect = target.getBoundingClientRect();

    if (rect.left >= MIN_LEFT_SPACE_PX) {
      setTooltipPosition({
        top: rect.top + rect.height / 2 + TOOLTIP_VERTICAL_NUDGE_PX,
        left: rect.left - TOOLTIP_OFFSET_PX,
        side: 'left',
      });

      return;
    }

    setTooltipPosition({
      top: rect.top - TOOLTIP_VERTICAL_NUDGE_PX,
      left: Math.max(VIEWPORT_PADDING_PX, rect.left),
      side: 'top',
    });
  };

  const hideTooltip = (): void => {
    clearHideTimer();
    isHoveredRef.current = false;
    isFocusedRef.current = false;
    setTooltipPosition(null);
  };

  const scheduleHoverLeave = (): void => {
    isHoveredRef.current = false;
    clearHideTimer();
    hideTimerRef.current = setTimeout(() => {
      hideTimerRef.current = null;

      if (!isFocusedRef.current) {
        setTooltipPosition(null);
      }
    }, TOOLTIP_HIDE_DELAY_MS);
  };

  const handleMouseEnter = (target: HTMLElement): void => {
    clearHideTimer();
    isHoveredRef.current = true;
    showTooltip(target);
  };

  const handleFocus = (target: HTMLElement): void => {
    clearHideTimer();
    isFocusedRef.current = true;
    showTooltip(target);
  };

  const handleBlur = (): void => {
    isFocusedRef.current = false;

    if (!isHoveredRef.current) {
      setTooltipPosition(null);
    }
  };

  const handleTooltipMouseEnter = (): void => {
    clearHideTimer();
    isHoveredRef.current = true;
  };

  const handleClick = (): void => {
    hideTooltip();
    onSelect();
  };

  return (
    <>
      <button
        ref={anchorRef}
        type="button"
        tabIndex={tabIndex}
        aria-pressed={isSelected}
        aria-describedby={tooltip && tooltipPosition ? tooltipId : undefined}
        className={clsx(styles.option, isSelected && styles.active)}
        onClick={handleClick}
        onMouseEnter={(event) => handleMouseEnter(event.currentTarget)}
        onMouseLeave={scheduleHoverLeave}
        onFocus={(event) => handleFocus(event.currentTarget)}
        onBlur={handleBlur}
      >
        {icon && (
          <span className={styles.icon} aria-hidden>
            {icon}
          </span>
        )}
        <span>{children}</span>
        {isSelected && <Check size={16} className={styles.check} aria-hidden />}
      </button>

      {tooltip &&
        tooltipPosition &&
        typeof document !== 'undefined' &&
        createPortal(
          <span
            ref={tooltipRef}
            id={tooltipId}
            role="tooltip"
            className={clsx(
              styles.tooltip,
              tooltipPosition.side === 'left' ? styles.tooltipLeft : styles.tooltipTop,
            )}
            style={{ top: tooltipPosition.top, left: tooltipPosition.left }}
            onMouseEnter={handleTooltipMouseEnter}
            onMouseLeave={scheduleHoverLeave}
            onMouseDown={(event) => event.stopPropagation()}
          >
            {tooltip}
          </span>,
          document.body,
        )}
    </>
  );
};

export default DropdownOption;
