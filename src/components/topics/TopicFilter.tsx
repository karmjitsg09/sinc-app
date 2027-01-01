'use client';

import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { FEED_CATEGORIES } from '@sinc/shared';
import DomainGlyph from '../common/DomainGlyph';

/** Shows posts of one topic or of all. One row that scrolls; "All topics" unfolds the whole list. */
export default function TopicFilter({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  const row = useRef<HTMLDivElement>(null);

  // A topic can also be chosen elsewhere, for example on a post. Keep it in sight without moving the page.
  useEffect(() => {
    const el = row.current;
    const chip = el?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (el && chip) el.scrollTo({ left: chip.offsetLeft - el.offsetLeft - (el.clientWidth - chip.clientWidth) / 2, behavior: 'smooth' });
  }, [value, open]);

  return (
    <section className={`topic-filter${open ? ' is-open' : ''}`} aria-label="Filter by topic">
      <div className="feed-category-bar" ref={row}>
        {FEED_CATEGORIES.map((c) => (
          <button
            key={c.id}
            type="button"
            className={`feed-category-chip ${value === c.id ? 'active' : ''}`}
            aria-pressed={value === c.id}
            onClick={() => {
              onChange(c.id);
              setOpen(false);
            }}
          >
            <DomainGlyph iconType={c.iconType} size={15} />
            <span>{c.name}</span>
          </button>
        ))}
      </div>
      <button type="button" className="topic-filter-more" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? 'Show less' : 'All topics'}
        <ChevronDown size={15} aria-hidden="true" className="topic-filter-chevron" />
      </button>
    </section>
  );
}
