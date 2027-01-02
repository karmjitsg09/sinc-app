import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

const SIZE = 320;
type Point = { x: number; y: number };

function dimensions(image: HTMLImageElement, zoom: number) {
  const scale = Math.max(SIZE / image.naturalWidth, SIZE / image.naturalHeight) * zoom;
  return { width: image.naturalWidth * scale, height: image.naturalHeight * scale };
}

function constrain(point: Point, image: HTMLImageElement, zoom: number): Point {
  const { width, height } = dimensions(image, zoom);
  const x = Math.max(0, (width - SIZE) / 2);
  const y = Math.max(0, (height - SIZE) / 2);
  return { x: Math.max(-x, Math.min(x, point.x)), y: Math.max(-y, Math.min(y, point.y)) };
}

function draw(canvas: HTMLCanvasElement, image: HTMLImageElement, zoom: number, point: Point) {
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Image editing is unavailable in this browser.');
  const { width, height } = dimensions(image, zoom);
  const position = constrain(point, image, zoom);
  const ratio = canvas.width / SIZE;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(image, ((SIZE - width) / 2 + position.x) * ratio, ((SIZE - height) / 2 + position.y) * ratio, width * ratio, height * ratio);
}

export function PhotoCropEditor({ file, onCancel, onSave }: {
  file: File;
  onCancel: () => void;
  onSave: (file: File) => Promise<void>;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drag = useRef<{ id: number; x: number; y: number; start: Point } | null>(null);
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  const [zoom, setZoom] = useState(1);
  const [position, setPosition] = useState<Point>({ x: 0, y: 0 });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);

  useEffect(() => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => setImage(img);
    img.onerror = () => setError('This image could not be opened. Please choose another photo.');
    img.src = url;
    return () => { img.onload = null; img.onerror = null; URL.revokeObjectURL(url); };
  }, [file]);

  useEffect(() => {
    if (canvasRef.current && image) draw(canvasRef.current, image, zoom, position);
  }, [image, zoom, position]);

  async function save() {
    if (!image || saving) return;
    setSaving(true);
    setError('');
    try {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 800;
      draw(canvas, image, zoom, position);
      const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(
        value => value ? resolve(value) : reject(new Error('Could not prepare the photo.')), 'image/jpeg', 0.9
      ));
      await onSave(new File([blob], 'profile-photo.jpg', { type: 'image/jpeg' }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not prepare the photo.');
    } finally {
      setSaving(false);
    }
  }

  const buttonStyle: React.CSSProperties = { padding: '9px 14px', borderRadius: 8, border: '1px solid var(--sinc-border-strong)', background: 'var(--bg-card)', color: 'var(--text-primary)', cursor: 'pointer' };
  return createPortal(
    <dialog ref={dialogRef} onClick={e => e.stopPropagation()} onCancel={e => { e.preventDefault(); if (!saving) onCancel(); }}
      aria-labelledby="photo-crop-title" style={{ width: 'min(390px, calc(100vw - 32px))', maxHeight: '90vh', overflow: 'auto', padding: 20, borderRadius: 16, border: '1px solid var(--border-color)', background: 'var(--bg-card)', color: 'var(--text-primary)' }}>
      <h2 id="photo-crop-title" style={{ margin: '0 0 6px', fontSize: 20 }}>Edit profile photo</h2>
      <p style={{ margin: '0 0 14px', fontSize: 13, color: 'var(--text-muted)' }}>Drag to reposition your photo and use the slider to zoom.</p>
      <div style={{ position: 'relative', width: '100%', maxWidth: SIZE, margin: '0 auto', overflow: 'hidden', background: '#222', aspectRatio: '1' }}>
        <canvas ref={canvasRef} width={SIZE} height={SIZE} aria-label="Photo crop preview"
          style={{ display: 'block', width: '100%', height: '100%', touchAction: 'none', cursor: 'grab' }}
          onPointerDown={e => {
            if (!image || saving) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, start: position };
          }}
          onPointerMove={e => {
            const active = drag.current;
            if (!active || active.id !== e.pointerId || !image) return;
            const ratio = SIZE / e.currentTarget.getBoundingClientRect().width;
            setPosition(constrain({ x: active.start.x + (e.clientX - active.x) * ratio, y: active.start.y + (e.clientY - active.y) * ratio }, image, zoom));
          }}
          onLostPointerCapture={() => { drag.current = null; }}
          onPointerUp={() => { drag.current = null; }} />
        <div aria-hidden="true" style={{ position: 'absolute', inset: 0, borderRadius: '50%', border: '2px solid white', boxShadow: '0 0 0 100px rgba(0,0,0,0.55)', pointerEvents: 'none' }} />
      </div>
      <label style={{ display: 'block', marginTop: 16, fontSize: 14 }}>Zoom · {zoom.toFixed(1)}×
        <input type="range" min="1" max="5" step="0.1" value={zoom} disabled={!image || saving} style={{ display: 'block', width: '100%' }}
          onChange={e => { const next = Number(e.target.value); setZoom(next); if (image) setPosition(p => constrain(p, image, next)); }} />
      </label>
      {error && <p role="alert" style={{ color: 'var(--sinc-danger)', fontSize: 13 }}>{error}</p>}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 14 }}>
        <button type="button" style={buttonStyle} disabled={saving} onClick={() => { setZoom(1); setPosition({ x: 0, y: 0 }); }}>Reset</button>
        <button type="button" style={buttonStyle} disabled={saving} onClick={onCancel}>Cancel</button>
        <button type="button" style={{ ...buttonStyle, marginLeft: 'auto', background: 'var(--sinc-brand)', color: '#fff' }} disabled={!image || saving} onClick={save}>{saving ? 'Saving…' : 'Save photo'}</button>
      </div>
    </dialog>, document.body
  );
}
