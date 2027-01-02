'use client';

import React, { useId, useState, type RefObject } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useAuth } from '../../context/AuthContext';
import { getAppProfiles } from '../../lib/postInteractionService';
import { useDebounced } from '../../messaging/hooks/useChat';
import ChatAvatar from '../../messaging/components/ChatAvatar';

const TYPED = /(?:^|[^\p{L}\p{N}_@./])@([a-z0-9_.]{1,40})$/iu;

/**
 * Suggests members while an @name is being typed. Spread `field` on the textarea, call `keyDown` first in its own key
 * handler (true: the key was used), and place `list` in the same positioned box.
 */
export function useMentions(input: RefObject<HTMLTextAreaElement | null>, setText: (text: string) => void) {
  const { user } = useAuth();
  const me = user?.id ?? '';
  const listId = useId();
  const [typed, setTyped] = useState('');
  const [at, setAt] = useState(0);
  const wanted = useDebounced(typed, 180);
  const people = useQuery({
    queryKey: ['mention-people', me, wanted],
    queryFn: () => getAppProfiles(me, wanted),
    enabled: !!me && !!wanted && !!typed,
    placeholderData: keepPreviousData,
    staleTime: 60_000,
  });
  // Names that start with what was typed come first.
  const starts = (p: { username: string }) => p.username.toLowerCase().startsWith(typed.toLowerCase());
  const found = typed ? [...(people.data ?? [])].filter((p) => `${p.name} ${p.username}`.toLowerCase().includes(typed.toLowerCase())).sort((a, b) => Number(starts(b)) - Number(starts(a))).slice(0, 6) : [];
  const shown = found.length > 0;
  const chosen = Math.min(at, found.length - 1);

  const look = () => {
    const el = input.current;
    const next = el && el.selectionStart === el.selectionEnd ? el.value.slice(0, el.selectionStart).match(TYPED)?.[1] ?? '' : '';
    if (next !== typed) setAt(0);
    setTyped(next);
  };

  const pick = (username: string) => {
    const el = input.current;
    if (!el) return;
    const end = el.selectionStart;
    const from = end - typed.length;
    setText(`${el.value.slice(0, from)}${username} ${el.value.slice(end).replace(/^ /, '')}`);
    setTyped('');
    const caret = from + username.length + 1;
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(caret, caret);
    });
  };

  const keyDown = (e: React.KeyboardEvent): boolean => {
    if (!shown) return false;
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (step) setAt((chosen + step + found.length) % found.length);
    else if (e.key === 'Enter' || e.key === 'Tab') pick(found[chosen].username);
    else if (e.key === 'Escape') setTyped('');
    else return false;
    e.preventDefault();
    e.stopPropagation();
    return true;
  };

  return {
    keyDown,
    field: {
      onSelect: look,
      onBlur: () => setTyped(''),
      'aria-autocomplete': 'list' as const,
      'aria-controls': shown ? listId : undefined,
      'aria-activedescendant': shown ? `${listId}-${chosen}` : undefined,
      // Escape closes the list first, not the window around it.
      ...(shown && { 'data-own-escape': '' }),
    },
    list: shown && (
      <ul id={listId} className="mention-list" role="listbox" aria-label="Members">
        {found.map((p, i) => (
          <li
            key={p.id}
            id={`${listId}-${i}`}
            role="option"
            aria-selected={i === chosen}
            // Before the field loses the focus, which closes the list.
            onPointerDown={(e) => e.preventDefault()}
            onClick={() => pick(p.username)}
          >
            <ChatAvatar name={p.name} url={p.avatar_url} size={32} />
            <span><strong>{p.name}</strong><small>@{p.username}</small></span>
          </li>
        ))}
      </ul>
    ),
  };
}
