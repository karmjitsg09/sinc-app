'use client';

import React, { useEffect, useId, useRef, useState } from 'react';
import { ChevronDown, Globe, ImagePlus, Lock, MapPin, MessageCircle, SlidersHorizontal, Users } from 'lucide-react';
import { measureFile } from '../../lib/mediaRatio';
import { captureFrame } from '../../lib/videoCover';
import type { CommentsFrom, CreatePostMediaItem, PostAudience, PostSettings as Settings } from '../../lib/postService';
import { SwitchRow } from '../settings/SettingsParts';

export const AUDIENCES: Record<PostAudience, { label: string; icon: typeof Globe; hint: string }> = {
  everyone: { label: 'Everyone', icon: Globe, hint: 'Everyone can see this' },
  followers: { label: 'Followers only', icon: Users, hint: 'Only followers can see this' },
  only_me: { label: 'Only me', icon: Lock, hint: 'Only you can see this' },
};
const COMMENTERS: Record<CommentsFrom, string> = { everyone: 'Everyone', followers: 'Followers', nobody: 'No one' };

interface PillProps<T extends string> {
  label: string;
  icon: typeof Globe;
  value: T;
  options: [T, string][];
  onChange: (value: T) => void;
  disabled?: boolean;
}

/** A choice as a pill. The browser's own list opens, which works with a keyboard and on phones. */
function Pill<T extends string>({ label, icon: Icon, value, options, onChange, disabled }: PillProps<T>) {
  return (
    <label className="pill-select">
      <Icon size={15} aria-hidden="true" />
      <select value={value} onChange={(e) => onChange(e.target.value as T)} disabled={disabled} aria-label={label}>
        {options.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      </select>
      <ChevronDown size={15} aria-hidden="true" />
    </label>
  );
}

export function AudienceSelect({ value, onChange, disabled }: { value: PostAudience; onChange: (value: PostAudience) => void; disabled?: boolean }) {
  return <Pill label="Who can see this post" icon={AUDIENCES[value].icon} value={value} options={(Object.keys(AUDIENCES) as PostAudience[]).map((id) => [id, AUDIENCES[id].label])} onChange={onChange} disabled={disabled} />;
}

interface Props {
  value: Settings;
  onChange: (change: Partial<Settings>) => void;
  disabled?: boolean;
  /** The pictures of the post, for their descriptions: an address to show each under. */
  photos: (string | undefined)[];
  /** The video of the post, for its cover. */
  video?: string;
  cover?: string;
  onCover?: (cover: CoverChoice | null) => void;
  open?: boolean;
}

/** Everything about a post besides its words, folded away until it is wanted. */
export default function PostSettings({ value, onChange, disabled, photos, video, cover, onCover, open: startOpen = false }: Props) {
  const [open, setOpen] = useState(startOpen);
  const id = useId();
  const alone = value.audience === 'only_me';
  const set = [value.commentsFrom !== 'everyone' && (value.commentsFrom === 'nobody' ? 'Comments off' : 'Followers comment'), value.hideLikeCount && 'Likes hidden', !value.allowSharing && 'Sharing off', value.allowDownload && 'Downloads on', value.location.trim()].filter(Boolean);
  const describe = (i: number, text: string) => onChange({ alts: photos.map((_, n) => (n === i ? text : value.alts[n] ?? '')) });

  return (
    <section className="post-settings">
      <button type="button" className="post-settings-toggle" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
        <SlidersHorizontal size={18} aria-hidden="true" />
        <span><strong>Post settings</strong><small>{set.length ? set.join(' · ') : 'Comments, likes, sharing, place'}</small></span>
        <ChevronDown size={18} aria-hidden="true" className="topic-picker-chevron" />
      </button>
      {open && (
        <div id={id} className="post-settings-panel">
          <fieldset disabled={disabled}>
            <legend>Who can take part</legend>
            {alone && <p className="post-settings-note">Only you can see this post, so these start to matter when you choose another audience.</p>}
            <div className="settings-row">
              <div className="settings-row-words">
                <div className="settings-row-label">Comments</div>
                <div className="settings-row-text">{value.commentsFrom === 'nobody' ? 'Nobody else can comment. Comments already there stay.' : value.commentsFrom === 'followers' ? 'People who follow you can comment.' : 'Everyone who sees the post can comment.'}</div>
              </div>
              <Pill label="Who can comment" icon={MessageCircle} value={value.commentsFrom} options={Object.entries(COMMENTERS) as [CommentsFrom, string][]} onChange={(commentsFrom) => onChange({ commentsFrom })} disabled={disabled} />
            </div>
            <SwitchRow label="Hide like count" text="Only you see how many people like it, and who." on={value.hideLikeCount} onToggle={() => onChange({ hideLikeCount: !value.hideLikeCount })} disabled={disabled} />
            <SwitchRow label="Allow sharing" text="Others can send the post to people and copy its link." on={value.allowSharing} onToggle={() => onChange({ allowSharing: !value.allowSharing })} disabled={disabled} />
            {(photos.length > 0 || video) && (
              <SwitchRow label="Allow downloads" text={`Adds a Download button to ${video ? 'the video' : photos.length > 1 ? 'the photos' : 'the photo'}.`} on={value.allowDownload} onToggle={() => onChange({ allowDownload: !value.allowDownload })} disabled={disabled} />
            )}
          </fieldset>
          <fieldset disabled={disabled}>
            <legend>Details</legend>
            <label className="composer-extra post-settings-place">
              <MapPin size={17} aria-hidden="true" />
              <input type="text" value={value.location} maxLength={80} onChange={(e) => onChange({ location: e.target.value })} placeholder="Add a place" aria-label="Place" autoComplete="off" />
            </label>
            {photos.length > 0 && (
              <div className="post-settings-alts">
                <p className="post-settings-note">Describe {photos.length > 1 ? 'each photo' : 'the photo'} for people who cannot see it.</p>
                {photos.map((src, i) => (
                  <label key={i}>
                    {src ? <img src={src} alt="" /> : <span className="sinc-skeleton" />}
                    <input type="text" className="sinc-input" value={value.alts[i] ?? ''} maxLength={500} onChange={(e) => describe(i, e.target.value)} placeholder={`What is on photo ${photos.length > 1 ? i + 1 : ''}`.trim() + '?'} aria-label={`Description of photo ${i + 1}`} />
                  </label>
                ))}
              </div>
            )}
            {video && onCover && <CoverPicker video={video} current={cover} onChange={onCover} disabled={disabled} />}
          </fieldset>
        </div>
      )}
    </section>
  );
}

export type CoverChoice = CreatePostMediaItem & { url: string };

/** The picture shown before a video plays: a moment of the video, or a photo. */
function CoverPicker({ video, current, onChange, disabled }: { video: string; current?: string; onChange: (cover: CoverChoice | null) => void; disabled?: boolean }) {
  const el = useRef<HTMLVideoElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const [length, setLength] = useState(0);
  const [moment, setMoment] = useState(0);
  const [problem, setProblem] = useState('');
  const wanted = useRef(false);

  const take = async () => {
    if (!el.current || !wanted.current) return;
    wanted.current = false;
    const frame = await captureFrame(el.current);
    if (!frame) return setProblem('This moment could not be used. Try another one, or choose a photo.');
    setProblem('');
    onChange({ ...frame, type: 'image', url: URL.createObjectURL(frame.file) });
  };
  const choose = async (file?: File) => {
    if (!file) return;
    if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size > 10 * 1024 * 1024) return setProblem('Use a JPEG, PNG or WebP picture of up to 10 MB.');
    const url = URL.createObjectURL(file);
    setProblem('');
    onChange({ file, type: 'image', url, ...(await measureFile(url, 'image')) });
  };

  return (
    <div className="cover-picker">
      <div className="cover-picker-view">
        {/* Shows the moment while the slider moves. */}
        <video ref={el} src={video} crossOrigin={video.startsWith('blob:') ? undefined : 'anonymous'} muted playsInline preload="auto" aria-hidden="true" tabIndex={-1}
          onLoadedMetadata={(e) => setLength(Number.isFinite(e.currentTarget.duration) ? e.currentTarget.duration : 0)} onSeeked={() => void take()} />
        {current && <img src={current} alt="The chosen cover" />}
      </div>
      <div className="cover-picker-words">
        <strong>Cover</strong>
        <p>The picture people see before the video plays.</p>
        {length > 0 && (
          <input type="range" min={0} max={length} step={Math.max(length / 200, 0.01)} value={moment} disabled={disabled} aria-label="Moment of the video to use as cover" aria-valuetext={`${moment.toFixed(1)} of ${length.toFixed(1)} seconds`}
            onChange={(e) => {
              const at = Number(e.target.value);
              setMoment(at);
              wanted.current = true;
              if (el.current) el.current.currentTime = Math.min(at, length - 0.05);
            }} />
        )}
        <button type="button" className="sinc-btn sinc-btn-secondary" onClick={() => picker.current?.click()} disabled={disabled}><ImagePlus size={16} aria-hidden="true" />Choose a photo</button>
        {problem && <p className="sinc-field-error" role="alert">{problem}</p>}
      </div>
      <input ref={picker} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => { void choose(e.target.files?.[0]); e.target.value = ''; }} />
    </div>
  );
}

/** Lets go of the preview of a cover when another one is chosen or the form closes. */
export function useCover(): [CoverChoice | null, (cover: CoverChoice | null) => void] {
  const [cover, setCover] = useState<CoverChoice | null>(null);
  const shown = useRef<string | null>(null);
  useEffect(() => () => void (shown.current && URL.revokeObjectURL(shown.current)), []);
  return [cover, (next) => {
    if (shown.current) URL.revokeObjectURL(shown.current);
    shown.current = next?.url ?? null;
    setCover(next);
  }];
}
