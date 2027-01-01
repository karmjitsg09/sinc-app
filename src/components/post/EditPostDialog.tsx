'use client';

import React, { useState } from 'react';
import { categoryForDomainValue, POST_MAX_LENGTH } from '@sinc/shared';
import { useToast } from '../../context/ToastContext';
import { type FormattedPost, updatePost } from '../../lib/postService';
import { parseProfileItemRef, replaceCaption } from '../../lib/profileItemPostService';
import Dialog from '../moderation/Dialog';
import TopicPicker from '../topics/TopicPicker';
import { AudienceSelect } from './PostSelects';

/** Change the words, the topic or the audience of your own post. Pictures, links and code stay as they are. */
export default function EditPostDialog({ post, onClose, onSaved }: { post: FormattedPost; onClose: () => void; onSaved: (post: FormattedPost) => void }) {
  const toast = useToast();
  const { caption, itemRef } = parseProfileItemRef(post.content);
  const [text, setText] = useState(caption);
  const oldTopic = categoryForDomainValue(post.domain)?.id ?? '';
  const [topic, setTopic] = useState(oldTopic);
  const [topicOpen, setTopicOpen] = useState(false);
  const [isPrivate, setIsPrivate] = useState(!!post.is_private);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const content = replaceCaption(post.content, text);
  const needsText = !post.media.length && !post.link_url && !post.code_snippet && !itemRef;
  const tooLong = content.length - POST_MAX_LENGTH;
  const changed = text.trim() !== caption || topic !== oldTopic || isPrivate !== !!post.is_private;

  const save = async () => {
    if (needsText && !text.trim()) return setError('Write something. This post has nothing else in it.');
    setSaving(true);
    setError('');
    try {
      onSaved(await updatePost(post.id, post.user_id, { content, is_private: isPrivate, ...(topic !== oldTopic && { domain: topic }) }));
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
        <AudienceSelect isPrivate={isPrivate} onChange={setIsPrivate} disabled={saving} />
      </div>
      <textarea data-autofocus className="sinc-textarea post-edit-text" rows={6} value={text} onChange={(e) => setText(e.target.value)} disabled={saving} placeholder={needsText ? "What's on your mind?" : 'Add a caption'} aria-label="Post text" />
      <TopicPicker value={topic} onChange={setTopic} open={topicOpen} onOpenChange={setTopicOpen} disabled={saving} />
      {tooLong > 0 && <p className="sinc-form-error" role="status">{tooLong} characters too long</p>}
      {error && <p className="sinc-form-error" role="alert">{error}</p>}
    </Dialog>
  );
}
