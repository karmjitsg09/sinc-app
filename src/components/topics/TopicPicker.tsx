'use client';

import React, { useEffect, useId, useRef, useState } from 'react';
import { Check, ChevronDown, Hash, Search } from 'lucide-react';
import { categoryForDomainValue, searchTopics } from '@sinc/shared';
import DomainGlyph from '../common/DomainGlyph';

export const TOPIC_NEEDED = 'Choose a topic, so the right people find this.';

interface Props {
  /** The id of the chosen topic, or '' while nothing is chosen. */
  value: string;
  onChange: (id: string) => void;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  disabled?: boolean;
  error?: string;
}

/** The one way to choose a topic: for posts, stories, edits and shared profile items. Opens in place, so it also works inside a dialog. */
export default function TopicPicker({ value, onChange, open, onOpenChange, disabled, error }: Props) {
  const [query, setQuery] = useState('');
  const ids = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const topic = categoryForDomainValue(value);
  const found = searchTopics(query);

  // A missing topic is the one thing left to do, so bring it into view.
  useEffect(() => {
    if (error) root.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [error]);

  const close = () => {
    onOpenChange(false);
    setQuery('');
    trigger.current?.focus();
  };
  const choose = (id: string) => {
    onChange(id);
    close();
  };

  return (
    <div
      ref={root}
      className={`topic-picker${error ? ' has-error' : ''}`}
      role="group"
      aria-label="Topic"
      data-own-escape={open || undefined}
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || !open) return;
        e.stopPropagation();
        close();
      }}
    >
      <button
        ref={trigger}
        type="button"
        className="topic-picker-button"
        aria-expanded={open}
        aria-controls={`${ids}-list`}
        aria-describedby={error ? `${ids}-error` : undefined}
        disabled={disabled}
        onClick={() => (open ? close() : onOpenChange(true))}
      >
        <span className="topic-picker-icon">{topic ? <DomainGlyph iconType={topic.iconType} size={18} /> : <Hash size={18} aria-hidden="true" />}</span>
        <span className="topic-picker-value">
          <small>Topic</small>
          <strong>{topic?.name ?? 'Choose a topic'}</strong>
        </span>
        <ChevronDown size={18} aria-hidden="true" className="topic-picker-chevron" />
      </button>

      {error && <p id={`${ids}-error`} className="topic-picker-error" role="alert">{error}</p>}

      {open && (
        <div id={`${ids}-list`} className="topic-picker-panel">
          <label className="topic-picker-search">
            <Search size={16} aria-hidden="true" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== 'Enter' || e.nativeEvent.isComposing) return; // Enter can also finish a word in Japanese or Chinese
                e.preventDefault(); // it would send the form around it
                if (query.trim() && found.length) choose(found[0].id);
              }}
              placeholder="Search topics"
              aria-label="Search topics"
              autoComplete="off"
              disabled={disabled}
            />
          </label>
          {found.length ? (
            <div className="topic-options">
              {found.map((t) => (
                <button key={t.id} type="button" className="topic-option" aria-pressed={t.id === topic?.id} onClick={() => choose(t.id)} disabled={disabled}>
                  <DomainGlyph iconType={t.iconType} size={18} />
                  <span>{t.name}</span>
                  {t.id === topic?.id && <Check size={16} aria-hidden="true" />}
                </button>
              ))}
            </div>
          ) : (
            <p className="topic-picker-none" role="status">No topic matches “{query.trim()}”. General Discussion fits anything.</p>
          )}
        </div>
      )}
    </div>
  );
}
