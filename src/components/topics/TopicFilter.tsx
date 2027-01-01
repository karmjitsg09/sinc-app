'use client';

import React, { useEffect, useId, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { FEED_CATEGORIES } from '@sinc/shared';
import DomainGlyph from '../common/DomainGlyph';

/** Shows posts of one topic or of all. A row of them, and "All topics" opens the whole list, which scrolls up and down. */
export default function TopicFilter({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  const row = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const more = useRef<HTMLButtonElement>(null);
  const listId = useId();

  // A topic can also be chosen elsewhere, for example on a post. Keep it in sight without moving the page.
  useEffect(() => {
    const el = row.current;
    const chip = el?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (el && chip) el.scrollTo({ left: chip.offsetLeft - el.offsetLeft - (el.clientWidth - chip.clientWidth) / 2, behavior: 'smooth' });
  }, [value]);

  // The list opens at the chosen topic.
  useEffect(() => {
    const el = list.current;
    const chosen = el?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (el && chosen) el.scrollTop = chosen.offsetTop - el.offsetTop - (el.clientHeight - chosen.clientHeight) / 2;
  }, [open]);

  const choose = (id: string) => {
    onChange(id);
    setOpen(false);
    more.current?.focus();
  };

  return (
    <section className="topic-filter" aria-label="Filter by topic" onKeyDown={(e) => e.key === 'Escape' && open && choose(value)}>
      <div className="feed-category-bar" ref={row}>
        {FEED_CATEGORIES.map((c) => (
          <button
            key={c.id}
            type="button"
            className={`feed-category-chip ${value === c.id ? 'active' : ''}`}
            aria-pressed={value === c.id}
            onClick={() => onChange(c.id)}
          >
            <DomainGlyph iconType={c.iconType} size={15} />
            <span>{c.name}</span>
          </button>
        ))}
      </div>
      <button ref={more} type="button" className="topic-filter-more" aria-expanded={open} aria-controls={listId} onClick={() => setOpen(!open)}>
        {open ? 'Show less' : 'All topics'}
        <ChevronDown size={15} aria-hidden="true" className="topic-filter-chevron" />
      </button>
      {open && (
        <div ref={list} id={listId} className="topic-options is-column" role="group" aria-label="All topics" tabIndex={-1}>
          {FEED_CATEGORIES.map((c) => (
            <button key={c.id} type="button" className="topic-option" aria-pressed={value === c.id} onClick={() => choose(c.id)}>
              <DomainGlyph iconType={c.iconType} size={18} />
              <span>{c.name}</span>
              {value === c.id && <Check size={16} aria-hidden="true" />}
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
