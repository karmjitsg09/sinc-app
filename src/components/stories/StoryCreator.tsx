'use client';

import React, { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, Camera, Globe, ImagePlus, Plus, RefreshCw, Trash2, Type, Users, Video, X } from 'lucide-react';
import { STORY_CAPTION_MAX_LENGTH, STORY_IMAGE_TYPES, STORY_MAX_PHOTOS, STORY_VIDEO_TYPES, categoryLabel, storyMediaPath, validateStoryMedia } from '@sinc/shared';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { NO_EDIT, openPhoto, renderStory, type PhotoEdit, type StoryLayer } from '../../lib/storyRender';
import { classifyUpdateError, createUpdate, removeUpdateMedia, uploadUpdateMedia } from '../../lib/updatesService';
import { useMediaQuery } from '../../lib/useMediaQuery';
import { useModal } from '../../lib/useModal';
import ChatAvatar from '../../messaging/components/ChatAvatar';
import Dialog from '../moderation/Dialog';
import { useCommunityTermsGate } from '../moderation/useCommunityTermsGate';
import TopicPicker, { TOPIC_NEEDED } from '../topics/TopicPicker';
import PhotoTools, { type Tool } from './PhotoTools';
import StoryStage from './StoryStage';
import { mayBeStored, useSaveId } from '../../lib/saveOnce';

const ACCEPT = [...STORY_IMAGE_TYPES, ...STORY_VIDEO_TYPES].join(',');

/** One photo with what was done to it. `thumb` is the photo as it came. */
interface Photo {
  id: string;
  photo: HTMLCanvasElement;
  thumb: string;
  edit: PhotoEdit;
  layers: StoryLayer[];
}

type Media =
  | { kind: 'photo'; photos: Photo[] }
  | { kind: 'video'; file: File; url: string; seconds: number | null }
  | { kind: 'text' };

/** How long a video is, in seconds. Fails when this browser cannot play it; null when the file does not say. */
function videoLength(url: string): Promise<number | null> {
  return new Promise((resolve, reject) => {
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.onloadedmetadata = () => resolve(Number.isFinite(video.duration) ? video.duration : null);
    video.onerror = () => reject(new Error('This browser cannot play that video. Use an MP4 or WebM video.'));
    video.src = url;
  });
}

/** A small picture for the row of photos. */
function thumbOf(photo: HTMLCanvasElement): string {
  const small = document.createElement('canvas');
  const scale = 144 / Math.min(photo.width, photo.height);
  small.width = small.height = 144;
  small.getContext('2d')!.drawImage(photo, (144 - photo.width * scale) / 2, (144 - photo.height * scale) / 2, photo.width * scale, photo.height * scale);
  return small.toDataURL('image/jpeg', 0.7);
}

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

