import { useCallback, useEffect, useRef, useState } from 'react';
import { useToast } from '../context/ToastContext';
import { deleteUpdatesByItem } from './profileItemUpdateService';
import { deleteLater, useDeleted } from './deleteLater';

export interface ProfileSection<T> {
  /** Used in messages, such as "Project updated successfully." */
  name: string;
  itemType: string;
  table: string;
  loadFailed: string;
  load: (userId: string) => Promise<T[]>;
  subscribe: (onChange: () => void) => () => unknown;
  create: (userId: string, data: any) => Promise<T>;
  update: (userId: string, id: string, data: any) => Promise<T>;
  remove: (userId: string, id: string) => Promise<unknown>;
}

/**
 * The member's own projects, jobs, education, certificates or achievements.
 * Adding, editing and deleting show at once and are saved in the background. If that fails, the list goes
 * back with a message, and the form opens again with everything that was typed.
 */
export function useProfileSection<T extends { id: string }>(section: ProfileSection<T>, userId?: string) {
  const toast = useToast();
  const [items, setItems] = useState<T[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  /** The open form: an item to edit, or a new one without an id. `newId` is that of a new one which could not be saved before. */
  const [form, setForm] = useState<{ item: any | null; newId?: string } | null>(null);
  const saving = useRef(new Set<string>());
  const deleted = useDeleted();

  const reload = useCallback(async () => {
    if (!userId) return setLoading(false);
    try {
      setItems(await section.load(userId));
      setError(null);
    } catch (err) {
      console.error(`[${section.name}] Failed to load:`, err);
      setError(section.loadFailed);
    } finally {
      setLoading(false);
    }
  }, [section, userId]);

  useEffect(() => {
    setLoading(true);
    void reload();
    const unsubscribe = section.subscribe(() => void reload());
    return () => {
      unsubscribe();
    };
  }, [section, reload]);

  const failed = (action: string, err: any) => {
    console.error(`[${section.name}] ${action} failed:`, err);
    toast.error(err?.message || `Failed to ${action} ${section.name.toLowerCase()}.`);
  };

  /** 23505: an earlier try did arrive, only its answer was lost. What the form says now goes into that entry. */
  const add = (id: string, data: any) =>
    section.create(userId!, { ...data, id }).catch((err) => {
      if (err?.code !== '23505') throw err;
      return section.update(userId!, id, data);
    });

  const save = async (data: any) => {
    if (!userId) return;
    const editing = form?.item;
    const id: string = editing?.id || form?.newId || crypto.randomUUID();
    const previous = items.find((i) => i.id === id);
    const draft = { ...editing, ...data, id };
    setForm(null);
    setItems((prev) => (previous ? prev.map((i) => (i.id === id ? draft : i)) : [draft, ...prev]));
    saving.current.add(id);
    try {
      const saved = previous ? await section.update(userId, id, data) : await add(id, data);
      setItems((prev) =>
        previous
          ? prev.map((i) => (i.id === id ? { ...i, ...saved } : i))
          : [saved, ...prev.filter((i) => i.id !== id && i.id !== saved.id)]
      );
      toast.success(`${section.name} ${previous ? 'updated' : 'added'} successfully.`);
    } catch (err) {
      setItems((prev) => (previous ? prev.map((i) => (i.id === id ? previous : i)) : prev.filter((i) => i.id !== id)));
      setForm((open) => open || (previous ? { item: draft } : { item: { ...draft, id: undefined }, newId: id }));
      failed('save', err);
    } finally {
      saving.current.delete(id);
    }
  };

  const remove = (id: string) => {
    if (!userId || !id || stillSaving(id)) return;
    deleteLater({
      id,
      message: `${section.name} deleted`,
      run: async () => {
        await section.remove(userId, id);
        await deleteUpdatesByItem(section.itemType, id);
      },
      requests: [[`/rest/v1/${section.table}?id=eq.${id}`], [`/rest/v1/profile_item_updates?item_type=eq.${section.itemType}&item_id=eq.${id}`]],
      onDone: () => setItems((prev) => prev.filter((i) => i.id !== id)),
      failed: `The ${section.name.toLowerCase()} could not be deleted, so it is back. Please try again.`
    });
  };

  const stillSaving = (id: string) => {
    if (!saving.current.has(id)) return false;
    toast.info('Still saving this item. Try again in a moment.');
    return true;
  };

  return {
    items: items.filter((i) => !deleted.has(i.id)),
    loading,
    error,
    reload,
    form,
    openForm: (item: any | null = null) => {
      if (!item?.id || !stillSaving(item.id)) setForm({ item });
    },
    closeForm: () => setForm(null),
    save,
    remove
  };
}
