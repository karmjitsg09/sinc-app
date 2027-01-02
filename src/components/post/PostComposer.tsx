'use client';

import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Code, GalleryHorizontal, Image as ImageIcon, LayoutGrid, Link as LinkIcon, Smile, Video, X } from 'lucide-react';
import { POST_MAX_LENGTH } from '@sinc/shared';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { createPost, DEFAULT_SETTINGS, type FormattedPost } from '../../lib/postService';
import { measureFile } from '../../lib/mediaRatio';
import { firstFrame } from '../../lib/videoCover';
import EmojiPicker from '../../messaging/components/EmojiPicker';
import { anchorBelow, type MenuAnchor } from '../../messaging/components/ActionMenu';
import ChatAvatar from '../../messaging/components/ChatAvatar';
import CodeEditor from '../code/CodeEditor';
import LanguagePicker from '../code/LanguagePicker';
import FieldError from '../FieldError';
import Dialog from '../moderation/Dialog';
import { useCommunityTermsGate } from '../moderation/useCommunityTermsGate';
import PostMedia from '../PostMedia';
import TopicPicker, { TOPIC_NEEDED } from '../topics/TopicPicker';
import PostSettings, { AudienceSelect, AUDIENCES, useCover } from './PostSettings';
import { useMentions } from './useMentions';
import { useModKey } from '../../lib/shortcuts';
import { useSaveId } from '../../lib/saveOnce';

const MAX_PHOTOS = 5;
const MB = 1024 * 1024;
const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
const VIDEO_TYPES = ['video/mp4', 'video/quicktime', 'video/webm'];

interface Attachment {
  file: File;
  type: 'image' | 'video';
  url: string;
  width?: number;
  height?: number;
  /** What the picture shows. Stays with it when the pictures change places. */
  alt?: string;
}

export interface PostComposerProps {
  /** What to start with: the photo or video picker, or the link or code field. */
  initialMediaType?: string;
  autoFocus?: boolean;
  onPublished: (post: FormattedPost) => void;
  onCancel: () => void;
}

