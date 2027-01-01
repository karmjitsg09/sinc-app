'use client';

import React, { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, Camera, Globe, ImagePlus, RefreshCw, Trash2, Type, Users, Video, X } from 'lucide-react';
import { STORY_CAPTION_MAX_LENGTH, STORY_IMAGE_TYPES, STORY_VIDEO_TYPES, categoryLabel, validateStoryMedia } from '@sinc/shared';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { NO_EDIT, openPhoto, renderStory, type StoryLayer } from '../../lib/storyRender';
import { classifyUpdateError, createUpdate, removeUpdateMedia, uploadUpdateMedia } from '../../lib/updatesService';
import { useMediaQuery } from '../../lib/useMediaQuery';
import { useModal } from '../../lib/useModal';
import ChatAvatar from '../../messaging/components/ChatAvatar';
import Dialog from '../moderation/Dialog';
import { useCommunityTermsGate } from '../moderation/useCommunityTermsGate';
import TopicPicker, { TOPIC_NEEDED } from '../topics/TopicPicker';
import PhotoTools, { type Tool } from './PhotoTools';
import StoryStage from './StoryStage';

const ACCEPT = [...STORY_IMAGE_TYPES, ...STORY_VIDEO_TYPES].join(',');

type Media =
  | { kind: 'photo'; photo: HTMLCanvasElement }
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

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

