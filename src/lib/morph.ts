import { flushSync } from 'react-dom';

let named: HTMLElement | null = null;
const name = (el: HTMLElement | null) => {
  named?.style.removeProperty('view-transition-name');
  named = el;
  el?.style.setProperty('view-transition-name', 'opened-photo');
};
const inView = (el: HTMLElement | null) => {
  const r = el?.getBoundingClientRect();
  return r && r.width && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth ? el : null;
};

export const canMorph = (): boolean => 'startViewTransition' in document && !matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Makes a change to the page in which `from` grows into what `to` finds afterwards. The page can be used all the time:
 * a second change ends the first one. Without support for it, or with reduced motion, the change is simply made.
 */
export function morph(from: HTMLElement | null, change: () => void, to: () => HTMLElement | null): void {
  if (!canMorph()) return change();
  name(inView(from));
  const transition = document.startViewTransition(async () => {
    flushSync(change);
    const target = inView(to());
    name(target);
    // It is the same file, so it is there at once. If not, the movement does not wait for it.
    if (target instanceof HTMLImageElement) await Promise.race([target.decode().catch(() => {}), new Promise((r) => setTimeout(r, 80))]);
  });
  transition.ready.catch(() => {}); // ended by a newer one
  void transition.finished.finally(() => name(null));
}
