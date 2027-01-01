import { useEffect, useMemo, useState } from 'react';
import { keepPreviousData, useInfiniteQuery } from '@tanstack/react-query';
import { supabase } from './supabase';
import { formatPostRow, type FormattedPost } from './postService';
import type { UpdateRecord } from './updatesService';

export interface FoundPerson {
  id: string;
  name: string;
  username: string;
  role: string;
  avatarUrl: string | null;
  avatar_url: string | null;
  skills: string[];
}
interface Found {
  profile: FoundPerson;
  post: FormattedPost;
  update: UpdateRecord;
}
export type FoundType = keyof Found;
export interface FoundPage<T extends FoundType> {
  items: Found[T][];
  next: string | null;
}

const READ: { [T in FoundType]: (row: any) => Found[T] } = {
  profile: (p) => ({ id: p.id, name: p.name || 'User', username: p.username || 'user', role: p.role || 'Member', avatarUrl: p.avatar_url, avatar_url: p.avatar_url, skills: p.skills ?? [] }),
  post: formatPostRow,
  update: (u) => u,
};

/** One page of results. The server decides who sees what. */
export async function search<T extends FoundType>(type: T, q: string, options: { topic?: string; limit?: number; cursor?: string; signal?: AbortSignal } = {}): Promise<FoundPage<T>> {
  const { signal, ...rest } = options;
  const { data } = await supabase.auth.getSession();
  const res = await fetch('/api/search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${data.session?.access_token}` },
    body: JSON.stringify({ type, q, ...rest }),
    signal,
  });
  if (!res.ok) throw new Error(`Search failed with ${res.status}`);
  const page = await res.json();
  return { items: page.items.map(READ[type]), next: page.next };
}

/** Results that grow page by page. While the next words are looked up, the last results stay. */
export function useSearch<T extends FoundType>(type: T, q: string, { enabled, limit, topic = 'all', userId }: { enabled: boolean; limit?: number; topic?: string; userId?: string }) {
  const { data, ...query } = useInfiniteQuery({
    queryKey: ['search', userId, type, limit, topic, q],
    queryFn: ({ pageParam, signal }) => search(type, q, { topic: topic === 'all' ? undefined : topic, limit, cursor: pageParam, signal }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.next ?? undefined,
    placeholderData: (previous, before) => (before?.queryKey[4] === topic ? keepPreviousData(previous) : undefined),
    enabled: enabled && !!userId,
    staleTime: 15_000,
    retry: 1,
  });
  // A page can repeat something that moved down in the meantime.
  const items = useMemo(() => [...new Map(data?.pages.flatMap((p) => p.items).map((item) => [item.id, item])).values()], [data]);
  return { ...query, items };
}

/** The value, once it has not changed for a moment. */
export function useSettled<T>(value: T, ms = 250): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return settled;
}
