import React from 'react';
import { ChevronDown, Globe, Hash, Users } from 'lucide-react';
import { FEED_CATEGORIES } from '../../data/mockData';

/** The topic of a post, as a pill. The browser's own list opens, which works with a keyboard and on phones. */
export function TopicSelect({ value, onChange, disabled }: { value: string; onChange: (id: string) => void; disabled?: boolean }) {
  return (
    <label className="pill-select">
      <Hash size={15} aria-hidden="true" />
      <select value={value} onChange={(e) => onChange(e.target.value)} disabled={disabled} aria-label="Topic">
        {!value && <option value="">Choose a topic</option>}
        {FEED_CATEGORIES.filter((c) => c.id !== 'all').map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
      </select>
      <ChevronDown size={15} aria-hidden="true" />
    </label>
  );
}

export function AudienceSelect({ isPrivate, onChange, disabled }: { isPrivate: boolean; onChange: (isPrivate: boolean) => void; disabled?: boolean }) {
  const Icon = isPrivate ? Users : Globe;
  return (
    <label className="pill-select">
      <Icon size={15} aria-hidden="true" />
      <select value={isPrivate ? 'followers' : 'everyone'} onChange={(e) => onChange(e.target.value === 'followers')} disabled={disabled} aria-label="Who can see this post">
        <option value="everyone">Everyone</option>
        <option value="followers">Followers only</option>
      </select>
      <ChevronDown size={15} aria-hidden="true" />
    </label>
  );
}
