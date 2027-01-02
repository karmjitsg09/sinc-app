'use client';

import React, { useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { useModal } from '../../lib/useModal';
import { useSwipeToClose } from '../../lib/useSwipeToClose';

interface DialogProps {
  open: boolean;
  title: string;
  description?: string;
  /** Leave out for a message that has to be answered: then there is no close button and Escape does nothing. */
  onClose?: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
  tone?: 'default' | 'danger';
}

/**
 * Accessible modal dialog: role=dialog, labelled, focus moves in on open and back to the
 * trigger on close, Tab stays inside, Escape and backdrop click close it.
 */
export default function Dialog({ open, title, description, onClose, children, footer, tone = 'default' }: DialogProps) {
  const titleId = useId();
  const descId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  useModal(open, panelRef, onClose);
  useSwipeToClose(panelRef, onClose, open);

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div className="sinc-dialog-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div
        ref={panelRef}
        className={`sinc-dialog${tone === 'danger' ? ' sinc-dialog-danger' : ''}${onClose ? ' can-swipe' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descId : undefined}
      >
        <div className="sinc-dialog-header">
          <h2 id={titleId} className="sinc-dialog-title">{title}</h2>
          {onClose && (
            <button type="button" className="sinc-icon-btn" onClick={onClose} aria-label="Close">
              <X size={18} />
            </button>
          )}
        </div>
        {description && <p id={descId} className="sinc-dialog-description">{description}</p>}
        <div className="sinc-dialog-body">{children}</div>
        {footer && <div className="sinc-dialog-footer">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}
