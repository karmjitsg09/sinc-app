'use client';

import React, { useState } from 'react';
import { BarChart3, Bookmark, Download, Flag, Link as LinkIcon, Pencil, Send, Trash2 } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { blockUser } from '../../lib/blockService';
import { copyPostLink } from '../../lib/postLink';
import { deleteLater } from '../../lib/deleteLater';
import { deletePost, deletePostRequests, downloadPostMedia, type FormattedPost, notifyListeners } from '../../lib/postService';
import type { usePostInteractions } from '../../lib/usePostInteractions';
import ActionMenu, { anchorBelow, type MenuAction, type MenuAnchor } from '../../messaging/components/ActionMenu';
import Dialog from '../moderation/Dialog';
import ReportDialog from '../moderation/ReportDialog';
import PostInsightsModal from '../PostInsightsModal';
import PostLikersModal from '../PostLikersModal';
import ShareSheet from '../share/ShareSheet';
import EditPostDialog from './EditPostDialog';

interface Options {
  interactions: ReturnType<typeof usePostInteractions>;
  onNavigateToProfile?: (user: any) => void;
  onChanged?: (post: FormattedPost) => void;
  /** Called with a test for the posts that are gone: this one after deleting it, all by its author after blocking them. */
  onGone?: (gone: (post: { id: string; user_id: string }) => boolean) => void;
  /** Called at once when this post is being deleted, for a page that shows nothing else. */
  onDelete?: () => void;
}

/** What can be done with a post, and the windows for it. The same under a post in a list and next to a video on the whole screen. */
export function usePostMenu(post: FormattedPost, { interactions, onNavigateToProfile, onChanged, onGone, onDelete }: Options) {
  const { counts, toggleSave, addShare } = interactions;
  const { user } = useAuth();
  const toast = useToast();
  const [menuAt, setMenuAt] = useState<MenuAnchor | null>(null);
  const [dialog, setDialog] = useState<'share' | 'likers' | 'insights' | 'edit' | 'delete' | 'report' | null>(null);
  const close = () => setDialog(null);

  const mine = !!user?.id && post.user_id === user.id;
  // The database holds the same rule: a share or a link to this post in a chat is refused.
  const canShare = post.audience !== 'only_me' && (mine || post.allow_sharing);
  const share = () => (user?.id ? setDialog('share') : toast.warning('Please sign in to share posts.'));

  const download = async () => {
    try {
      await downloadPostMedia(post);
    } catch (err) {
      console.error('[usePostMenu] Download error:', err);
      toast.error('The download did not start. Please try again.');
    }
  };

  const actions: MenuAction[] = [
    ...(canShare
      ? [
          { label: 'Share', icon: Send, onSelect: share },
          { label: 'Copy link', icon: LinkIcon, onSelect: () => void copyPostLink(post.id) },
        ]
      : []),
    { label: counts.savedByMe ? 'Remove from saved' : 'Save', icon: Bookmark, onSelect: () => void toggleSave() },
    ...(post.media.length && (mine || post.allow_download) ? [{ label: 'Download', icon: Download, onSelect: () => void download() }] : []),
    ...(mine
      ? [
          { label: 'View insights', icon: BarChart3, onSelect: () => setDialog('insights') },
          { label: 'Edit post', icon: Pencil, onSelect: () => setDialog('edit') },
          { label: 'Delete post', icon: Trash2, danger: true, onSelect: () => setDialog('delete') },
        ]
      : user?.id
        ? [{ label: 'Report post', icon: Flag, danger: true, onSelect: () => setDialog('report') }]
        : []),
  ];

  const remove = () => {
    close();
    onDelete?.();
    deleteLater({
      id: post.id,
      message: 'Post deleted',
      run: () => deletePost(post.id, post.user_id),
      requests: deletePostRequests(post),
      onDone: () => {
        notifyListeners();
        if (!onDelete) onGone?.((p) => p.id === post.id);
      },
      failed: 'The post could not be deleted, so it is back. Please try again.',
    });
  };

  const block = async () => {
    if (!user?.id) return;
    const result = await blockUser(user.id, post.user_id);
    if (!result.success) return void toast.error(result.error || 'Could not block this member');
    toast.success(`${post.author} is blocked`);
    onGone?.((p) => p.user_id === post.user_id);
  };

  const windows = (
    <>
      {menuAt && <ActionMenu anchor={menuAt} label="Post options" actions={actions} onClose={() => setMenuAt(null)} />}
      {dialog === 'share' && <ShareSheet item={{ kind: 'post', id: post.id }} note={post.audience === 'followers' ? `Only followers of ${mine ? 'you' : post.author} can open it.` : undefined} onClose={close} onShared={addShare} />}
      {dialog === 'likers' && <PostLikersModal postId={post.id} onClose={close} onNavigateToProfile={onNavigateToProfile} />}
      {dialog === 'insights' && user?.id && <PostInsightsModal postId={post.id} ownerId={user.id} onClose={close} onNavigateToProfile={onNavigateToProfile} />}
      {dialog === 'edit' && <EditPostDialog post={post} onClose={close} onSaved={(saved) => onChanged?.(saved)} />}
      {dialog === 'report' && <ReportDialog open targetType="post" targetId={post.id} authorName={post.author} onClose={close} onBlockAuthor={() => void block()} />}
      <Dialog
        open={dialog === 'delete'}
        onClose={close}
        tone="danger"
        title="Delete this post?"
        description="Its likes, comments and pictures are deleted too. You can undo this for a few seconds."
        footer={
          <>
            <button type="button" className="sinc-btn sinc-btn-secondary" onClick={close}>Cancel</button>
            <button type="button" className="sinc-btn sinc-btn-danger" onClick={remove}>Delete post</button>
          </>
        }
      >
        {null}
      </Dialog>
    </>
  );

  return {
    mine,
    canShare,
    share,
    showLikers: () => setDialog('likers'),
    openMenu: (e: React.MouseEvent<HTMLElement>) => setMenuAt(anchorBelow(e.currentTarget)),
    menuOpen: !!menuAt,
    /** Why this member cannot write a comment, or null when they can. */
    commentsClosed: mine || (counts.canComment && post.comments_from !== 'nobody') ? null : post.comments_from === 'nobody' ? `${post.author} turned off comments.` : `Only followers of ${post.author} can comment.`,
    windows,
  };
}
