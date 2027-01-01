'use client';

import React, { useId } from 'react';
import { Crop, RotateCcw, RotateCw, Smile, Trash2, Type } from 'lucide-react';
import { LAYER_COLORS, MAX_ZOOM, NO_EDIT, STORY_SHAPES, settle, type PhotoEdit, type StoryLayer } from '../../lib/storyRender';

export type Tool = 'crop' | 'text' | 'sticker';
const TOOLS = [
  { id: 'crop', name: 'Crop', Icon: Crop },
  { id: 'text', name: 'Text', Icon: Type },
  { id: 'sticker', name: 'Stickers', Icon: Smile },
] as const;
const STICKERS = ['❤️', '🔥', '🎉', '👏', '🚀', '💡', '⭐', '✅', '💯', '🙌', '🤝', '💪', '😀', '😂', '😍', '🤔', '😎', '🥳', '💻', '📚', '🎓', '🏆', '📈', '☕'];

interface Props {
  tool: Tool;
  onTool: (tool: Tool) => void;
  photo: { width: number; height: number };
  edit: PhotoEdit;
  onEdit: React.Dispatch<React.SetStateAction<PhotoEdit>>;
  layers: StoryLayer[];
  onLayers: React.Dispatch<React.SetStateAction<StoryLayer[]>>;
  selected: string | null;
  onSelect: (layer: StoryLayer | null) => void;
}

/** The tools for a story photo: shape, zoom and turning, text, and stickers. */
export default function PhotoTools({ tool, onTool, photo, edit, onEdit, layers, onLayers, selected, onSelect }: Props) {
  const ids = useId();
  const layer = layers.find((l) => l.id === selected && l.kind === tool);
  const change = (part: Partial<PhotoEdit>) => onEdit((e) => settle({ ...e, ...part }, photo.width, photo.height));
  const update = (part: Partial<StoryLayer>) => onLayers((all) => all.map((l) => (l.id === selected ? { ...l, ...part } : l)));
  const add = (kind: StoryLayer['kind'], text: string) => {
    // Each new one a little lower, so they do not cover each other.
    const next: StoryLayer = { id: crypto.randomUUID(), kind, text, x: 0.5, y: 0.35 + 0.1 * (layers.length % 4), size: kind === 'text' ? 0.08 : 0.2, color: '#ffffff', plate: false };
    onLayers((all) => [...all, next]);
    onSelect(next);
  };

  return (
    <div className="story-tools">
      <div className="story-tool-tabs" role="group" aria-label="Photo tools">
        {TOOLS.map(({ id, name, Icon }) => (
          <button key={id} type="button" aria-pressed={tool === id} onClick={() => onTool(id)}>
            <Icon size={18} aria-hidden="true" />
            {name}
          </button>
        ))}
      </div>

      {tool === 'crop' && (
        <>
          <div className="story-shapes" role="group" aria-label="Shape">
            {STORY_SHAPES.map((s) => (
              <button key={s.id} type="button" aria-pressed={edit.shape === s.id} onClick={() => change({ shape: s.id })}>
                <span style={{ aspectRatio: s.ratio ?? 4 / 3 }} className={s.ratio ? '' : 'is-original'} aria-hidden="true" />
                {s.name}
              </button>
            ))}
          </div>
          <label className="story-slider">
            <span>Zoom</span>
            <input type="range" min={1} max={MAX_ZOOM} step={0.01} value={edit.zoom} onChange={(e) => change({ zoom: Number(e.target.value) })} />
            <output>{edit.zoom.toFixed(1)}×</output>
          </label>
          <div className="story-tool-row">
            <button type="button" className="sinc-btn sinc-btn-secondary" onClick={() => change({ turns: edit.turns + 1, x: 0, y: 0 })}>
              <RotateCw size={16} aria-hidden="true" /> Rotate
            </button>
            <button type="button" className="sinc-btn sinc-btn-secondary" onClick={() => onEdit(NO_EDIT)} disabled={edit === NO_EDIT}>
              <RotateCcw size={16} aria-hidden="true" /> Reset
            </button>
          </div>
          <p className="story-hint">Drag the photo to move it.</p>
        </>
      )}

      {tool === 'text' && (
        <>
          {layer && (
            <>
              <label className="story-text-field" htmlFor={`${ids}-text`}>
                <span className="sinc-field-label">Your text</span>
                <textarea key={layer.id} id={`${ids}-text`} className="sinc-textarea" rows={2} maxLength={200} value={layer.text} onChange={(e) => update({ text: e.target.value })} autoFocus={!layer.text} />
              </label>
              <div className="story-colors" role="group" aria-label="Text colour">
                {LAYER_COLORS.map((c) => (
                  <button key={c.value} type="button" style={{ background: c.value }} aria-label={c.name} aria-pressed={layer.color === c.value} onClick={() => update({ color: c.value })} />
                ))}
              </div>
              <label className="story-slider">
                <span>Size</span>
                <input type="range" min={0.04} max={0.2} step={0.005} value={layer.size} onChange={(e) => update({ size: Number(e.target.value) })} />
              </label>
              <label className="story-check">
                <input type="checkbox" checked={layer.plate} onChange={(e) => update({ plate: e.target.checked })} />
                Solid background
              </label>
            </>
          )}
          <div className="story-tool-row">
            <button type="button" className="sinc-btn sinc-btn-secondary" onClick={() => add('text', '')}>
              <Type size={16} aria-hidden="true" /> {layers.some((l) => l.kind === 'text') ? 'Add more text' : 'Add text'}
            </button>
            {layer && <RemoveLayer onRemove={() => onLayers((all) => all.filter((l) => l.id !== layer.id))} />}
          </div>
          <p className="story-hint">{layer ? 'Drag the text on the photo to place it.' : layers.some((l) => l.kind === 'text') ? 'Select text on the photo to change it.' : 'Write on your photo and place it where you like.'}</p>
        </>
      )}

      {tool === 'sticker' && (
        <>
          <div className="story-stickers" role="group" aria-label="Add a sticker">
            {STICKERS.map((s) => (
              <button key={s} type="button" onClick={() => add('sticker', s)} aria-label={`Add ${s}`}>{s}</button>
            ))}
          </div>
          {layer && (
            <>
              <label className="story-slider">
                <span>Size</span>
                <input type="range" min={0.08} max={0.5} step={0.01} value={layer.size} onChange={(e) => update({ size: Number(e.target.value) })} />
              </label>
              <div className="story-tool-row"><RemoveLayer onRemove={() => onLayers((all) => all.filter((l) => l.id !== layer.id))} /></div>
            </>
          )}
          <p className="story-hint">{layer ? 'Drag the sticker on the photo to place it.' : 'Choose a sticker to put on your photo.'}</p>
        </>
      )}
    </div>
  );
}

function RemoveLayer({ onRemove }: { onRemove: () => void }) {
  return (
    <button type="button" className="sinc-btn sinc-btn-secondary story-remove-layer" onClick={onRemove}>
      <Trash2 size={16} aria-hidden="true" /> Remove
    </button>
  );
}
