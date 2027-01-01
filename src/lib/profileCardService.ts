import { batchLoader } from '@sinc/shared';
import { supabase } from './supabase';

export interface ProfileCard {
  id: string;
  name: string;
  username: string;
  role: string | null;
  avatar_url: string | null;
}

/** For profiles shared in a chat. Null when the account is gone, or one of the two has blocked the other. */
export const getSharedProfile = batchLoader<ProfileCard>(async (ids) => {
  const { data, error } = await supabase.from('profiles').select('id, name, username, role, avatar_url').in('id', ids);
  if (error) throw error;
  return new Map(data.map((p) => [p.id, p]));
});
