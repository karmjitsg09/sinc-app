'use client';

import React, { useLayoutEffect, useRef, useState } from 'react';
import { openAppLink, textParts } from '../../lib/appLinks';

/** Web addresses, @names and #tags can be pressed; everything else stays plain text. */
export function withLinks(text: string): React.ReactNode {
  return textParts(text).map((part, i) =>
    typeof part === 'string' ? (
      part
    ) : 'url' in part ? (
      <a key={i} href={part.url} target="_blank" rel="noopener noreferrer nofollow ugc">{part.url.replace(/^https?:\/\/(www\.)?/, '')}</a>
    ) : (
      <button key={i} type="button" className="text-link" onClick={() => openAppLink(part)}>{'member' in part ? `@${part.member}` : `#${part.tag}`}</button>
    ),
  );
}

interface Props {
  text: string;
  full?: boolean;
  /** Set before the words, as in a caption. */
  lead?: React.ReactNode;
  /** How many lines a long text is cut to. */
  lines?: number;
}

/** The words of a post. In a list, long ones are cut off after a few lines. */
export default function PostText({ text, full, lead, lines }: Props) {
  const ref = useRef<HTMLParagraphElement>(null);
  const [open, setOpen] = useState(false);
  const [long, setLong] = useState(false);

  useLayoutEffect(() => {
    const el = ref.current;
    if (el && !full && !open) setLong(el.scrollHeight > el.clientHeight + 4);
  }, [text, full, open]);

  // A short line on its own reads better a little larger.
  const size = !lead && text.length <= 90 && !text.includes('\n') ? ' is-short' : '';
  return (
    <div className="post-text">
      <p ref={ref} className={`post-caption-text${size}${full || open ? '' : ' is-clamped'}`} style={lines ? { WebkitLineClamp: full || open ? undefined : lines } : undefined}>{lead}{withLinks(text)}</p>
      {!full && long && (
        <button type="button" className="post-more" onClick={() => setOpen(!open)} aria-expanded={open}>{open ? 'Show less' : 'Show more'}</button>
      )}
    </div>
  );
}