/** Make a story: choose a photo or video, edit it, then add a caption and topic and publish. Mount it to open it. */
export default function StoryCreator({ onClose, onPosted }: { onClose: () => void; onPosted: () => void }) {
  const { user } = useAuth();
  const toast = useToast();
  const terms = useCommunityTermsGate();
  const ids = useId();
  const hasCamera = useMediaQuery('(pointer: coarse)');
  const [step, setStep] = useState<'pick' | 'edit' | 'details'>('pick');
  const [media, setMedia] = useState<Media | null>(null);
  const [opening, setOpening] = useState(false);
  const [edit, setEdit] = useState(NO_EDIT);
  const [layers, setLayers] = useState<StoryLayer[]>([]);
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

  const hasDraft = media?.kind === 'photo' || media?.kind === 'video' || !!caption.trim();
  const close = () => {
    if (busy) return;
    if (hasDraft) setConfirmDiscard(true);
    else onClose();
  };
  useModal(true, panel, close);

  // The button that was pressed is gone on the next screen, so the keyboard goes to its title.
  const shown = useRef(step);
  useEffect(() => {
    if (shown.current !== step) heading.current?.focus();
    shown.current = step;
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

  const open = async (file?: File) => {
    if (!file || busy || opening) return;
    setError('');
    const problem = validateStoryMedia(file);
    if (problem) return setError(problem);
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
        const photo = await openPhoto(file).catch(() => {
          throw new Error(/hei[cf]/.test(file.type) ? 'This browser cannot open HEIC photos. Save it as a JPEG, or post it from your phone.' : 'That photo could not be opened. It may be damaged.');
        });
        setMedia({ kind: 'photo', photo });
        setEdit(NO_EDIT);
        setTool('crop');
        setStep('edit');
      }
    } catch (err) {
      setError((err as Error).message);
    }
    setOpening(false);
  };
  const picked = (e: React.ChangeEvent<HTMLInputElement>) => {
    void open(e.target.files?.[0]);
    e.target.value = '';
  };
  const removeMedia = () => {
    setMedia(null);
    setLayers([]);
    setSelected(null);
    setError('');
    setStep('pick');
  };
  const select = (layer: StoryLayer | null) => {
    setSelected(layer?.id ?? null);
    if (layer) setTool(layer.kind);
  };
  const toDetails = () => {
    setLayers((all) => all.filter((l) => l.text.trim()));
    setSelected(null);
    setStep('details');
  };

  const publish = async () => {
    if (!media || opening || publishing.current) return;
    setError('');
    if (!user?.id) return setError('Sign in again before posting.');
    if (media.kind === 'text' && !caption.trim()) return setError('Write something for your story first.');
    if (!topic) {
      setTopicError(TOPIC_NEEDED);
      return setTopicOpen(true);
    }
    // Set at once: a second press could come before the screen shows that the first one worked.
    publishing.current = true;
    setBusy(true);
    const stop = new AbortController();
    upload.current = stop;
    let path: string | null = null;
    try {
      if (!(await terms.ensureAccepted(user.id))) return;
      setProgress(0);
      const id = crypto.randomUUID();
      if (media.kind !== 'text') {
        const file = media.kind === 'photo' ? await renderStory(media.photo, edit, layers, family) : media.file;
        path = await uploadUpdateMedia(file, user.id, id, setProgress, stop.signal);
      }
      stop.signal.throwIfAborted();
      setProgress(1);
      const { error: failed } = await createUpdate({
        id,
        userId: user.id,
        categoryId: topic,
        content: caption.trim(),
        mediaUrl: path,
        mediaType: { photo: 'image', video: 'video', text: 'none' }[media.kind],
      });
      if (failed) throw failed;
      toast.success('Your story is published');
      onPosted();
      onClose();
    } catch (err: any) {
      if (path) await removeUpdateMedia(path, user.id);
      if (err?.name === 'AbortError') return;
      console.error('[StoryCreator] Publish error:', err);
      const type = classifyUpdateError(err);
      if (err?.hint === 'blocked_terms' || String(err?.message).includes('not allowed on SINC')) setError(err.message);
      else setError(type === 'authentication' ? 'Sign in again before posting.' : type === 'network' ? 'The connection was lost. Your story is still here: try again.' : 'Your story could not be published. Try again.');
    } finally {
      publishing.current = false;
      setBusy(false);
      setProgress(null);
    }
  };

  const title = step === 'pick' ? 'New story' : step === 'edit' ? 'Edit photo' : 'Review and publish';
  const back = step === 'details' && media?.kind === 'photo' ? () => setStep('edit') : step === 'pick' ? null : () => (media?.kind === 'text' ? setStep('pick') : removeMedia());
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
          void open(e.dataTransfer.files[0]);
        }}
        onPaste={(e) => {
          if (!e.clipboardData.files.length) return;
          e.preventDefault();
          void open(e.clipboardData.files[0]);
        }}
      >
        <input ref={picker} type="file" accept={ACCEPT} hidden onChange={picked} data-testid="story-file" />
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
              <strong>{dragging ? 'Drop it here' : opening ? 'Opening…' : 'Add a photo or video'}</strong>
              {!hasCamera && <span>Drag it here, paste it, or choose a file.</span>}
              <div className="story-pick-actions">
                <button type="button" className="sinc-btn sinc-btn-primary" data-autofocus onClick={() => picker.current?.click()} disabled={opening}>{hasCamera ? 'Choose from gallery' : 'Choose file'}</button>
                {hasCamera && (
                  <>
                    <button type="button" className="sinc-btn sinc-btn-secondary" onClick={() => photoCamera.current?.click()} disabled={opening}><Camera size={17} aria-hidden="true" /> Take photo</button>
                    <button type="button" className="sinc-btn sinc-btn-secondary" onClick={() => videoCamera.current?.click()} disabled={opening}><Video size={17} aria-hidden="true" /> Record video</button>
                  </>
                )}
              </div>
              <small>JPEG, PNG, WebP or HEIC. MP4, MOV or WebM up to 60 seconds. 50 MB at most.</small>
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
              <span><strong>Write a text story</strong>Share a thought without a photo</span>
            </button>
          </div>
        ) : (
          <>
            <div className="story-stage">
              <div className="story-frame">
                {media.kind === 'photo' && <StoryStage photo={media.photo} edit={edit} layers={layers} selected={selected} editable={step === 'edit'} family={family} onEdit={setEdit} onLayers={setLayers} onSelect={select} />}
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
                {media.kind !== 'text' && (
                  <div className="story-media-row">
                    {media.kind === 'video' && <span>{media.seconds ? `${clock(media.seconds)} · ` : ''}{(media.file.size / 1024 / 1024).toFixed(1)} MB</span>}
                    <button type="button" onClick={() => picker.current?.click()} disabled={busy || opening}><RefreshCw size={15} aria-hidden="true" /> Replace</button>
                    <button type="button" onClick={removeMedia} disabled={busy || opening}><Trash2 size={15} aria-hidden="true" /> Remove</button>
                  </div>
                )}

                {step === 'edit' && media.kind === 'photo' ? (
                  <PhotoTools tool={tool} onTool={setTool} photo={media.photo} edit={edit} onEdit={setEdit} layers={layers} onLayers={setLayers} selected={selected} onSelect={select} />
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
                  <button type="button" className="sinc-btn sinc-btn-primary" onClick={() => void publish()} disabled={opening}>{opening ? 'Opening…' : 'Publish Story'}</button>
                )}
              </footer>
            </div>
            {dragging && <div className="composer-drop">Drop it to replace this one</div>}
          </>
        )}
      </div>

      {terms.dialog}
      <Dialog
        open={confirmDiscard}
        onClose={() => setConfirmDiscard(false)}
        tone="danger"
        title="Discard this story?"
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
