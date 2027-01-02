'use client';

import React, { useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { Carousel } from '../PostMedia';
import ReelVideo from './ReelVideo';

interface Props {
  items: { url?: string; video: boolean; alt: string }[];
  index: number;
  /** It appears by growing out of a picture on the page (lib/morph), not by fading in. */
  morphs?: boolean;
  /** Called with the picture that was on screen. */
  onClose: (at: number, img: HTMLImageElement | null) => void;
}

/** The pictures of a post on the whole screen. The browser's own dialog keeps focus inside and closes it with Escape. */
export default function MediaViewer({ items, index, morphs, onClose }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);

  const close = () => {
    const track = ref.current?.querySelector('.post-carousel-track');
    const img = ref.current?.querySelector<HTMLImageElement>('.post-carousel-slide:not([inert]) img') ?? null;
    onClose(track ? Math.round(track.scrollLeft / track.clientWidth) : index, img);
  };

  const slides = items.map((item, i) =>
    item.video ? <ReelVideo key={item.alt} source={item.url ?? ''} url={item.url} label={item.alt.charAt(0).toLowerCase() + item.alt.slice(1)} layer={2} onExpired={() => false} /> : <img key={item.alt} src={item.url} alt={item.alt} decoding="async" />,
  );
  return createPortal(
    <dialog
      ref={ref}
      className={`media-viewer${morphs ? ' is-morphing' : ''}`}
      aria-label={items.length > 1 ? 'Photos' : items[index].alt}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      // React passes events on to the card this was opened from, which would then open the post.
      onClick={(e) => {
        e.stopPropagation();
        if (!(e.target as HTMLElement).closest('img, .reel, button')) close();
      }}
      onKeyDown={(e) => e.stopPropagation()}
    >
      {items.length > 1 ? <Carousel slides={slides} start={index} /> : <div className="post-carousel-slide">{slides[0]}</div>}
      <button type="button" className="media-viewer-close" onClick={close} aria-label="Close"><X size={22} /></button>
    </dialog>,
    document.body,
  );
}
