import { extractPostMediaPath } from '@sinc/shared';
import { saveOptional } from './storageConsent';

/**
 * Width divided by height of a picture or video, known before it loads, so its card has the right shape from the start.
 * New uploads carry their size in the file name; for older ones the shape is remembered after they were shown once.
 */
const KEY = 'sinc_media_ratios';
const KEEP = 300;
let remembered: Map<string, number> | null = null;

const load = (): Map<string, number> => {
  if (remembered) return remembered;
  try {
    remembered = new Map(JSON.parse(localStorage.getItem(KEY) ?? '[]'));
  } catch {
    remembered = new Map(); // no storage, or something else was in it: shapes are learned again
  }
  return remembered;
};

export function mediaRatio(url?: string | null): number | null {
  if (!url) return null;
  const size = url.match(/_(\d{2,5})x(\d{2,5})\.\w+(?:$|[?#])/);
  if (size) return Number(size[1]) / Number(size[2]);
  return typeof window === 'undefined' ? null : load().get(extractPostMediaPath(url) ?? url) ?? null;
}

export function rememberRatio(url: string | null | undefined, width: number, height: number): void {
  if (!url || !width || !height || url.startsWith('blob:') || mediaRatio(url)) return;
  const all = load();
  all.set(extractPostMediaPath(url) ?? url, Math.round((width / height) * 1000) / 1000);
  while (all.size > KEEP) all.delete(all.keys().next().value!);
  try {
    saveOptional(KEY, JSON.stringify([...all]));
  } catch {
    // Storage is full or off; the shape stays known until the page is closed.
  }
}

/** Measures a chosen file, so its size can go into its name. Empty when the browser cannot read it. */
export function measureFile(url: string, type: 'image' | 'video'): Promise<{ width?: number; height?: number }> {
  return new Promise((resolve) => {
    if (type === 'image') {
      const img = new Image();
      img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight });
      img.onerror = () => resolve({});
      img.src = url;
    } else {
      const video = document.createElement('video');
      video.preload = 'metadata';
      video.onloadedmetadata = () => resolve({ width: video.videoWidth, height: video.videoHeight });
      video.onerror = () => resolve({});
      video.src = url;
    }
  });
}
