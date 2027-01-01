'use client';

import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Search, X } from 'lucide-react';
import { CODE_GROUPS, codeLanguage, searchCodeLanguages } from '@sinc/shared';

interface Props {
  value: string;
  onChange: (id: string) => void;
  disabled?: boolean;
}

/** Chooses the language of the code: a button that opens a list with a search field. */
export default function LanguagePicker({ value, onChange, disabled }: Props) {
  const ids = useId();
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);

  // While searching, the best match comes first; otherwise the groups.
  const found = searchCodeLanguages(query);
  const groups = query.trim() ? [{ id: 'found', name: '', items: found }] : CODE_GROUPS.map((g) => ({ ...g, items: found.filter((l) => l.group === g.id) }));
  const items = groups.flatMap((g) => g.items);

  const show = () => {
    setQuery('');
    setActive(Math.max(0, searchCodeLanguages('').findIndex((l) => l.id === value)));
    setOpen(true);
  };
  const close = (refocus = true) => {
    setOpen(false);
    if (refocus) trigger.current?.focus();
  };
  const choose = (id: string) => {
    onChange(id);
    close();
  };

  useEffect(() => {
    if (!open) return;
    root.current?.querySelector('.language-panel')?.scrollIntoView({ block: 'nearest' });
    const outside = (e: PointerEvent) => !root.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);

  // Keeps the marked language in sight. Only the list scrolls, never the page.
  useLayoutEffect(() => {
    const box = list.current;
    const option = box?.querySelector<HTMLElement>('[data-active]');
    if (!box || !option) return;
    const above = option.offsetTop - box.offsetTop - 34; // room for the name of the group
    if (above < box.scrollTop) box.scrollTop = above;
    else if (option.offsetTop - box.offsetTop + option.offsetHeight > box.scrollTop + box.clientHeight) box.scrollTop = option.offsetTop - box.offsetTop + option.offsetHeight - box.clientHeight;
  }, [open, active, query]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    const last = items.length - 1;
    const to = { ArrowDown: active < last ? active + 1 : 0, ArrowUp: active > 0 ? active - 1 : last, PageDown: Math.min(last, active + 8), PageUp: Math.max(0, active - 8) }[e.key];
    if (to !== undefined) setActive(to);
    else if (e.key === 'Enter') {
      if (e.nativeEvent.isComposing) return;
      if (items[active]) choose(items[active].id);
    } else if (e.key === 'Escape') {
      e.stopPropagation();
      close();
    } else return;
    e.preventDefault();
  };

  let index = -1;
  return (
    <div ref={root} className="language-picker" data-own-escape={open || undefined} onBlur={(e) => e.relatedTarget && !e.currentTarget.contains(e.relatedTarget) && setOpen(false)}>
      <button
        ref={trigger}
        type="button"
        className="language-button"
        aria-label={`Code language: ${codeLanguage(value)?.name ?? value}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => (open ? close() : show())}
        onKeyDown={(e) => {
          if (open || (e.key !== 'ArrowDown' && e.key !== 'ArrowUp')) return;
          e.preventDefault();
          show();
        }}
      >
        {codeLanguage(value)?.name ?? value}
        <ChevronDown size={15} aria-hidden="true" />
      </button>

      {open && (
        <div className="language-panel" onKeyDown={onKeyDown}>
          <label className="language-search">
            <Search size={16} aria-hidden="true" />
            <input
              ref={field}
              type="text"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setActive(0);
              }}
              placeholder="Search languages..."
              aria-label="Search languages"
              role="combobox"
              aria-expanded="true"
              aria-controls={`${ids}-list`}
              aria-activedescendant={items[active] && `${ids}-${items[active].id}`}
              aria-autocomplete="list"
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              autoFocus
            />
            {query && (
              <button
                type="button"
                aria-label="Clear the search"
                onClick={() => {
                  setQuery('');
                  setActive(0);
                  field.current?.focus();
                }}
              >
                <X size={15} aria-hidden="true" />
              </button>
            )}
          </label>
          <div ref={list} id={`${ids}-list`} className="language-list" role="listbox" aria-label="Languages">
            {groups.map((g) => (
              <div key={g.id} role="group" aria-label={g.name || undefined}>
                {g.name && <p aria-hidden="true">{g.name}</p>}
                {g.items.map((l) => {
                  const i = ++index;
                  return (
                    <div
                      key={l.id}
                      id={`${ids}-${l.id}`}
                      role="option"
                      aria-selected={l.id === value}
                      data-active={i === active || undefined}
                      className="language-option"
                      onPointerMove={() => i !== active && setActive(i)}
                      onPointerDown={(e) => e.preventDefault()} // the keyboard stays in the search field
                      onClick={() => choose(l.id)}
                    >
                      <span>{l.name}</span>
                      {l.id === value && <Check size={15} aria-hidden="true" />}
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
          <p className="language-none" role="status">{items.length ? '' : `No language matches “${query.trim()}”. Choose Plain text if yours is missing.`}</p>
        </div>
      )}
    </div>
  );
}