/** Write a post: text, up to five photos or a video, a link and code, with a preview of how the media will look. */
export default function PostComposer({ initialMediaType = 'none', autoFocus, onPublished, onCancel }: PostComposerProps) {
  const { user } = useAuth();
  const toast = useToast();
  const terms = useCommunityTermsGate();
  const [text, setText] = useState('');
  // Empty until the member chooses: a topic is never filled in for them.
  const [topic, setTopic] = useState('');
  const [topicOpen, setTopicOpen] = useState(false);
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);
  const [cover, setCover] = useCover();
  const [files, setFiles] = useState<Attachment[]>([]);
  const [layout, setLayout] = useState<'collage' | 'carousel'>('collage');
  const [link, setLink] = useState<string | null>(initialMediaType === 'link' ? '' : null);
  const [code, setCode] = useState<string | null>(initialMediaType === 'code' ? '' : null);
  const [language, setLanguage] = useState('javascript');
  const [emojiAt, setEmojiAt] = useState<MenuAnchor | null>(null);
  const [dragging, setDragging] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  // One message per place it can belong to, so each shows next to what needs fixing.
  const [textError, setTextError] = useState('');
  const [mediaError, setMediaError] = useState('');
  const [topicError, setTopicError] = useState('');
  const mod = useModKey();
  const [submitError, setSubmitError] = useState('');
  const input = useRef<HTMLTextAreaElement>(null);
  const photoPicker = useRef<HTMLInputElement>(null);
  const videoPicker = useRef<HTMLInputElement>(null);
  const upload = useRef<AbortController | null>(null);
  const saveId = useSaveId();
  const mentions = useMentions(input, setText);

  const busy = progress !== null;
  const left = POST_MAX_LENGTH - text.trim().length;
  const hasDraft = !!(text.trim() || files.length || link?.trim() || code?.trim());

  useLayoutEffect(() => {
    const el = input.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [text]);

  useEffect(() => {
    if (autoFocus) input.current?.focus();
    const picker = { image: photoPicker, video: videoPicker }[initialMediaType];
    // A browser opens the picker only shortly after a click; if it refuses, the button is right there.
    const timer = picker && setTimeout(() => picker.current?.click(), 100);
    return () => clearTimeout(timer);
  }, [autoFocus, initialMediaType]);

  // The previews hold on to the files until they are released.
  const current = useRef(files);
  useEffect(() => {
    current.current = files;
  });
  useEffect(() => () => {
    upload.current?.abort();
    current.current.forEach((f) => URL.revokeObjectURL(f.url));
  }, []);

  // Leaving the site would lose what was written.
  useEffect(() => {
    if (!hasDraft) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [hasDraft]);

  const addFiles = async (list: File[]) => {
    if (!list.length || busy) return;
    setMediaError('');
    setSubmitError('');
    const video = list.find((f) => f.type.startsWith('video/'));
    if (video) {
      if (!VIDEO_TYPES.includes(video.type)) return setMediaError('Use an MP4, MOV or WebM video.');
      if (video.size > 50 * MB) return setMediaError('A video can be up to 50 MB.');
      if (files.length || list.length > 1) setMediaError('A post holds one video or up to five photos. Only the video was kept.');
      const url = URL.createObjectURL(video);
      const size = await measureFile(url, 'video');
      files.forEach((f) => URL.revokeObjectURL(f.url));
      setCover(null);
      if (!topic) setTopicOpen(true);
      return setFiles([{ file: video, type: 'video', url, ...size }]);
    }

    const kept = files.filter((f) => f.type === 'image');
    const good = list.filter((f) => PHOTO_TYPES.includes(f.type) && f.size <= 20 * MB);
    const added = good.slice(0, MAX_PHOTOS - kept.length);
    if (good.length < list.length) setMediaError('Photos must be JPEG, PNG, WebP or GIF and up to 20 MB each. The others were left out.');
    else if (added.length < good.length) setMediaError('A post holds up to 5 photos. The rest were left out.');
    const photos = await Promise.all(added.map(async (file): Promise<Attachment> => {
      const url = URL.createObjectURL(file);
      return { file, type: 'image', url, ...(await measureFile(url, 'image')) };
    }));
    files.filter((f) => f.type === 'video').forEach((f) => URL.revokeObjectURL(f.url));
    setFiles([...kept, ...photos]);
    if (photos.length && !topic) setTopicOpen(true);
    setTextError('');
  };

  const pick = (e: React.ChangeEvent<HTMLInputElement>) => {
    void addFiles([...(e.target.files ?? [])]);
    e.target.value = '';
  };
  const removeFile = (file: Attachment) => {
    URL.revokeObjectURL(file.url);
    setFiles((now) => now.filter((f) => f !== file));
    setMediaError('');
  };
  const move = (from: number, to: number) =>
    setFiles((now) => {
      const next = [...now];
      next.splice(to, 0, ...next.splice(from, 1));
      return next;
    });

  const addEmoji = (emoji: string) => {
    const el = input.current;
    const at = el?.selectionStart ?? text.length;
    setText(text.slice(0, at) + emoji + text.slice(el?.selectionEnd ?? at));
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(at + emoji.length, at + emoji.length);
    });
  };

  const publish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || left < 0) return;
    setTextError('');
    setSubmitError('');
    if (!user?.id) return setSubmitError('Sign in to create a post.');
    if (!hasDraft) {
      setTextError('Write something, or attach a photo, video, link or code.');
      input.current?.focus();
      return;
    }
    if (link?.trim() && !/^https?:\/\/\S+$/i.test(link.trim())) return setSubmitError('The link must start with http:// or https://.');
    if (!topic) {
      setTopicError(TOPIC_NEEDED);
      return setTopicOpen(true);
    }
    if (!(await terms.ensureAccepted(user.id))) return;

    setProgress(0);
    upload.current = new AbortController();
    try {
      // Without a chosen cover the post shows its first moment while the video loads.
      const first = files[0]?.type === 'video' && !cover ? await firstFrame(files[0].url) : null;
      const post = await createPost({
        id: saveId.for([topic, text, files, layout, link, code, language, settings, cover]),
        domain: topic,
        content: text,
        mediaItems: files,
        layout: files.length > 1 ? layout : 'single',
        linkUrl: link,
        codeSnippet: code,
        codeLanguage: language,
        settings: { ...settings, alts: files.map((f) => f.alt ?? '') },
        cover: cover ?? (first && { ...first, type: 'image' }),
        onProgress: setProgress,
        signal: upload.current.signal,
      });
      saveId.done();
      toast.success('Post published');
      onPublished(post);
    } catch (err: any) {
      if (err.name !== 'AbortError') {
        console.error('[PostComposer] Publish error:', err);
        setSubmitError(err.message || 'The post could not be published. Please try again.');
      }
      setProgress(null);
    }
  };

  const cancel = () => (busy ? upload.current?.abort() : hasDraft ? setConfirmDiscard(true) : onCancel());

  return (
    <form
      className={`composer${dragging ? ' is-dragging' : ''}`}
      onSubmit={publish}
      aria-label="New post"
      aria-busy={busy}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes('Files')) return;
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && setDragging(false)}
      onDrop={(e) => {
        if (!e.dataTransfer.types.includes('Files')) return;
        e.preventDefault();
        setDragging(false);
        void addFiles([...e.dataTransfer.files]);
      }}
      onPaste={(e) => {
        const pasted = [...e.clipboardData.files];
        if (!pasted.length) return;
        e.preventDefault();
        void addFiles(pasted);
      }}
    >
      {terms.dialog}
      <div className="composer-head">
        <ChatAvatar name={user?.name || ''} url={user?.avatar_url || user?.avatarUrl} size={44} />
        <div>
          <strong className="composer-name">{user?.name}</strong>
          <div className="composer-selects">
            <AudienceSelect value={settings.audience} onChange={(audience) => setSettings({ ...settings, audience })} disabled={busy} />
            <span className="composer-audience-hint">{AUDIENCES[settings.audience].hint}</span>
          </div>
        </div>
      </div>

      <div className="mention-field">
        <textarea
          ref={input}
          {...mentions.field}
          className="composer-text"
          rows={3}
          value={text}
          disabled={busy}
          placeholder="What's on your mind?"
          aria-label="Post text"
          aria-invalid={!!textError || left < 0}
          aria-describedby={textError ? 'post-content-error' : undefined}
          onChange={(e) => {
            setText(e.target.value);
            setTextError('');
          }}
          onKeyDown={(e) => {
            if (mentions.keyDown(e)) return;
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) e.currentTarget.form?.requestSubmit();
          }}
        />
        {mentions.list}
      </div>
      <FieldError id="post-content-error" message={textError} />

      {files.length > 0 && (
        <div className="composer-media">
          <PostMedia
            key={files.map((f) => f.url).join()}
            layout={files.length > 1 ? layout : 'single'}
            cover={cover?.url}
            media={files.map((f, i) => ({ media_url: f.url, media_type: f.type, display_order: i, ratio: f.width && f.height ? f.width / f.height : null }))}
          />
          <ul className="composer-files" aria-label="Attached files">
            {files.map((f, i) => (
              <li key={f.url}>
                {f.type === 'image' ? <img src={f.url} alt={`Photo ${i + 1}: ${f.file.name}`} /> : <span className="composer-video-mark"><Video size={20} aria-hidden="true" /><span>{(f.file.size / MB).toFixed(1)} MB</span></span>}
                <button type="button" className="composer-file-remove" onClick={() => removeFile(f)} disabled={busy} aria-label={f.type === 'image' ? `Remove photo ${i + 1}` : 'Remove video'}><X size={14} /></button>
                {files.length > 1 && (
                  <span className="composer-file-move">
                    <button type="button" onClick={() => move(i, i - 1)} disabled={busy || i === 0} aria-label={`Move photo ${i + 1} earlier`}><ChevronLeft size={15} /></button>
                    <button type="button" onClick={() => move(i, i + 1)} disabled={busy || i === files.length - 1} aria-label={`Move photo ${i + 1} later`}><ChevronRight size={15} /></button>
                  </span>
                )}
              </li>
            ))}
          </ul>
          {files.length > 1 && (
            <div className="composer-layout" role="group" aria-label="How the photos are shown">
              <button type="button" aria-pressed={layout === 'collage'} onClick={() => setLayout('collage')} disabled={busy}><LayoutGrid size={16} aria-hidden="true" />Grid</button>
              <button type="button" aria-pressed={layout === 'carousel'} onClick={() => setLayout('carousel')} disabled={busy}><GalleryHorizontal size={16} aria-hidden="true" />Swipe</button>
            </div>
          )}
        </div>
      )}
      <FieldError id="post-media-error" message={mediaError} />

      {link !== null && (
        <div className="composer-extra">
          <LinkIcon size={17} aria-hidden="true" />
          <input type="url" inputMode="url" value={link} onChange={(e) => setLink(e.target.value)} disabled={busy} placeholder="https://example.com/article" aria-label="Link address" autoFocus />
          <button type="button" className="sinc-icon-btn" onClick={() => setLink(null)} disabled={busy} aria-label="Remove the link"><X size={17} /></button>
        </div>
      )}
      {code !== null && (
        <div className="composer-code">
          <div className="post-code-bar">
            <LanguagePicker value={language} onChange={setLanguage} disabled={busy} />
            <button type="button" onClick={() => setCode(null)} disabled={busy} aria-label="Remove the code"><X size={16} /></button>
          </div>
          <CodeEditor value={code} onChange={setCode} language={language} disabled={busy} />
        </div>
      )}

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
      <PostSettings
        value={{ ...settings, alts: files.map((f) => f.alt ?? '') }}
        onChange={({ alts, ...change }) => {
          if (alts) setFiles((now) => now.map((f, i) => ({ ...f, alt: alts[i] })));
          setSettings((now) => ({ ...now, ...change }));
        }}
        disabled={busy}
        photos={files.filter((f) => f.type === 'image').map((f) => f.url)}
        video={files.find((f) => f.type === 'video')?.url}
        cover={cover?.url}
        onCover={setCover}
      />

      {busy && (
        <div className="composer-progress">
          <span role="status">{!files.length ? 'Publishing…' : progress < 1 ? `Uploading ${files[0].type === 'video' ? 'video' : files.length === 1 ? 'photo' : 'photos'}… ${Math.round(progress * 100)}%` : 'Finishing up…'}</span>
          <progress max={1} value={files.length ? progress : undefined} aria-label="Upload progress" />
        </div>
      )}
      <FieldError id="post-submit-error" message={submitError} />

      <div className="composer-foot">
        <div className="composer-tools" role="group" aria-label="Add to your post">
          <button type="button" onClick={() => photoPicker.current?.click()} disabled={busy || files.filter((f) => f.type === 'image').length >= MAX_PHOTOS} title="Add photos"><ImageIcon size={20} aria-hidden="true" /><span>Photo</span></button>
          <button type="button" onClick={() => videoPicker.current?.click()} disabled={busy} title="Add a video"><Video size={20} aria-hidden="true" /><span>Video</span></button>
          <button type="button" onClick={() => setLink(link === null ? '' : null)} disabled={busy} aria-pressed={link !== null} title="Add a link"><LinkIcon size={20} aria-hidden="true" /><span>Link</span></button>
          <button type="button" onClick={() => setCode(code === null ? '' : null)} disabled={busy} aria-pressed={code !== null} title="Add code"><Code size={20} aria-hidden="true" /><span>Code</span></button>
          <button type="button" onClick={(e) => setEmojiAt(anchorBelow(e.currentTarget))} disabled={busy} aria-haspopup="menu" title="Add an emoji"><Smile size={20} aria-hidden="true" /><span>Emoji</span></button>
        </div>
        <div className="composer-submit">
          {left < 300 && <span className={`composer-count${left < 0 ? ' is-over' : ''}`} role="status">{left < 0 ? `${-left} too long` : left}</span>}
          <button type="button" className="sinc-btn sinc-btn-ghost" onClick={cancel}>Cancel</button>
          <button type="submit" className="sinc-btn sinc-btn-primary" disabled={busy || left < 0} aria-keyshortcuts="Control+Enter Meta+Enter">{busy ? 'Posting…' : <>Post<kbd className="composer-key" aria-hidden="true">{mod} ↵</kbd></>}</button>
        </div>
      </div>
      <input ref={photoPicker} type="file" accept={PHOTO_TYPES.join()} multiple hidden onChange={pick} />
      <input ref={videoPicker} type="file" accept={VIDEO_TYPES.join()} hidden onChange={pick} />
      {dragging && <div className="composer-drop" aria-hidden="true"><ImageIcon size={28} /><span>Drop photos or a video here</span></div>}

      {emojiAt && <EmojiPicker anchor={emojiAt} label="Emoji" onPick={addEmoji} onClose={() => setEmojiAt(null)} />}
      <Dialog
        open={confirmDiscard}
        onClose={() => setConfirmDiscard(false)}
        tone="danger"
        title="Discard this post?"
        description="What you wrote and attached will be lost."
        footer={
          <>
            <button type="button" className="sinc-btn sinc-btn-secondary" onClick={() => setConfirmDiscard(false)}>Keep editing</button>
            <button type="button" className="sinc-btn sinc-btn-danger" onClick={onCancel}>Discard</button>
          </>
        }
      >
        {null}
      </Dialog>
    </form>
  );
}
