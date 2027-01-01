'use client';

import React, { useDeferredValue, useState } from 'react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { MessageSquareOff, Plus } from 'lucide-react';
import { adminCall, adminKey } from '../api';
import { useAdminTitle } from '../Authenticator';
import { useAdmin } from '../context';
import type { WordCategory, WordList } from '../types';
import { ActionDialog, Empty, LoadError, Loading, PageHead, SelectField, Tag } from '../ui';
import { CATEGORY_NAME } from '../words';
import { NoAccess } from './NoAccess';

const options = Object.entries(CATEGORY_NAME).map(([value, name]) => <option key={value} value={value}>{name}</option>);

export function WordsPage() {
  const { can } = useAdmin();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const [adding, setAdding] = useState(false);
  const [term, setTerm] = useState('');
  const [newCategory, setNewCategory] = useState<WordCategory>('spam');
  const [removing, setRemoving] = useState<string | null>(null);
  const query = useDeferredValue(search.trim());
  useAdminTitle('Blocked words');
  const list = useQuery({
    queryKey: adminKey('words', query, category),
    queryFn: () => adminCall<WordList>('words', { p_search: query, p_category: (category || null) as WordCategory | null }),
    placeholderData: keepPreviousData,
    enabled: can('manage_words'),
  });
  if (!can('manage_words')) return <NoAccess />;
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: adminKey('words') });
    void queryClient.invalidateQueries({ queryKey: adminKey('activity') });
  };

  return (
    <>
      <PageHead title="Blocked words" intro="Posts, comments, updates and channel messages with these words are refused. Private messages are not checked.">
        <button type="button" className="sinc-btn sinc-btn-primary" onClick={() => { setTerm(search.trim()); setAdding(true); }}><Plus size={18} aria-hidden /> Add a word</button>
      </PageHead>
      <div className="adm-filters is-open" role="search">
        <label className="sinc-field"><span className="sinc-field-label">Search</span><input className="sinc-input" type="search" maxLength={80} value={search} onChange={(e) => setSearch(e.target.value)} /></label>
        <SelectField label="Category" value={category} onChange={setCategory}><option value="">All</option>{options}</SelectField>
      </div>
      {list.isPending ? <Loading label="Loading blocked words" /> : list.isError ? <LoadError error={list.error} onRetry={() => list.refetch()} /> : list.data.items.length === 0 ? (
        <Empty icon={MessageSquareOff} title={list.data.total ? 'No word matches' : 'No words are blocked'}>
          {list.data.total ? 'Try another search or category.' : 'Add a word or phrase, and SINC refuses new posts that contain it.'}
        </Empty>
      ) : (
        <>
          <p className="adm-small adm-count-line" role="status">{list.data.items.length === list.data.total ? `${list.data.total} blocked` : `${list.data.items.length} of ${list.data.total}`}</p>
          <ul className="adm-list">
            {list.data.items.map((w) => (
              <li key={w.term} className="adm-row adm-word-row">
                <strong>{w.term}</strong>
                <Tag>{CATEGORY_NAME[w.category]}</Tag>
                <button type="button" className="sinc-btn sinc-btn-ghost" aria-label={`Remove ${w.term}`} onClick={() => setRemoving(w.term)}>Remove</button>
              </li>
            ))}
          </ul>
        </>
      )}
      <ActionDialog open={adding} onClose={() => setAdding(false)} onDone={refresh} title="Block a word" description="It takes effect at once for new posts. Whole words and phrases match, in any upper or lower case."
        confirm="Block" call="add-word" input={() => ({ p_term: term, p_category: newCategory })} ready={term.trim().length > 1} success="Word blocked">
        <label className="sinc-field"><span className="sinc-field-label">Word or phrase</span><input data-autofocus className="sinc-input" maxLength={80} autoComplete="off" value={term} onChange={(e) => setTerm(e.target.value)} /></label>
        <SelectField label="Category" value={newCategory} onChange={(v) => setNewCategory(v as WordCategory)}>{options}</SelectField>
      </ActionDialog>
      <ActionDialog open={removing !== null} onClose={() => setRemoving(null)} onDone={refresh} title={`Allow "${removing}" again?`} description="Members can use it in new posts from now on."
        confirm="Remove from the list" call="remove-word" input={() => ({ p_term: removing! })} success="Word removed" />
    </>
  );
}
