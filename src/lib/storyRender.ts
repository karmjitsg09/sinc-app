/**
 * How an edited story photo looks. The preview and the published picture are drawn by the same
 * function, so what the member sees is what gets posted. All sizes are fractions of the frame.
 */

export const STORY_SHAPES = [
  { id: 'story', name: 'Full', ratio: 9 / 16 },
  { id: 'portrait', name: '4:5', ratio: 4 / 5 },
  { id: 'square', name: 'Square', ratio: 1 },
  { id: 'original', name: 'Original', ratio: null },
] as const;
export type StoryShape = (typeof STORY_SHAPES)[number]['id'];

export interface PhotoEdit {
  shape: StoryShape;
  /** 1 fills the frame exactly. */
  zoom: number;
  /** How far the photo is moved from the middle, in frame widths and heights. */
  x: number;
  y: number;
  /** Quarter turns clockwise. */
  turns: number;
}

export interface StoryLayer {
  id: string;
  kind: 'text' | 'sticker';
  text: string;
  /** The middle of the layer, from 0 to 1. */
  x: number;
  y: number;
  /** Letter height as a part of the frame's width. */
  size: number;
  color: string;
  /** Solid colour behind the letters. */
  plate: boolean;
}

export const MAX_ZOOM = 4;
export const NO_EDIT: PhotoEdit = { shape: 'story', zoom: 1, x: 0, y: 0, turns: 0 };
export const LAYER_COLORS = [
  { name: 'White', value: '#ffffff' },
  { name: 'Black', value: '#111111' },
  { name: 'Yellow', value: '#ffd84d' },
  { name: 'Red', value: '#e5484d' },
  { name: 'Blue', value: '#3e8bff' },
  { name: 'Green', value: '#3dd68c' },
];

const OUTPUT_WIDTH = 1080;
const OUTPUT_HEIGHT = 1920;
const LINE_HEIGHT = 1.25;
const MAX_LINE = 0.86;

const clamp = (n: number, low: number, high: number) => Math.min(high, Math.max(low, n));
const turned = (width: number, height: number, turns: number) => (turns % 2 ? { width: height, height: width } : { width, height });

/** Width divided by height of the finished picture. */
export function frameRatio(edit: PhotoEdit, width: number, height: number): number {
  const photo = turned(width, height, edit.turns);
  return STORY_SHAPES.find((s) => s.id === edit.shape)!.ratio ?? photo.width / photo.height;
}

/** The pixels of the finished picture: as large as fits in 1080 by 1920. */
export function outputSize(ratio: number): { width: number; height: number } {
  const width = Math.min(OUTPUT_WIDTH, OUTPUT_HEIGHT * ratio);
  return { width: Math.max(1, Math.round(width)), height: Math.max(1, Math.round(width / ratio)) };
}

/** Where the (already turned) photo lands in the frame. */
export function placePhoto(edit: PhotoEdit, width: number, height: number, frameW: number, frameH: number) {
  const photo = turned(width, height, edit.turns);
  const scale = Math.max(frameW / photo.width, frameH / photo.height) * edit.zoom;
  return { scale, width: photo.width * scale, height: photo.height * scale };
}

/** Keeps the zoom in range and the photo over the whole frame, so no empty edge can show. */
export function settle(edit: PhotoEdit, width: number, height: number): PhotoEdit {
  const zoom = clamp(edit.zoom, 1, MAX_ZOOM);
  const ratio = frameRatio(edit, width, height);
  const at = placePhoto({ ...edit, zoom }, width, height, ratio, 1);
  const spareX = Math.max(0, (at.width / ratio - 1) / 2);
  const spareY = Math.max(0, (at.height - 1) / 2);
  return { ...edit, zoom, turns: ((edit.turns % 4) + 4) % 4, x: clamp(edit.x, -spareX, spareX), y: clamp(edit.y, -spareY, spareY) };
}

