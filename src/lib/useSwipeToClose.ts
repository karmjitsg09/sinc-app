import { type RefObject, useEffect, useRef } from 'react';

/** Faster than this downwards (px per ms), a short flick is enough. */
const FLICK = 0.4;
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Something between the finger and the sheet that can still be scrolled up: then the finger scrolls that. */
const scrolled = (target: Element, sheet: Element) => {
  for (let el: Element | null = target; el && el !== sheet.parentElement; el = el.parentElement) if (el.scrollTop > 0) return true;
  return false;
};

/**
 * A panel that lies at the bottom of a phone screen can be pulled down with a finger to close it. It stays under the finger,
 * can be caught again while it moves, and goes back when it was not pulled far or fast enough. Its close button stays.
 */
export function useSwipeToClose(ref: RefObject<HTMLElement | null>, onClose: (() => void) | undefined, open = true): void {
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });
  const closable = open && !!onClose;

  useEffect(() => {
    const sheet = ref.current;
    if (!closable || !sheet) return;
    let touch: { id: number; x: number; y: number; from: number } | null = null;
    let pulling = false;
    let at = 0;
    let moves: [time: number, y: number][] = [];
    let timer: ReturnType<typeof setTimeout> | undefined;

    const place = (y: number, ms = 0) => {
      at = y;
      sheet.style.transition = ms ? `translate ${ms}ms cubic-bezier(0.22, 1, 0.36, 1)` : 'none';
      sheet.style.translate = `0 ${y}px`;
    };
    /** The dimmed page behind the sheet clears while the sheet leaves. */
    const dim = (on: boolean, ms = 0) => {
      const behind = sheet.parentElement!;
      behind.style.transition = ms ? `background-color ${ms}ms linear` : '';
      behind.style.backgroundColor = on ? '' : 'transparent';
    };
    /** Takes over a sheet that is still sliding, where it is now. */
    const hold = () => {
      clearTimeout(timer);
      dim(true);
      const seen = sheet.getBoundingClientRect().top;
      sheet.getAnimations().forEach((a) => a.cancel());
      place(0);
      place(Math.max(0, seen - sheet.getBoundingClientRect().top));
    };
    const back = () => {
      dim(true);
      place(0, still() ? 0 : 260);
      timer = setTimeout(() => {
        sheet.style.removeProperty('translate');
        sheet.style.removeProperty('transition');
      }, 280);
    };
    const leave = (speed: number) => {
      const rest = sheet.offsetHeight - at;
      const ms = still() ? 0 : Math.round(Math.min(240, Math.max(120, rest / Math.max(speed, 1))));
      place(sheet.offsetHeight, ms);
      dim(false, ms);
      timer = setTimeout(() => {
        close.current?.();
        // What was written may be asked about first. Then the sheet is still needed.
        timer = setTimeout(() => sheet.isConnected && back(), 60);
      }, ms);
    };

    const start = (e: TouchEvent) => {
      if (e.touches.length > 1) {
        // A second finger means something else, so the sheet is let go.
        if (touch && pulling) back();
        pulling = false;
        return void (touch = null);
      }
      const box = sheet.getBoundingClientRect();
      const moving = sheet.getAnimations().length > 0;
      if (box.width < innerWidth - 1 || (!moving && Math.abs(box.bottom - innerHeight) > 2)) return; // not a sheet on this screen
      if (moving) hold();
      const [t] = e.touches;
      touch = { id: t.identifier, x: t.clientX, y: t.clientY, from: at };
      pulling = at > 0;
      moves = [[e.timeStamp, t.clientY]];
    };
    const move = (e: TouchEvent) => {
      const t = touch && [...e.touches].find((one) => one.identifier === touch!.id);
      if (!touch || !t) return;
      const [x, y] = [t.clientX - touch.x, t.clientY - touch.y];
      if (!pulling) {
        if (Math.abs(x) < 3 && Math.abs(y) < 3) return;
        // The first movement decides: anything but straight down belongs to what is inside.
        if (y <= Math.abs(x) || !e.cancelable || scrolled(e.target as Element, sheet) || (e.target as Element).closest('input[type="range"]')) return void (touch = null);
        hold();
        pulling = true;
      }
      if (e.cancelable) e.preventDefault();
      moves = [...moves.filter(([time]) => e.timeStamp - time < 100), [e.timeStamp, t.clientY]];
      place(Math.max(0, touch.from + y));
    };
    const end = (e: TouchEvent) => {
      if (!touch || [...e.touches].some((one) => one.identifier === touch!.id)) return;
      const from = touch.y;
      touch = null;
      if (!pulling) return;
      pulling = false;
      const [[t0, y0], [t1, y1]] = [moves[0], moves[moves.length - 1]];
      // A finger that rested before it was lifted did not flick.
      const speed = t1 > t0 && e.timeStamp - t1 < 100 ? (y1 - y0) / (t1 - t0) : 0;
      // A sheet that was only caught while it was still on its way up was not pulled down.
      const pulled = y1 - from > 24;
      if (e.type === 'touchend' && pulled && (speed > FLICK || (speed > -FLICK && at > sheet.offsetHeight * 0.35))) leave(speed);
      else back();
    };

    sheet.addEventListener('touchstart', start, { passive: true });
    sheet.addEventListener('touchmove', move, { passive: false });
    sheet.addEventListener('touchend', end);
    sheet.addEventListener('touchcancel', end);
    return () => {
      clearTimeout(timer);
      sheet.removeEventListener('touchstart', start);
      sheet.removeEventListener('touchmove', move);
      sheet.removeEventListener('touchend', end);
      sheet.removeEventListener('touchcancel', end);
    };
  }, [ref, closable]);
}
