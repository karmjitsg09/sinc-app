import { batchLoader } from '@sinc/shared';
import { supabase, isSupabaseConfigured } from './supabase';

export type ProfileItemType = 'project' | 'experience' | 'education' | 'certification' | 'achievement' | string;

export interface ProfileItemUpdate {
  id: string;
  user_id: string;
  item_type: string;
  item_id: string;
  title: string;
  content: string;
  image_url: string | null;
  status: string;
  created_at: string;
  updated_at: string;
}

export interface CreateUpdateParams {
  /** Kept when the same form is sent again, so the update is never stored twice. */
  id: string;
  userId: string;
  itemType: string;
  itemId: string;
  title?: string;
  content: string;
  imageUrl?: string | null;
  status?: string;
}

export interface UpdateUpdateData {
  itemType?: string;
  itemId?: string;
  title?: string;
  content?: string;
  imageUrl?: string | null;
  status?: string;
}

const listeners = new Set<(event: any) => void>();
const notifyListeners = (event: any) => {
  listeners.forEach((fn) => {
    try {
      fn(event);
    } catch (e) {
      console.warn('[ProfileItemUpdateService] Listener error:', e);
    }
  });
};

export const subscribeToUpdates = (fn: (event: any) => void): (() => boolean) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

/** Every item on a profile shows its latest update, so those on screen are read together. */
const loadItemUpdates = batchLoader<ProfileItemUpdate[]>(async (itemIds) => {
  const { data, error } = await supabase
    .from('profile_item_updates')
    .select('*')
    .in('item_id', itemIds)
    .order('created_at', { ascending: false });
  if (error) throw error;
  const byItem = new Map<string, ProfileItemUpdate[]>();
  (data || []).forEach((u: ProfileItemUpdate) => byItem.set(u.item_id, [...(byItem.get(u.item_id) || []), u]));
  return byItem;
});

/** All updates of one profile item, newest first. */
export async function getUpdates(itemType: string, itemId: string): Promise<ProfileItemUpdate[]> {
  if (!itemType || !itemId || !isSupabaseConfigured) return [];
  return ((await loadItemUpdates(itemId)) || []).filter((u) => u.item_type === itemType);
}

/**
 * Create a new update for an item
 */
export async function createUpdate({
  id,
  userId,
  itemType,
  itemId,
  title,
  content,
  imageUrl = null,
  status = 'In Progress'
}: CreateUpdateParams): Promise<ProfileItemUpdate> {
  if (!userId || !itemType || !itemId || !content?.trim()) {
    throw new Error('User ID, item type, item ID, and content are required to add an update.');
  }

  const validStatuses = ['Planned', 'In Progress', 'Completed', 'Updated'];
  const cleanStatus = validStatuses.includes(status) ? status : 'In Progress';

  const now = new Date().toISOString();

  const newRecord: ProfileItemUpdate = {
    id,
    user_id: userId,
    item_type: itemType,
    item_id: itemId,
    title: title?.trim() || '',
    content: content.trim(),
    image_url: imageUrl || null,
    status: cleanStatus,
    created_at: now,
    updated_at: now
  };

  if (!isSupabaseConfigured) {
    throw new Error('Database service is not configured.');
  }

  const { data, error } = await supabase
    .from('profile_item_updates')
    .insert([newRecord])
    .select('*')
    .single();

  if (error || !data) {
    console.error('[ProfileItemUpdateService] Supabase createUpdate error:', error?.message);
    throw Object.assign(new Error(error?.message || 'Failed to create item update in database.'), { code: error?.code });
  }

  notifyListeners({ type: 'create', update: data });
  return data;
}

/**
 * Update an existing update
 */
export async function updateUpdate(
  updateId: string,
  updateData: UpdateUpdateData,
  userId: string
): Promise<ProfileItemUpdate> {
  if (!updateId || !userId) {
    throw new Error('Update ID and User ID are required.');
  }

  const now = new Date().toISOString();
  const validStatuses = ['Planned', 'In Progress', 'Completed', 'Updated'];

  if (!isSupabaseConfigured) {
    throw new Error('Database service is not configured.');
  }

  const payload: Record<string, any> = {
    updated_at: now
  };
  if (updateData.title !== undefined) payload.title = updateData.title.trim();
  if (updateData.content !== undefined) payload.content = updateData.content.trim();
  if (updateData.imageUrl !== undefined) payload.image_url = updateData.imageUrl;
  if (updateData.status && validStatuses.includes(updateData.status)) payload.status = updateData.status;

  const { data, error } = await supabase
    .from('profile_item_updates')
    .update(payload)
    .eq('id', updateId)
    .eq('user_id', userId)
    .select('*')
    .single();

  if (error || !data) {
    console.error('[ProfileItemUpdateService] Supabase updateUpdate error:', error?.message);
    throw new Error(error?.message || 'Failed to update item update in database.');
  }

  notifyListeners({ type: 'update', update: data });
  return data;
}

/**
 * Delete an update
 */
export async function deleteUpdate(
  updateId: string,
  userId: string,
  itemType: string,
  itemId: string
): Promise<boolean> {
  if (!updateId || !userId) {
    throw new Error('Update ID and User ID are required.');
  }

  if (!isSupabaseConfigured) {
    throw new Error('Database service is not configured.');
  }

  const { error } = await supabase
    .from('profile_item_updates')
    .delete()
    .eq('id', updateId)
    .eq('user_id', userId);

  if (error) {
    console.error('[ProfileItemUpdateService] Supabase deleteUpdate error:', error.message);
    throw new Error(error.message || 'Failed to delete item update from database.');
  }

  notifyListeners({ type: 'delete', updateId });
  return true;
}

/**
 * Delete all updates for a deleted profile item
 */
export async function deleteUpdatesByItem(itemType: string, itemId: string): Promise<void> {
  if (!itemType || !itemId) return;

  if (isSupabaseConfigured) {
    try {
      await supabase
        .from('profile_item_updates')
        .delete()
        .eq('item_type', itemType)
        .eq('item_id', itemId);
    } catch (err: any) {
      console.warn('[ProfileItemUpdateService] Supabase deleteUpdatesByItem exception:', err?.message);
    }
  }

  notifyListeners({ type: 'delete_all_for_item', itemType, itemId });
}
