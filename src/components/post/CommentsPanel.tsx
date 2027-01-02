'use client';

import React, { useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { useMediaQuery } from '../../lib/useMediaQuery';
import { useModal } from '../../lib/useModal';
import { useSwipeToClose } from '../../lib/useSwipeToClose';
import Comments, { type CommentsProps } from './Comments';

type Props = Omit<CommentsProps, 'id' | 'panel' | 'autoFocus'> & { count: number; onClose: () => void };

const Title = ({ id, count, onClose }: { id: string; count: number; onClose: () => void }) => (
  <header className="comments-panel-head">
    <h2 id={id}>Comments{count > 0 && <span>{count}</span>}</h2>
    <button type="button" className="sinc-icon-btn" onClick={onClose} aria-label="Close comments"><X size={19} /></button>
  </header>
);

/** The comments of a post over the page: a sheet from below on phones, a panel at the side on wider screens. The page stays where it was. */
export default function CommentsPanel({ count, onClose, ...comments }: Props) {
  const id = useId();
  const panel = useRef<HTMLDivElement>(null);
  // On a phone the cursor in the box would bring up the keyboard, over the comments.
  const touch = useMediaQuery('(hover: none) and (pointer: coarse)');
  useModal(true, panel, onClose);
  useSwipeToClose(panel, onClose);
  return createPortal(
    // React passes events on to the card this was opened from, which would then open the post.
    <div className="comments-panel-layer" onClick={(e) => e.stopPropagation()} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={panel} className="comments-panel" role="dialog" aria-modal="true" aria-labelledby={id}>
        <Title id={id} count={count} onClose={onClose} />
        <Comments {...comments} id={`${id}-list`} panel autoFocus={!touch} />
      </div>
    </div>,
    document.body,
  );
}

/** The same next to a video, where both are used together. */
export function CommentsAside({ count, onClose, ...comments }: Props) {
  const id = useId();
  return (
    <aside className="comments-panel is-aside" aria-labelledby={id}>
      <Title id={id} count={count} onClose={onClose} />
      <Comments {...comments} id={`${id}-list`} panel autoFocus={false} />
    </aside>
  );
}
