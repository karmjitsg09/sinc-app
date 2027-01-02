import { useSyncExternalStore } from 'react';

/**
 * Decides which post video plays: the one most in view, never two at once, none while the tab is hidden.
 * Videos in a window over the page (a higher layer) go first; the ones behind it wait.
 */
interface Player {
  layer: number;
  /** How much of the video is in view, from 0 to 1. */
  seen: number;
  /** Paused by the member. It starts by itself again after it has been out of view. */
  stopped: boolean;
}

/** From this share in view a video starts. */
const ENOUGH = 0.6;
const players = new Map<HTMLVideoElement, Player>();
const listeners = new Set<() => void>();
/** Layers of the windows that are open, also while their own video is still on its way. */
const windows: number[] = [];
let current: HTMLVideoElement | null = null;
// Browsers only start a video by itself without sound. The choice holds until the page is closed or loaded again.
let muted = true;

const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches || !!(navigator as { connection?: { saveData?: boolean } }).connection?.saveData;
const middle = (el: Element) => {
  const r = el.getBoundingClientRect();
  return Math.abs(r.top + r.height / 2 - window.innerHeight / 2);
};

function start(el: HTMLVideoElement) {
  el.muted = muted;
  el.play().catch((e) => {
    if (e.name !== 'NotAllowedError') return; // scrolled on before it started, or the file failed, which the player shows itself
    // Sound needs a press first in this browser: play without it.
    if (!muted) {
      setMuted(true);
      el.play().catch(() => stop(el));
    } else stop(el);
  });
}

function choose() {
  const top = Math.max(0, ...windows, ...[...players.values()].map((p) => p.layer));
  const wanted = document.hidden
    ? undefined
    : [...players].filter(([, p]) => p.layer === top && !p.stopped && p.seen >= ENOUGH).sort(([a, x], [b, y]) => (Math.abs(y.seen - x.seen) > 0.05 ? y.seen - x.seen : middle(a) - middle(b)))[0]?.[0];
  if (wanted === current && (!wanted || !wanted.paused)) return;
  for (const el of players.keys()) if (el !== wanted && !el.paused) el.pause();
  current = wanted ?? null;
  if (wanted) start(wanted);
}

const stop = (el: HTMLVideoElement) => {
  const p = players.get(el);
  if (p) p.stopped = true;
  el.pause();
  if (current === el) current = null;
};

let observer: IntersectionObserver | null = null;
const onVisible = () => choose();
/** Another video on the page, such as an update or one in a chat, was started: this one gives way. */
const onPlay = (e: Event) => {
  if (e.target instanceof HTMLVideoElement && !players.has(e.target) && !e.target.muted && current) stop(current);
};

/** Takes part from now on. Returns the function that leaves again. */
export function addPlayer(el: HTMLVideoElement, layer = 0): () => void {
  if (!players.size) {
    document.addEventListener('visibilitychange', onVisible);
    document.addEventListener('play', onPlay, true);
    observer = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          const p = players.get(e.target as HTMLVideoElement);
          if (!p) continue;
          // A video taller than the window counts as in view when it fills the window.
          p.seen = e.intersectionRect.height / Math.max(1, Math.min(e.boundingClientRect.height, window.innerHeight)) * (e.intersectionRect.width / Math.max(1, e.boundingClientRect.width));
          if (p.seen < 0.1 && !calm()) p.stopped = false;
        }
        choose();
      },
      { threshold: [0, 0.1, 0.3, 0.5, 0.6, 0.7, 0.8, 0.9, 1] },
    );
  }
  players.set(el, { layer, seen: 0, stopped: calm() });
  observer!.observe(el);
  return () => {
    observer?.unobserve(el);
    players.delete(el);
    if (current === el) current = null;
    el.pause();
    if (players.size) return choose();
    observer?.disconnect();
    observer = null;
    document.removeEventListener('visibilitychange', onVisible);
    document.removeEventListener('play', onPlay, true);
  };
}

/** A window opened over the page: videos behind it pause until the returned function is called. */
export function holdPlayersBelow(layer: number): () => void {
  windows.push(layer);
  choose();
  return () => {
    windows.splice(windows.indexOf(layer), 1);
    choose();
  };
}

/** What a tap does: pause, or play this one and pause any other. */
export function togglePlayer(el: HTMLVideoElement): void {
  const p = players.get(el);
  if (!p) return;
  if (!el.paused) return stop(el);
  p.stopped = false;
  if (current && current !== el) current.pause();
  current = el;
  start(el);
}

export function setMuted(value: boolean): void {
  muted = value;
  for (const el of players.keys()) el.muted = value;
  listeners.forEach((fn) => fn());
}

const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};
/** Whether post videos play without sound. One choice for all of them. */
export const useMuted = (): boolean => useSyncExternalStore(subscribe, () => muted, () => true);
