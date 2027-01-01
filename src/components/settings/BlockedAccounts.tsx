import React, { useEffect, useState } from 'react';
import { useToast } from '../../context/ToastContext';
import { getBlockedUserList, unblockUser } from '../../lib/blockService';
import { SettingsGroup } from './SettingsParts';

interface BlockedMember {
  id: string;
  name?: string;
  username?: string;
  avatarUrl?: string | null;
}

export default function BlockedAccounts({ userId }: { userId?: string }) {
  const toast = useToast();
  const [list, setList] = useState<BlockedMember[] | null>(null);

  useEffect(() => {
    if (!userId) return;
    let here = true;
    getBlockedUserList(userId).then((members) => here && setList(members));
    return () => { here = false; };
  }, [userId]);

  // The member leaves the list at once, and comes back with a message if that could not be saved.
  const unblock = async (member: BlockedMember) => {
    if (!userId) return;
    const before = list || [];
    setList((now) => (now || []).filter((m) => m.id !== member.id));
    const result = await unblockUser(userId, member.id);
    if (result.success) {
      toast.success(`${member.name || 'Member'} is unblocked`);
    } else {
      setList((now) => before.filter((m) => m.id === member.id || now?.some((n) => n.id === m.id)));
      toast.error(result.error || 'Could not unblock this member. Try again.');
    }
  };

  return (
    <SettingsGroup title="Blocked accounts" text="Blocked members cannot follow you, message you or see your posts. They are not told.">
      {list === null && <p className="settings-empty" role="status">Loading blocked accounts…</p>}
      {list?.length === 0 && <p className="settings-empty">You have not blocked anyone. You can block someone on their profile or in the menu on one of their posts.</p>}
      {list?.map((member) => (
        <div key={member.id} className="settings-row">
          <div className="settings-person">
            {member.avatarUrl ? <img src={member.avatarUrl} alt="" loading="lazy" /> : <span aria-hidden="true">{(member.name || '?').charAt(0).toUpperCase()}</span>}
            <div className="settings-row-words">
              <div className="settings-row-label">{member.name}</div>
              <div className="settings-row-text">@{member.username}</div>
            </div>
          </div>
          <button type="button" className="sinc-btn sinc-btn-secondary" aria-label={`Unblock ${member.name}`} onClick={() => unblock(member)}>Unblock</button>
        </div>
      ))}
    </SettingsGroup>
  );
}
