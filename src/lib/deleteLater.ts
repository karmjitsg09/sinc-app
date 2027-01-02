import { useSyncExternalStore } from 'react';
import { dismissToast, showToast, showToastError } from '../context/ToastContext';
import { supabase, supabaseProjectUrl, supabasePublishableKey } from './supabase';

const UNDO_MS = 7000;

interface Deletion {
  /** The id of what goes away. Lists leave it out (useDeleted) from now on. */
  id: string;
  /** "Post deleted" */
  message: string;
  /** Really deletes it, once it can no longer be undone. */
  run: () => Promise<unknown>;
  /** The same as plain requests, for when the page is left before that: [path, body]. The others, for what belongs to it, are only sent once the first one worked. */
  requests: [path: string, body?: unknown][];
  onUndo?: () => void;
  onDone?: () => void;
  /** Said when it could not be deleted and is back. */
  failed: string;
}

const waiting = new Map<string, Deletion>();
let deleted: ReadonlySet<string> = new Set();
const listeners = new Set<() => void>();

const show = (id: string, gone: boolean) => {
  const next = new Set(deleted);
  if (gone) next.add(id);
  else next.delete(id);
  deleted = next;
  listeners.forEach((fn) => fn());
};

/** Everything deleted here, also what can still be undone. */
export const useDeleted = (): ReadonlySet<string> =>
  useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => deleted,
    () => deleted,
  );

const finish = async (item: Deletion, run: () => Promise<unknown>) => {
  if (!waiting.delete(item.id)) return;
  dismissToast(item.id);
  try {
    await run();
    item.onDone?.();
  } catch (err) {
    console.error(`[deleteLater] ${item.message} failed:`, err);
    show(item.id, false);
    item.onUndo?.();
    showToastError(item.failed);
  }
};

/** Takes something off the screen at once and deletes it a few seconds later, so that Undo only has to show it again. */
export function deleteLater(item: Deletion): void {
  if (waiting.has(item.id)) return;
  listenForLeaving();
  waiting.set(item.id, item);
  show(item.id, true);
  showToast(item.message, 'info', UNDO_MS, {
    id: item.id,
    action: {
      label: 'Undo',
      onSelect: () => {
        if (!waiting.delete(item.id)) return;
        show(item.id, false);
        item.onUndo?.();
      },
    },
    onGone: () => void finish(item, item.run),
  });
}

/** Deletes what is still waiting now, for example before signing out. */
export const deleteWaiting = () => Promise.all([...waiting.values()].map((item) => finish(item, item.run)));

let token: string | undefined;
let listening = false;
/** A tab that is hidden may never run again, and then the post would be back. Requests sent like this outlive the page. */
function listenForLeaving() {
  if (listening) return;
  listening = true;
  supabase.auth.onAuthStateChange((_event, session) => (token = session?.access_token));
  const leaving = () => {
    if (document.visibilityState !== 'hidden' || !token) return;
    for (const item of [...waiting.values()]) {
      const send = ([path, body]: [path: string, body?: unknown]) =>
        fetch(supabaseProjectUrl + path, {
          method: 'DELETE',
          keepalive: true,
          headers: { apikey: supabasePublishableKey, authorization: `Bearer ${token}`, 'content-type': 'application/json', prefer: 'return=representation' },
          body: body ? JSON.stringify(body) : undefined,
        });
      const [first, ...rest] = item.requests;
      const sent = send(first);
      void finish(item, async () => {
        const answer = await sent;
        if (!answer.ok || !(await answer.json()).length) throw new Error(`The server answered ${answer.status}.`);
        // Should the page end before this, files nobody can open stay behind. A post without its photos would be worse.
        await Promise.allSettled(rest.map(send));
      });
    }
  };
  document.addEventListener('visibilitychange', leaving);
}
