import { useEffect, useRef, type RefObject } from 'react';

const FOCUSABLE = 'button, [href], input, textarea, select, [tabindex]:not([tabindex="-1"])';
/** Open windows, the top one last. Only the top one answers the keyboard. */
const open: object[] = [];

/**
 * What every window over the page needs: focus moves in and back again afterwards, Tab stays
 * inside, Escape closes, and the page behind does not scroll. A part inside that uses Escape
 * itself (an open list) marks itself with data-own-escape.
 */
export function useModal(isOpen: boolean, panelRef: RefObject<HTMLElement | null>, onClose?: () => void) {
  // Kept in a ref so a new onClose from a re-rendering parent does not re-run the focus effect mid-typing.
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  });

  useEffect(() => {
    if (!isOpen) return;
    const me = {};
    open.push(me);
    const returnTo = document.activeElement as HTMLElement | null;
    const panel = panelRef.current;
    const focusables = () => [...(panel?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])].filter((el) => !el.hasAttribute('disabled') && el.getClientRects().length);
    (panel?.querySelector<HTMLElement>('[data-autofocus]') ?? focusables()[1] ?? focusables()[0])?.focus();

    const onKey = (e: KeyboardEvent) => {
      if (open[open.length - 1] !== me) return;
      if (e.key === 'Escape') {
        if ((e.target as Element).closest?.('[data-own-escape]')) return;
        e.stopPropagation();
        closeRef.current?.();
      } else if (e.key === 'Tab') {
        const items = focusables();
        if (!items.length) return;
        const first = items[0];
        const last = items[items.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener('keydown', onKey, true);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      open.splice(open.indexOf(me), 1);
      document.removeEventListener('keydown', onKey, true);
      document.body.style.overflow = prevOverflow;
      returnTo?.focus?.();
    };
  }, [isOpen, panelRef]);
}
