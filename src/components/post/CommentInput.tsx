'use client';

import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { SendHorizontal, Smile } from 'lucide-react';
import { COMMENT_MAX_LENGTH } from '@sinc/shared';
import { useMediaQuery } from '../../lib/useMediaQuery';
import { useMentions } from './useMentions';
import EmojiPicker from '../../messaging/components/EmojiPicker';
import { anchorBelow, type MenuAnchor } from '../../messaging/components/ActionMenu';
import { withKey } from '../../lib/shortcuts';

interface Props {
  label: string;
  initial?: string;
  /** What does not count as something to send: the words being edited, or the name a reply starts with. */
  unchanged?: string;
  autoFocus?: boolean;
  submitLabel?: string;
  /** Resolves to false when it could not be saved; then the words come back. */
  onSubmit: (text: string) => Promise<boolean>;
  onCancel?: () => void;
}

/** The box for a comment, a reply or an edit. It grows with the text. */
export default function CommentInput({ label, initial = '', unchanged = initial, autoFocus, submitLabel = 'Send', onSubmit, onCancel }: Props) {
  const [text, setText] = useState(initial);
  const [emojiAt, setEmojiAt] = useState<MenuAnchor | null>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  // Phones: Return adds a line, as in the chat, and the button sends.
  const touch = useMediaQuery('(hover: none) and (pointer: coarse)');
  const mentions = useMentions(input, setText);
  const left = COMMENT_MAX_LENGTH - text.trim().length;
  const ready = !!text.trim() && left >= 0 && text.trim() !== unchanged.trim();

  useEffect(() => {
    if (!autoFocus) return;
    input.current?.focus();
    input.current?.setSelectionRange(text.length, text.length);
    // Only when the box appears.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useLayoutEffect(() => {
    const el = input.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [text]);

  const submit = async () => {
    if (!ready) return;
    const words = text;
    setText('');
    // Give the words back, unless the member has already started writing something else.
    if (!(await onSubmit(words.trim()))) setText((now) => now || words);
  };

  const addEmoji = (emoji: string) => {
    const el = input.current;
    const at = el?.selectionStart ?? text.length;
    setText(text.slice(0, at) + emoji + text.slice(el?.selectionEnd ?? at));
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(at + emoji.length, at + emoji.length);
    });
  };

  return (
    <form
      className="comment-form"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <div className="comment-box mention-field">
        <textarea
          ref={input}
          {...mentions.field}
          data-autofocus={autoFocus || undefined}
          rows={1}
          value={text}
          placeholder={label}
          aria-label={label}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (mentions.keyDown(e)) return;
            if (e.key === 'Enter' && !e.shiftKey && !touch && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void submit();
            } else if (e.key === 'Escape' && onCancel) {
              e.stopPropagation();
              onCancel();
            }
          }}
        />
        <button type="button" className="comment-tool" onClick={(e) => setEmojiAt(anchorBelow(e.currentTarget))} aria-label="Add an emoji" aria-haspopup="menu"><Smile size={19} /></button>
        <button type="submit" className="comment-send" disabled={!ready} aria-label={submitLabel} title={touch ? undefined : withKey(submitLabel, 'Enter')}><SendHorizontal size={18} /></button>
        {mentions.list}
      </div>
      {(left < 100 || onCancel) && (
        <div className="comment-form-foot">
          {onCancel && <button type="button" className="comment-act" onClick={onCancel}>Cancel</button>}
          {left < 100 && <span className={left < 0 ? 'is-over' : undefined} role="status">{left < 0 ? `${-left} characters too long` : `${left} left`}</span>}
        </div>
      )}
      {emojiAt && <EmojiPicker anchor={emojiAt} label="Emoji" onPick={addEmoji} onClose={() => setEmojiAt(null)} />}
    </form>
  );
}