/** Make an update: choose photos or a video, edit each photo, then add a caption and topic and publish. Mount it to open it. */
export default function StoryCreator({ onClose, onPosted }: { onClose: () => void; onPosted: () => void }) {
  const { user } = useAuth();
  const toast = useToast();
  const terms = useCommunityTermsGate();
  const ids = useId();
  const hasCamera = useMediaQuery('(pointer: coarse)');
  const [step, setStep] = useState<'pick' | 'edit' | 'details'>('pick');
  const [media, setMedia] = useState<Media | null>(null);
  const [opening, setOpening] = useState(false);
  const [shown, setShown] = useState(0); // which photo is on the stage
  const [selected, setSelected] = useState<string | null>(null);
  const [tool, setTool] = useState<Tool>('crop');
  const [caption, setCaption] = useState('');
  const [topic, setTopic] = useState('');
  const [topicOpen, setTopicOpen] = useState(false);
  const [topicError, setTopicError] = useState('');
  const [error, setError] = useState('');
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<number | null>(null); // null until there is an upload to stop
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [family] = useState(() => getComputedStyle(document.body).fontFamily);
  const panel = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const photoCamera = useRef<HTMLInputElement>(null);
  const videoCamera = useRef<HTMLInputElement>(null);
  const publishing = useRef(false);
  const upload = useRef<AbortController | null>(null);
  const replacing = useRef(false);
  const saveId = useSaveId();

  const photos = media?.kind === 'photo' ? media.photos : [];
  const current = photos[shown] as Photo | undefined;
  const change = (part: (photo: Photo) => Partial<Photo>) =>
    setMedia((m) => (m?.kind === 'photo' ? { kind: 'photo', photos: m.photos.map((p, i) => (i === shown ? { ...p, ...part(p) } : p)) } : m));
  const setEdit = useCallback<React.Dispatch<React.SetStateAction<PhotoEdit>>>((next) => changeRef.current((p) => ({ edit: typeof next === 'function' ? next(p.edit) : next })), []);
  const setLayers = useCallback<React.Dispatch<React.SetStateAction<StoryLayer[]>>>((next) => changeRef.current((p) => ({ layers: typeof next === 'function' ? next(p.layers) : next })), []);
  const changeRef = useRef(change);
  useLayoutEffect(() => {
    changeRef.current = change;
  });

  const hasDraft = media?.kind === 'photo' || media?.kind === 'video' || !!caption.trim();
  const close = () => {
    if (busy) return;
    if (hasDraft) setConfirmDiscard(true);
    else onClose();
  };
  useModal(true, panel, close);

  // The button that was pressed is gone on the next screen, so the keyboard goes to its title.
  const lastStep = useRef(step);
  useEffect(() => {
    if (lastStep.current !== step) heading.current?.focus();
    lastStep.current = step;
  }, [step]);

  const videoUrl = media?.kind === 'video' ? media.url : null;
  useEffect(() => () => {
    if (videoUrl) URL.revokeObjectURL(videoUrl);
  }, [videoUrl]);
  useEffect(() => () => upload.current?.abort(), []);

  useEffect(() => {
    if (!hasDraft) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [hasDraft]);

  /** Photos are added to the ones there are, or take the place of the one on the stage. A video is an update of its own. */
  const open = async (files: File[], replace = false) => {
    const [file] = files;
    if (!file || busy || opening) return;
    setError('');
    const problem = files.map((f) => validateStoryMedia(f)).find(Boolean);
    if (problem) return setError(problem);
    const kept = replace ? photos.length - 1 : photos.length;
    if (files.some((f) => f.type.startsWith('video/')) && (files.length > 1 || kept > 0)) return setError('A video is published on its own. Choose one video, or only photos.');
    if (kept + files.length > STORY_MAX_PHOTOS) return setError(`An update can have up to ${STORY_MAX_PHOTOS} photos.`);
    setOpening(true);
    try {
      if (file.type.startsWith('video/')) {
        const url = URL.createObjectURL(file);
        try {
          const seconds = await videoLength(url);
          const tooLong = validateStoryMedia({ type: file.type, size: file.size, durationMs: seconds && seconds * 1000 });
          if (tooLong) throw new Error(tooLong);
          setMedia({ kind: 'video', file, url, seconds });
        } catch (err) {
          URL.revokeObjectURL(url);
          throw err;
        }
        setStep('details');
      } else {
        const added: Photo[] = [];
        for (const f of files) {
          const photo = await openPhoto(f, kept + files.length > 1 ? 2560 : 4096).catch(() => {
            throw new Error(/hei[cf]/.test(f.type) ? 'This browser cannot open HEIC photos. Save it as a JPEG, or post it from your phone.' : `${files.length > 1 ? `“${f.name}”` : 'That photo'} could not be opened. It may be damaged.`);
          });
          added.push({ id: crypto.randomUUID(), photo, thumb: thumbOf(photo), edit: NO_EDIT, layers: [] });
        }
        const at = replace ? shown : photos.length;
        setMedia({ kind: 'photo', photos: [...photos.slice(0, at), ...added, ...photos.slice(at + (replace ? 1 : 0))] });
        setShown(at);
        setSelected(null);
        setTool('crop');
        setStep('edit');
      }
    } catch (err) {
      setError((err as Error).message);
    }
    setOpening(false);
  };
  const picked = (e: React.ChangeEvent<HTMLInputElement>) => {
    void open([...(e.target.files ?? [])], replacing.current);
    e.target.value = '';
  };
  const choose = (input: React.RefObject<HTMLInputElement | null>, replace = false) => {
    replacing.current = replace;
    input.current?.click();
  };
  const show = (i: number) => {
    setShown(i);
    setSelected(null);
  };
  /** Takes away the photo on the stage, or the video. Without anything left, back to choosing. */
  const removeMedia = () => {
    setSelected(null);
    if (photos.length > 1) {
      setMedia({ kind: 'photo', photos: photos.filter((_, i) => i !== shown) });
      return setShown(Math.min(shown, photos.length - 2));
    }
    startOver();
  };
  const startOver = () => {
    setMedia(null);
    setShown(0);
    setSelected(null);
    setError('');
    setStep('pick');
  };
  const select = (layer: StoryLayer | null) => {
    setSelected(layer?.id ?? null);
    if (layer) setTool(layer.kind);
  };
  const toDetails = () => {
    setMedia({ kind: 'photo', photos: photos.map((p) => ({ ...p, layers: p.layers.filter((l) => l.text.trim()) })) });
    setSelected(null);
    setStep('details');
  };

  const publish = async () => {
    if (!media || opening || publishing.current) return;
    setError('');
    if (!user?.id) return setError('Sign in again before posting.');
    if (media.kind === 'text' && !caption.trim()) return setError('Write something for your update first.');
    if (!topic) {
      setTopicError(TOPIC_NEEDED);
      return setTopicOpen(true);
    }
    // Set at once: a second press could come before the screen shows that the first one worked.
    publishing.current = true;
    setBusy(true);
    const stop = new AbortController();
    upload.current = stop;
    const paths: string[] = [];
    const id = saveId.for([media, caption, topic]);
    try {
      if (!(await terms.ensureAccepted(user.id))) return;
      setProgress(0);
      if (media.kind !== 'text') {
        const total = photos.length || 1;
        for (let i = 0; i < total; i++) {
          const file = media.kind === 'photo' ? await renderStory(photos[i].photo, photos[i].edit, photos[i].layers, family) : media.file;
          stop.signal.throwIfAborted();
          // Noted before it starts, so a file that arrived just as the upload was stopped is removed as well.
          paths.push(storyMediaPath(user.id, id, media.kind === 'photo' ? `${i + 1}-photo.jpg` : file.name));
          await uploadUpdateMedia(file, paths[i], user.id, (done) => setProgress((i + Math.min(done, 0.99)) / total), stop.signal);
        }
      }
      stop.signal.throwIfAborted();
      setProgress(1);
      const { error: failed } = await createUpdate({
        id,
        userId: user.id,
        categoryId: topic,
        content: caption.trim(),
        media: paths,
        mediaType: { photo: 'image', video: 'video', text: 'none' }[media.kind],
      });
      if (failed) throw failed;
      saveId.done();
      toast.success('Your update is published');
      onPosted();
      onClose();
    } catch (err: any) {
      // An update that did arrive needs its files; the next try finds them where they are.
      if (paths.length && !mayBeStored(id)) await removeUpdateMedia(paths, user.id);
      if (err?.name === 'AbortError') return;
      console.error('[StoryCreator] Publish error:', err);
      const type = classifyUpdateError(err);
      if (err?.hint === 'blocked_terms' || String(err?.message).includes('not allowed on SINC')) setError(err.message);
      else setError(type === 'authentication' ? 'Sign in again before posting.' : type === 'network' ? 'The connection was lost. Your update is still here: try again.' : 'Your update could not be published. Try again.');
    } finally {
      publishing.current = false;
      setBusy(false);
      setProgress(null);
    }
  };

  const title = step === 'pick' ? 'New update' : step === 'edit' ? (photos.length > 1 ? 'Edit photos' : 'Edit photo') : 'Review and publish';
  const back = step === 'details' && media?.kind === 'photo' ? () => setStep('edit') : step === 'pick' ? null : () => (media?.kind === 'text' ? setStep('pick') : photos.length > 1 ? setConfirmDiscard(true) : startOver());
  const percent = Math.round((progress ?? 0) * 100);

  return createPortal(
    <div className="story-creator-backdrop">
      <div
        ref={panel}
        className={`story-creator is-${step}${dragging ? ' is-dragging' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${ids}-title`}
        aria-busy={busy || opening}
        onDragOver={(e) => {
          if (!e.dataTransfer.types.includes('Files')) return;
          e.preventDefault();
          setDragging(!busy);
        }}
        onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && setDragging(false)}
        onDrop={(e) => {
          if (!e.dataTransfer.types.includes('Files')) return;
          e.preventDefault();
          setDragging(false);
          void open([...e.dataTransfer.files]);
        }}
        onPaste={(e) => {
          if (!e.clipboardData.files.length) return;
          e.preventDefault();
          void open([...e.clipboardData.files]);
        }}
      >
        <input ref={picker} type="file" accept={ACCEPT} multiple hidden onChange={picked} data-testid="story-file" />
        <input ref={photoCamera} type="file" accept="image/*" capture="environment" hidden onChange={picked} />
        <input ref={videoCamera} type="file" accept="video/*" capture="environment" hidden onChange={picked} />

        <header className="story-creator-head">
          {back && <button type="button" className="sinc-icon-btn" onClick={back} disabled={busy} aria-label="Back"><ArrowLeft size={20} /></button>}
          <h2 id={`${ids}-title`} ref={heading} tabIndex={-1}>{title}</h2>
          <button type="button" className="sinc-icon-btn" onClick={close} disabled={busy} aria-label="Close"><X size={20} /></button>
        </header>

        {step === 'pick' || !media ? (
          <div className="story-pick">
            <div className="story-pick-zone">
              <ImagePlus size={40} strokeWidth={1.5} aria-hidden="true" />
              <strong>{dragging ? 'Drop it here' : opening ? 'Opening…' : 'Add photos or a video'}</strong>
              {!hasCamera && <span>Drag them here, paste them, or choose files.</span>}
              <div className="story-pick-actions">
                <button type="button" className="sinc-btn sinc-btn-primary" data-autofocus onClick={() => choose(picker)} disabled={opening}>{hasCamera ? 'Choose from gallery' : 'Choose files'}</button>
                {hasCamera && (
                  <>
                    <button type="button" className="sinc-btn sinc-btn-secondary" onClick={() => choose(photoCamera)} disabled={opening}><Camera size={17} aria-hidden="true" /> Take photo</button>
                    <button type="button" className="sinc-btn sinc-btn-secondary" onClick={() => choose(videoCamera)} disabled={opening}><Video size={17} aria-hidden="true" /> Record video</button>
                  </>
                )}
              </div>
              <small>Up to {STORY_MAX_PHOTOS} photos (JPEG, PNG, WebP or HEIC), or one video (MP4, MOV or WebM, up to 60 seconds). 50 MB each at most.</small>
            </div>
            {error && <p className="story-composer-error" role="alert">{error}</p>}
            <button
              type="button"
              className="story-pick-text"
              onClick={() => {
                setMedia({ kind: 'text' });
                setError('');
                setStep('details');
              }}
              disabled={opening}
            >
              <Type size={20} aria-hidden="true" />
              <span><strong>Write a text update</strong>Share a thought without a photo</span>
            </button>
          </div>
        ) : (
          <>
            <div className="story-stage">
              <div className="story-frame">
                {current && <StoryStage key={current.id} photo={current.photo} edit={current.edit} layers={current.layers} selected={selected} editable={step === 'edit'} family={family} onEdit={setEdit} onLayers={setLayers} onSelect={select} />}
                {media.kind === 'video' && <video src={media.url} controls playsInline aria-label="Your video" />}
                {media.kind === 'text' && <div className="story-viewer-text">{caption || <span className="story-text-empty">Your words appear here</span>}</div>}
                {step === 'details' && (
                  <div className="story-frame-author">
                    <ChatAvatar name={user?.name || ''} url={user?.avatar_url || user?.avatarUrl} size={32} />
                    <span><strong>{user?.name}</strong>{categoryLabel(topic) ?? 'No topic yet'}</span>
                  </div>
                )}
                {step === 'details' && media.kind !== 'text' && caption.trim() && <p className={`story-frame-caption is-${media.kind}`}>{caption}</p>}
              </div>
            </div>

            <div className="story-side">
              <div className="story-side-body">
                {current && (
                  <ol className="story-photos" aria-label="Photos in this update">
                    {photos.map((p, i) => (
                      <li key={p.id}>
                        <button type="button" aria-pressed={i === shown} aria-label={`Photo ${i + 1} of ${photos.length}`} onClick={() => show(i)} disabled={busy}>
                          <img src={p.thumb} alt="" />
                          {photos.length > 1 && <span aria-hidden="true">{i + 1}</span>}
                        </button>
                      </li>
                    ))}
                    {photos.length < STORY_MAX_PHOTOS && (
                      <li><button type="button" className="story-photos-add" aria-label="Add photos" onClick={() => choose(picker)} disabled={busy || opening}><Plus size={20} aria-hidden="true" /></button></li>
                    )}
                  </ol>
                )}
                {media.kind !== 'text' && (
                  <div className="story-media-row">
                    {media.kind === 'video' && <span>{media.seconds ? `${clock(media.seconds)} · ` : ''}{(media.file.size / 1024 / 1024).toFixed(1)} MB</span>}
                    <button type="button" onClick={() => choose(picker, media.kind === 'photo')} disabled={busy || opening}><RefreshCw size={15} aria-hidden="true" /> Replace</button>
                    <button type="button" onClick={removeMedia} disabled={busy || opening}><Trash2 size={15} aria-hidden="true" /> Remove</button>
                  </div>
                )}

                {step === 'edit' && current ? (
                  <PhotoTools tool={tool} onTool={setTool} photo={current.photo} edit={current.edit} onEdit={setEdit} layers={current.layers} onLayers={setLayers} selected={selected} onSelect={select} />
                ) : (
                  <>
                    <label className="story-caption-field">
                      <span className="sinc-field-label">{media.kind === 'text' ? 'Your text' : 'Caption (optional)'}</span>
                      <textarea
                        className="sinc-textarea"
                        rows={media.kind === 'text' ? 5 : 3}
                        value={caption}
                        maxLength={STORY_CAPTION_MAX_LENGTH}
                        onChange={(e) => {
                          setCaption(e.target.value);
                          setError('');
                        }}
                        placeholder={media.kind === 'text' ? 'What do you want to share?' : 'Say something about it'}
                        disabled={busy}
                      />
                      <span className="sinc-field-hint">{caption.length} / {STORY_CAPTION_MAX_LENGTH}</span>
                    </label>
                    <TopicPicker
                      value={topic}
                      onChange={(id) => {
                        setTopic(id);
                        setTopicError('');
                      }}
                      open={topicOpen && !busy}
                      onOpenChange={setTopicOpen}
                      disabled={busy}
                      error={topicError}
                    />
                    <div className="story-audience">
                      {user?.is_private ? <Users size={18} aria-hidden="true" /> : <Globe size={18} aria-hidden="true" />}
                      <span>
                        <small>Who can see it</small>
                        <strong>{user?.is_private ? 'Your followers' : 'Everyone on SINC'}</strong>
                      </span>
                      <a href="/settings?section=privacy" target="_blank" rel="noreferrer">Privacy settings</a>
                    </div>
                    {media.kind === 'video' && <p className="story-hint">Videos are published as they are. Cropping, text and stickers work on photos.</p>}
                  </>
                )}
                {error && <p className="story-composer-error" role="alert">{error}</p>}
              </div>

              <footer className="story-side-foot">
                {busy ? (
                  <div className="composer-progress">
                    <span role="status">{media.kind === 'text' || progress === null || progress === 1 ? 'Publishing…' : `Uploading ${percent}%`}</span>
                    <progress value={progress ?? 0} max={1} aria-label="Upload progress" />
                    {media.kind !== 'text' && progress !== null && progress !== 1 && <button type="button" className="sinc-btn sinc-btn-secondary" onClick={() => upload.current?.abort()}>Cancel upload</button>}
                  </div>
                ) : step === 'edit' ? (
                  <button type="button" className="sinc-btn sinc-btn-primary" onClick={toDetails}>Next</button>
                ) : (
                  <button type="button" className="sinc-btn sinc-btn-primary" onClick={() => void publish()} disabled={opening}>{opening ? 'Opening…' : 'Publish Update'}</button>
                )}
              </footer>
            </div>
            {dragging && <div className="composer-drop">{current ? 'Drop photos to add them' : 'Drop it to replace this one'}</div>}
          </>
        )}
      </div>

      {terms.dialog}
      <Dialog
        open={confirmDiscard}
        onClose={() => setConfirmDiscard(false)}
        tone="danger"
        title="Discard this update?"
        description="What you made here will be lost."
        footer={
          <>
            <button type="button" className="sinc-btn sinc-btn-secondary" onClick={() => setConfirmDiscard(false)}>Keep editing</button>
            <button type="button" className="sinc-btn sinc-btn-danger" onClick={onClose}>Discard</button>
          </>
        }
      >
        <span />
      </Dialog>
    </div>,
    document.body,
  );
}
