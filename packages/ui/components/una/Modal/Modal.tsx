import React, { useId, useRef } from 'react';
import clsx from 'clsx';
import { X } from 'lucide-react';
import { useClickOutside } from '../../../hooks/useClickOutside';
import { useEscapeKey } from '../../../hooks/useEscapeKey';
import { useFocusTrap } from '../../../hooks/useFocusTrap';
import { useScrollLock } from '../../../hooks/useScrollLock';
import type { ModalProps } from './Modal.types';
import styles from './Modal.module.scss';

export const Modal: React.FC<ModalProps> = ({
  children,
  onClose,
  open,
  ariaLabel,
  className,
  closeLabel,
  title,
  description,
  footer,
  closeButton = true,
  closeOnClickOutside = true,
  closeOnEscape = true,
  lockScroll = true,
  restoreFocus = true,
  trapFocus = true,
  width = 700,
}) => {
  const titleId = useId();
  const descriptionId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);

  useClickOutside(dialogRef, onClose, {
    enabled: open && closeOnClickOutside,
  });

  useEscapeKey(onClose, {
    enabled: open && closeOnEscape,
  });

  useScrollLock(open && lockScroll);

  useFocusTrap(dialogRef, {
    enabled: open && trapFocus,
    restoreFocus,
  });

  if (!open) {
    return null;
  }

  const dialogAriaLabel = title ? undefined : ariaLabel;

  return (
    <div className={styles.overlay}>
      <div className={styles.backdrop} aria-hidden="true" />
      <dialog
        ref={dialogRef}
        className={`${styles.dialog} ${className ?? ''}`}
        style={
          {
            '--modal-dialog-width': typeof width === 'number' ? `${width}px` : width,
          } as React.CSSProperties
        }
        open
        aria-modal="true"
        aria-labelledby={title ? titleId : undefined}
        aria-describedby={description ? descriptionId : undefined}
        aria-label={dialogAriaLabel}
        tabIndex={-1}
      >
        {(title || description || closeButton) && (
          <div className={styles.header}>
            {(title || description) && (
              <div className={styles.heading}>
                {title && (
                  <h3 id={titleId} className={styles.title}>
                    {title}
                  </h3>
                )}
                {description && (
                  <div id={descriptionId} className={styles.description}>
                    {description}
                  </div>
                )}
              </div>
            )}
            {closeButton && (
              <button
                type="button"
                className={styles.closeBtn}
                onClick={onClose}
                aria-label={closeLabel}
                title={closeLabel}
              >
                <X size={18} />
              </button>
            )}
          </div>
        )}
        <div className={clsx(styles.body, footer && styles.bodyWithFooter)}>{children}</div>
        {footer && <div className={styles.footer}>{footer}</div>}
      </dialog>
    </div>
  );
};

export default Modal;
