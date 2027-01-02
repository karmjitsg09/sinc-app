'use client';

import React, { useRef, useState } from 'react';
import { categoryForDomainValue, POST_MAX_LENGTH } from '@sinc/shared';
import { useToast } from '../../context/ToastContext';
import { type FormattedPost, settingsOf, updatePost } from '../../lib/postService';
import { parseProfileItemRef, replaceCaption } from '../../lib/profileItemPostService';
import Dialog from '../moderation/Dialog';
import TopicPicker from '../topics/TopicPicker';
import { usePostMediaUrls } from '../../lib/usePostMediaUrls';
import PostSettings, { AudienceSelect, AUDIENCES, useCover } from './PostSettings';
import { useMentions } from './useMentions';

/** Change the words, the topic and the settings of your own post. Its files, links and code stay as they are. */
export default function EditPostDialog({ post, onClose, onSaved }: { post: FormattedPost; onClose: () => void; onSaved: (post: FormattedPost) => void }) {
  const toast = useToast();
  const { caption, itemRef } = parseProfileItemRef(post.content);
  const [text, setText] = useState(caption);
  const oldTopic = categoryForDomainValue(post.domain)?.id ?? '';
  const [topic, setTopic] = useState(oldTopic);
  const [topicOpen, setTopicOpen] = useState(false);
  const before = settingsOf(post);
  const [settings, setSettings] = useState(before);
  const [cover, setCover] = useCover();
  const input = useRef<HTMLTextAreaElement>(null);
  const mentions = useMentions(input, setText);
  const { resolve } = usePostMediaUrls([...post.media.map((m) => m.media_url), post.video_cover]);
  const photos = post.media.filter((m) => m.media_type !== 'video');
  const video = photos.length ? undefined : post.media[0]?.media_url;
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const content = replaceCaption(post.content, text);
  const needsText = !post.media.length && !post.link_url && !post.code_snippet && !itemRef;
  const tooLong = content.length - POST_MAX_LENGTH;
  const changed = text.trim() !== caption || topic !== oldTopic || !!cover || JSON.stringify(settings) !== JSON.stringify(before);

  const save = async () => {
    if (needsText && !text.trim()) return setError('Write something. This post has nothing else in it.');
    setSaving(true);
    setError('');
    try {
      onSaved(await updatePost(post.id, post.user_id, { content, settings, cover, ...(topic !== oldTopic && { domain: topic }) }));
      toast.success('Post updated');
      onClose();
    } catch (err) {
      console.error('[EditPostDialog] Save error:', err);
      setError('Your changes could not be saved. Please try again.');
      setSaving(false);
    }
  };

  return (
    <Dialog
      open
      onClose={saving ? undefined : onClose}
      title="Edit post"
      footer={
        <>
          <button type="button" className="sinc-btn sinc-btn-secondary" onClick={onClose} disabled={saving}>Cancel</button>
          <button type="button" className="sinc-btn sinc-btn-primary" onClick={() => void save()} disabled={saving || !changed || tooLong > 0}>{saving ? 'Saving…' : 'Save changes'}</button>
        </>
      }
    >
      <div className="composer-selects">
        <AudienceSelect value={settings.audience} onChange={(audience) => setSettings({ ...settings, audience })} disabled={saving} />
        <span className="composer-audience-hint">{AUDIENCES[settings.audience].hint}</span>
      </div>
      <div className="mention-field">
        <textarea ref={input} {...mentions.field} onKeyDown={mentions.keyDown} data-autofocus className="sinc-textarea post-edit-text" rows={6} value={text} onChange={(e) => setText(e.target.value)} disabled={saving} placeholder={needsText ? "What's on your mind?" : 'Add a caption'} aria-label="Post text" />
        {mentions.list}
      </div>
      <TopicPicker value={topic} onChange={setTopic} open={topicOpen} onOpenChange={setTopicOpen} disabled={saving} />
      <PostSettings
        value={settings}
        onChange={(change) => setSettings((now) => ({ ...now, ...change }))}
        disabled={saving}
        photos={photos.map((m) => resolve(m.media_url))}
        video={video && resolve(video)}
        cover={cover?.url ?? resolve(post.video_cover)}
        onCover={setCover}
      />
      {tooLong > 0 && <p className="sinc-form-error" role="status">{tooLong} characters too long</p>}
      {error && <p className="sinc-form-error" role="alert">{error}</p>}
    </Dialog>
  );
}
