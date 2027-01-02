import { useRef } from 'react';

interface Reply<T> { data: T | null; error: any }

/** Rows that may have arrived although their answer was lost. */
const unsure = new Set<string>();
/** True when a try to save this row was never answered: the files that belong to it must stay. */
export const mayBeStored = (id: string) => unsure.has(id);

/**
 * Writes a new row whose id was made before the first try. However often that try is repeated, the row is
 * stored once: the primary key refuses it the second time (23505), and the stored row is read instead.
 */
export async function saveOnce<T>(id: string, write: () => PromiseLike<Reply<T>>, read: () => PromiseLike<Reply<T>>): Promise<Reply<T>> {
  const { data, error } = await write();
  // An error without a code is not from the database: the connection failed, or something on the way did.
  if (!error || (error.code && error.code !== '23505')) return { data, error };
  const stored = await read();
  if (stored.data) return { data: stored.data, error: null };
  unsure.add(id);
  return { data: null, error };
}

/** The id for what a form is about to save: the same while nothing in the draft has changed, a new one for another draft and after `done`. */
export function useSaveId() {
  const last = useRef<{ id: string; draft: unknown[] } | null>(null);
  return {
    for: (draft: unknown[]): string => {
      if (!last.current || draft.some((part, i) => !Object.is(part, last.current!.draft[i]))) last.current = { id: crypto.randomUUID(), draft };
      return last.current.id;
    },
    done: () => {
      last.current = null;
    }
  };
}