/** Breaks text into lines no wider than `max`. Words that do not fit are cut. */
export function wrapText(text: string, max: number, measure: (s: string) => number): string[] {
  return text.split('\n').flatMap((paragraph) => {
    const lines: string[] = [];
    let line = '';
    for (const word of paragraph.split(' ')) {
      const joined = line ? `${line} ${word}` : word;
      if (measure(joined) <= max) {
        line = joined;
        continue;
      }
      if (line) lines.push(line);
      line = '';
      for (const letter of word) {
        if (line && measure(line + letter) > max) {
          lines.push(line);
          line = '';
        }
        line += letter;
      }
    }
    return [...lines, line];
  });
}

/** Black or white, whichever reads better on a colour. */
export function inkOn(color: string): string {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
  return (r * 299 + g * 587 + b * 114) / 1000 > 140 ? '#111111' : '#ffffff';
}

const layerFont = (layer: StoryLayer, frameW: number, family: string) => `700 ${layer.size * frameW}px ${family}`;

/** The lines of a layer and its box in pixels. Also used for the part of the screen that can be dragged. */
export function layoutLayer(ctx: CanvasRenderingContext2D, layer: StoryLayer, frameW: number, frameH: number, family: string) {
  ctx.font = layerFont(layer, frameW, family);
  const lines = wrapText(layer.text, frameW * MAX_LINE, (s) => ctx.measureText(s).width);
  const size = layer.size * frameW;
  const width = Math.max(size, ...lines.map((l) => ctx.measureText(l).width)) + size * 0.7;
  const height = lines.length * size * LINE_HEIGHT + size * 0.3;
  return { lines, size, width, height, left: layer.x * frameW - width / 2, top: layer.y * frameH - height / 2 };
}

export function drawStory(
  ctx: CanvasRenderingContext2D,
  frameW: number,
  frameH: number,
  photo: CanvasImageSource & { width: number; height: number },
  edit: PhotoEdit,
  layers: StoryLayer[],
  family: string,
) {
  const { scale } = placePhoto(edit, photo.width, photo.height, frameW, frameH);
  ctx.save();
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, frameW, frameH); // behind see-through pictures
  ctx.translate(frameW * (0.5 + edit.x), frameH * (0.5 + edit.y));
  ctx.rotate((edit.turns * Math.PI) / 2);
  ctx.scale(scale, scale);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(photo, -photo.width / 2, -photo.height / 2);
  ctx.restore();

  for (const layer of layers) {
    if (!layer.text.trim()) continue;
    const box = layoutLayer(ctx, layer, frameW, frameH, family);
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (layer.plate) {
      ctx.fillStyle = layer.color;
      ctx.beginPath();
      ctx.roundRect(box.left, box.top, box.width, box.height, box.size * 0.3);
      ctx.fill();
      ctx.fillStyle = inkOn(layer.color);
    } else {
      ctx.fillStyle = layer.color;
      if (layer.kind === 'text') {
        // Keeps the letters readable on a photo of the same colour.
        ctx.shadowColor = inkOn(layer.color) === '#111111' ? 'rgba(0, 0, 0, 0.55)' : 'rgba(255, 255, 255, 0.55)';
        ctx.shadowBlur = box.size * 0.25;
      }
    }
    box.lines.forEach((line, i) => ctx.fillText(line, layer.x * frameW, box.top + box.size * (0.15 + LINE_HEIGHT * (i + 0.5))));
    ctx.restore();
  }
}

/** Opens a picture file as the browser shows it: turned the right way up, and no longer than `max`, so editing stays smooth. */
export async function openPhoto(file: File, max = 4096): Promise<HTMLCanvasElement> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const shrink = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.naturalWidth * shrink));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * shrink));
    canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** The finished picture. A new file, so the place and camera details in the original are left out. */
export async function renderStory(photo: HTMLCanvasElement, edit: PhotoEdit, layers: StoryLayer[], family: string): Promise<File> {
  const canvas = document.createElement('canvas');
  Object.assign(canvas, outputSize(frameRatio(edit, photo.width, photo.height)));
  drawStory(canvas.getContext('2d')!, canvas.width, canvas.height, photo, edit, layers, family);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9));
  if (!blob) throw new Error('This photo could not be prepared. Try another one.');
  return new File([blob], 'story.jpg', { type: 'image/jpeg' });
}
