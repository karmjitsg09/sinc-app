import React from 'react';
import { ChevronDown, Globe, Users } from 'lucide-react';

/** Who can see a post, as a pill. The browser's own list opens, which works with a keyboard and on phones. */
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
