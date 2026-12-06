import React, { useId, useRef, useState } from 'react';
import clsx from 'clsx';
import { useClickOutside } from '../../../hooks/useClickOutside';
import { useEscapeKey } from '../../../hooks/useEscapeKey';
import { usePopoverPlacement } from '../../../hooks/usePopoverPlacement';
import type { DropdownProps, DropdownTriggerProps } from './Dropdown.types';
import styles from './Dropdown.module.scss';

export const Dropdown: React.FC<DropdownProps> = ({
  children,
  renderTrigger,
  className,
  panelClassName,
  width,
  isFullWidth = false,
  isPadded = false,
  isOverflowVisible = false,
  placement = 'bottom-end',
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const [triggerElement, setTriggerElement] = useState<HTMLElement | null>(null);
  const { resolvedPlacement, updatePlacement } = usePopoverPlacement(placement);
  const panelId = useId();

  const close = (): void => {
    setIsOpen(false);
    triggerElement?.focus();
  };

  useClickOutside(containerRef, () => setIsOpen(false), { enabled: isOpen });
  useEscapeKey(close, { enabled: isOpen });

  const triggerProps: DropdownTriggerProps = {
    onClick: (event) => {
      if (!isOpen) {
        updatePlacement(event.currentTarget);
      }

      setTriggerElement(event.currentTarget);
      setIsOpen((prev) => !prev);
    },
    'aria-expanded': isOpen,
    'aria-controls': isOpen ? panelId : undefined,
  };

  return (
    <div
      ref={containerRef}
      onBlur={(event) => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) {
          setIsOpen(false);
        }
      }}
      className={clsx(styles.dropdown, isFullWidth && styles.fullWidth, className)}
    >
      {renderTrigger(triggerProps, isOpen)}

      {isOpen && (
        <div
          id={panelId}
          tabIndex={-1}
          className={clsx(
            styles.panel,
            styles[resolvedPlacement],
            isPadded && styles.padded,
            isOverflowVisible && styles.overflowVisible,
            panelClassName,
          )}
          style={
            width
              ? ({
                  '--dropdown-width': typeof width === 'number' ? `${width}px` : width,
                } as React.CSSProperties)
              : undefined
          }
        >
          {typeof children === 'function' ? children(close) : children}
        </div>
      )}
    </div>
  );
};

export default Dropdown;
