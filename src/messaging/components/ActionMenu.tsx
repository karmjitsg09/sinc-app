'use client';

import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { LucideIcon } from 'lucide-react';
import { useSwipeToClose } from '../../lib/useSwipeToClose';

export interface MenuAction {
  label: string;
  icon: LucideIcon;
  onSelect: () => void;
  danger?: boolean;
}

export interface MenuAnchor {
  x: number;
  y: number;
}

interface Props {
  anchor: MenuAnchor;
  label: string;
  actions: MenuAction[];
  onClose: () => void;
  /** Shown above the actions, e.g. quick reactions. */
  header?: React.ReactNode;
}

export const anchorBelow = (el: Element): MenuAnchor => {
  const r = el.getBoundingClientRect();
  return { x: r.left, y: r.bottom + 4 };
};

/** Menu at a point on wide screens, a bottom sheet on phones. Arrow keys move, Escape closes, focus returns. */
export default function ActionMenu({ anchor, label, actions, onClose, header }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const close = useRef(onClose);
  const pressed = useRef(false);
  useSwipeToClose(ref, onClose);
  useEffect(() => {
    close.current = onClose;
  });

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const { offsetWidth: w, offsetHeight: h } = el;
    setPos({
      left: Math.max(8, Math.min(anchor.x, window.innerWidth - w - 8)),
      top: anchor.y + h + 8 > window.innerHeight ? Math.max(8, Math.min(anchor.y, window.innerHeight) - h - 8) : anchor.y,
    });
  }, [anchor]);

  useEffect(() => {
    const el = ref.current;
    const trigger = document.activeElement as HTMLElement | null;
    const items = () => Array.from(el?.querySelectorAll<HTMLElement>('button') ?? []);
    items()[0]?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      const list = items();
      const at = list.indexOf(document.activeElement as HTMLElement);
      const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
      if (step) list[(at + step + list.length) % list.length]?.focus();
      else if (e.key === 'Home') list[0]?.focus();
      else if (e.key === 'End') list[list.length - 1]?.focus();
      else if (e.key === 'Escape' || e.key === 'Tab') close.current();
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    const onResize = () => close.current();
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', onResize);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      window.removeEventListener('resize', onResize);
      // Leave focus alone if the chosen action already moved it (a dialog, the composer).
      if (!document.activeElement || document.activeElement === document.body) trigger?.focus?.({ preventScroll: true });
    };
  }, []);

  return createPortal(
    <div
      className="chat-menu-layer"
      onPointerDown={(e) => {
        pressed.current = true;
        if (e.target === e.currentTarget) onClose();
      }}
      // Lifting the finger after a long press clicks whatever now lies under it. Only a press that began here counts.
      onClickCapture={(e) => {
        if (e.detail > 0 && !pressed.current) e.stopPropagation();
      }}
      // Android sends this at the end of the long press that opened the menu.
      onContextMenu={(e) => e.preventDefault()}
    >
      <div ref={ref} className="chat-menu" role="menu" aria-label={label} style={pos ?? { visibility: 'hidden' }}>
        {header}
        {actions.map((a) => (
          <button key={a.label} type="button" role="menuitem" className={a.danger ? 'is-danger' : undefined} onClick={() => { onClose(); a.onSelect(); }}>
            <a.icon size={18} aria-hidden="true" />
            {a.label}
          </button>
        ))}
      </div>
    </div>,
    document.body,
  );
}
