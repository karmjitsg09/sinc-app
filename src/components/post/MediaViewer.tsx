'use client';

import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { Carousel } from '../PostMedia';

interface Props {
  items: { url?: string; video: boolean; alt: string }[];
  index: number;
  /** Start the first video at once, because its play button was pressed. */
  play?: boolean;
  onClose: () => void;
}

/** The pictures of a post on the whole screen. The browser's own dialog keeps focus inside and closes it with Escape. */
export default function MediaViewer({ items, index, play, onClose }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);

  const slides = items.map((item, i) =>
    item.video ? <video key={item.alt} src={item.url} controls autoPlay={play && i === index} playsInline preload="metadata" /> : <img key={item.alt} src={item.url} alt={item.alt} decoding="async" />,
  );
  return createPortal(
    <dialog
      ref={ref}
      className="media-viewer"
      aria-label={items.length > 1 ? 'Photos' : items[index].alt}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      // React passes events on to the card this was opened from, which would then open the post.
      onClick={(e) => {
        e.stopPropagation();
        if (!(e.target as HTMLElement).closest('img, video, button')) onClose();
      }}
      onKeyDown={(e) => e.stopPropagation()}
    >
      {items.length > 1 ? <Carousel slides={slides} start={index} /> : <div className="post-carousel-slide">{slides[0]}</div>}
      <button type="button" className="media-viewer-close" onClick={onClose} aria-label="Close"><X size={22} /></button>
    </dialog>,
    document.body,
  );
}
