'use client';

import React, { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import type { LinkPreviewData } from '@/lib/linkPreviewServer';

async function load(url: string): Promise<LinkPreviewData | null> {
  const { data } = await supabase.auth.getSession();
  const res = await fetch('/api/link-preview', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${data.session?.access_token}` },
    body: JSON.stringify({ url }),
  });
  if (!res.ok) throw new Error(`Link preview failed with ${res.status}`);
  return (await res.json()).preview;
}

/** What a website says about itself. Our server reads it, so the website never learns who is in the chat. */
export default function LinkPreview({ url }: { url: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [near, setNear] = useState(false);
  // No preview is not worth an error message: the link itself is in the message.
  const { data } = useQuery({ queryKey: ['link-preview', url], queryFn: () => load(url), enabled: near, staleTime: Infinity, gcTime: 60 * 60_000, retry: false });
  useEffect(() => {
    if (!ref.current) return;
    const seen = new IntersectionObserver(([entry]) => entry.isIntersecting && setNear(true), { rootMargin: '200px' });
    seen.observe(ref.current);
    return () => seen.disconnect();
  }, []);
  if (!data) return <span ref={ref} className="share-card-wait" />;
  return (
    <a className="share-card is-link" href={url} target="_blank" rel="noopener noreferrer nofollow">
      {data.image && <img src={data.image} alt="" draggable={false} />}
      <span>
        <small>{data.site}</small>
        <strong>{data.title}</strong>
        {data.description && <span>{data.description}</span>}
      </span>
    </a>
  );
}
