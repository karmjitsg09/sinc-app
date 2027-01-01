'use client';

import React, { useLayoutEffect, useRef, useState } from 'react';

const LINK = /(https?:\/\/[^\s<>"]*[^\s<>".,:;!?)\]}'])/g;

/** Web addresses become links; everything else stays plain text. */
export function withLinks(text: string): React.ReactNode {
  return text.split(LINK).map((part, i) =>
    i % 2 ? <a key={i} href={part} target="_blank" rel="noopener noreferrer nofollow ugc">{part.replace(/^https?:\/\/(www\.)?/, '')}</a> : part,
  );
}

/** The words of a post. In a list, long ones are cut off after a few lines. */
export default function PostText({ text, full }: { text: string; full?: boolean }) {
  const ref = useRef<HTMLParagraphElement>(null);
  const [open, setOpen] = useState(false);
  const [long, setLong] = useState(false);

  useLayoutEffect(() => {
    const el = ref.current;
    if (el && !full && !open) setLong(el.scrollHeight > el.clientHeight + 4);
  }, [text, full, open]);

  // A short line on its own reads better a little larger.
  const size = text.length <= 90 && !text.includes('\n') ? ' is-short' : '';
  return (
    <div className="post-text">
      <p ref={ref} className={`post-caption-text${size}${full || open ? '' : ' is-clamped'}`}>{withLinks(text)}</p>
      {!full && long && (
        <button type="button" className="post-more" onClick={() => setOpen(!open)} aria-expanded={open}>{open ? 'Show less' : 'Show more'}</button>
      )}
    </div>
  );
}
