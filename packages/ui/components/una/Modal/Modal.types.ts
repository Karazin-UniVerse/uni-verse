import type { ReactNode } from 'react';

export type ModalProps = {
  children: ReactNode;
  onClose: () => void;
  open: boolean;
  ariaLabel?: string;
  className?: string;
  closeLabel?: string;
  title?: ReactNode;
  description?: ReactNode;
  /**
   * Footer action row rendered outside the scrollable body.
   * On mobile (`narrower-than('md')`), items stack via `flex-direction: column-reverse` so the
   * last DOM child (typically the primary action) appears visually on top while preserving DOM tab order.
   */
  footer?: ReactNode;
  closeButton?: boolean;
  closeOnClickOutside?: boolean;
  closeOnEscape?: boolean;
  lockScroll?: boolean;
  restoreFocus?: boolean;
  trapFocus?: boolean;
  width?: number | string;
};
