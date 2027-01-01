'use client';

import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { drawStory, frameRatio, layoutLayer, settle, type PhotoEdit, type StoryLayer } from '../../lib/storyRender';

interface Props {
  photo: HTMLCanvasElement;
  edit: PhotoEdit;
  layers: StoryLayer[];
  selected: string | null;
  /** Off while reviewing: then it is only a picture. */
  editable: boolean;
  family: string;
  onEdit: React.Dispatch<React.SetStateAction<PhotoEdit>>;
  onLayers: React.Dispatch<React.SetStateAction<StoryLayer[]>>;
  onSelect: (layer: StoryLayer | null) => void;
}

const ARROWS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
const inside = (n: number) => Math.min(1, Math.max(0, n));

/** The photo with its text and stickers. Drag to move, pinch or scroll to zoom; the arrow keys work too. */
export default function StoryStage({ photo, edit, layers, selected, editable, family, onEdit, onLayers, onSelect }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const fingers = useRef(new Map<number, { x: number; y: number }>());
  const dragged = useRef<string | null>(null);
  const [room, setRoom] = useState({ width: 0, height: 0 });
  const [fontReady, setFontReady] = useState(0);
  const ruler = useMemo(() => document.createElement('canvas').getContext('2d')!, []);

  useEffect(() => {
    const el = box.current!.parentElement!;
    const observer = new ResizeObserver(([entry]) => setRoom({ width: entry.contentRect.width, height: entry.contentRect.height }));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    let live = true;
    document.fonts.load(`700 40px ${family}`).then(() => live && setFontReady(1), () => undefined); // without it the next font in the list is used
    return () => {
      live = false;
    };
  }, [family]);

  const ratio = frameRatio(edit, photo.width, photo.height);
  const width = Math.min(room.width, room.height * ratio);
  const height = width / ratio;

  useLayoutEffect(() => {
    const el = canvas.current;
    if (!el || !width) return;
    const sharp = Math.min(window.devicePixelRatio || 1, 2);
    el.width = Math.round(width * sharp);
    el.height = Math.round(height * sharp);
    drawStory(el.getContext('2d')!, el.width, el.height, photo, edit, layers, family);
  }, [photo, edit, layers, width, height, family, fontReady]);

  const movePhoto = (x: number, y: number) => onEdit((e) => settle({ ...e, x: e.x + x, y: e.y + y }, photo.width, photo.height));
  const zoomPhoto = (by: number) => onEdit((e) => settle({ ...e, zoom: e.zoom * by }, photo.width, photo.height));
  const changeLayer = (id: string, change: (l: StoryLayer) => Partial<StoryLayer>) => onLayers((all) => all.map((l) => (l.id === id ? { ...l, ...change(l) } : l)));
  const moveLayer = (id: string, x: number, y: number) => changeLayer(id, (l) => ({ x: inside(l.x + x), y: inside(l.y + y) }));

  // React listens to the wheel passively, and then the page behind would scroll along.
  useEffect(() => {
    const el = box.current;
    if (!el || !editable) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      onEdit((now) => settle({ ...now, zoom: now.zoom * Math.exp(-e.deltaY * 0.0015) }, photo.width, photo.height));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [editable, onEdit, photo]);

  const pointer = {
    onPointerDown: (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.button > 0) return;
      const id = (e.target as HTMLElement).closest<HTMLElement>('[data-layer]')?.dataset.layer ?? null;
      if (!fingers.current.size) {
        dragged.current = id;
        onSelect(layers.find((l) => l.id === id) ?? null);
      }
      fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      e.currentTarget.setPointerCapture(e.pointerId);
    },
    onPointerMove: (e: React.PointerEvent<HTMLDivElement>) => {
      const before = fingers.current.get(e.pointerId);
      if (!before) return;
      const now = { x: e.clientX, y: e.clientY };
      const other = [...fingers.current].find(([id]) => id !== e.pointerId)?.[1];
      fingers.current.set(e.pointerId, now);
      if (other) {
        const by = Math.hypot(now.x - other.x, now.y - other.y) / Math.max(1, Math.hypot(before.x - other.x, before.y - other.y));
        if (dragged.current) changeLayer(dragged.current, (l) => ({ size: Math.min(0.5, Math.max(0.04, l.size * by)) }));
        else zoomPhoto(by);
        return;
      }
      const dx = (now.x - before.x) / width;
      const dy = (now.y - before.y) / height;
      if (dragged.current) moveLayer(dragged.current, dx, dy);
      else movePhoto(dx, dy);
    },
    onPointerUp: (e: React.PointerEvent<HTMLDivElement>) => fingers.current.delete(e.pointerId),
    onPointerCancel: (e: React.PointerEvent<HTMLDivElement>) => fingers.current.delete(e.pointerId),
  };

  return (
    <div ref={box} className={`story-canvas${editable ? ' is-editable' : ''}`} style={{ width, height }} {...(editable && pointer)}>
      <canvas
        ref={canvas}
        role="img"
        aria-label={editable ? 'Your photo. The arrow keys move it, plus and minus zoom.' : 'Your update as others will see it'}
        tabIndex={editable ? 0 : undefined}
        onKeyDown={(e) => {
          if (!editable) return;
          const step = ARROWS[e.key];
          if (step) movePhoto(step[0] * 0.03, step[1] * 0.03);
          else if (e.key === '+' || e.key === '=') zoomPhoto(1.1);
          else if (e.key === '-') zoomPhoto(1 / 1.1);
          else return;
          e.preventDefault();
        }}
      />
      {editable && width > 0 && layers.map((l) => {
        const at = layoutLayer(ruler, l, width, height, family);
        return (
          <button
            key={l.id}
            type="button"
            data-layer={l.id}
            className={`story-layer${l.id === selected ? ' is-selected' : ''}`}
            style={{ left: at.left, top: at.top, width: at.width, height: at.height }}
            aria-label={`${l.kind === 'text' ? 'Text' : 'Sticker'}: ${l.text || 'empty'}. The arrow keys move it, Delete removes it.`}
            onFocus={() => onSelect(l)}
            onKeyDown={(e) => {
              const step = ARROWS[e.key];
              if (step) moveLayer(l.id, step[0] * 0.02, step[1] * 0.02);
              else if (e.key === 'Delete' || e.key === 'Backspace') {
                onLayers((all) => all.filter((x) => x.id !== l.id));
                canvas.current?.focus();
              } else return;
              e.preventDefault();
            }}
          >
            {!l.text && <span>Your text</span>}
          </button>
        );
      })}
    </div>
  );
}
