import { supabase } from './supabase';

let timer: ReturnType<typeof setTimeout> | undefined;

/** Says that a post, an update or a profile changed, so search soon knows. The change itself is already in the queue, so a lost call only means later. */
export function noteSearchChange(): void {
  clearTimeout(timer);
  timer = setTimeout(async () => {
    const { data } = await supabase.auth.getSession();
    if (!data.session) return;
    await fetch('/api/search/sync', { method: 'POST', headers: { Authorization: `Bearer ${data.session.access_token}` }, keepalive: true })
      .catch((err) => console.warn('[Search] The index was not told about a change:', err));
  }, 300);
}
