import React from 'react';
import ChatAvatar from '../../messaging/components/ChatAvatar';
import VerifiedBadge from '../common/VerifiedBadge';

interface Props {
  person: { id: string; name: string; username: string; role?: string | null; avatar_url?: string | null };
  /** Under the name, in place of the username and headline. */
  detail?: React.ReactNode;
  action?: React.ReactNode;
  onOpen?: () => void;
}

/** One member in a list: who liked, who to send a post to, who saved it. */
export default function PersonRow({ person, detail, action, onOpen }: Props) {
  const body = (
    <>
      <ChatAvatar name={person.name} url={person.avatar_url} size={40} />
      <span className="person-text">
        <span className="person-name">{person.name} <VerifiedBadge userId={person.id} size={14} /></span>
        <span className="person-detail">{detail ?? `@${person.username}${person.role && person.role !== 'Member' ? ` · ${person.role}` : ''}`}</span>
      </span>
    </>
  );
  return (
    <li className="person-row">
      {onOpen ? <button type="button" className="person-main" onClick={onOpen}>{body}</button> : <div className="person-main">{body}</div>}
      {action}
    </li>
  );
}

export function PersonRowsLoading() {
  return (
    <div role="status" aria-label="Loading">
      {[46, 32, 54].map((w) => (
        <div key={w} className="comment-skeleton"><span className="sinc-skeleton" /><span><span className="sinc-skeleton" style={{ width: `${w}%` }} /><span className="sinc-skeleton" style={{ width: '24%' }} /></span></div>
      ))}
    </div>
  );
}
