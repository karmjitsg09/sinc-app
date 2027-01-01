import { sharedUrl, type SharedRef } from '@sinc/shared';
import { showToastError, showToastSuccess } from '../context/ToastContext';

export const shareLink = (ref: SharedRef): string => sharedUrl(ref, window.location.origin);

export async function copyShareLink(ref: SharedRef): Promise<void> {
  try {
    await navigator.clipboard.writeText(shareLink(ref));
    showToastSuccess('Link copied');
  } catch {
    showToastError('Could not copy the link. Your browser did not allow it.');
  }
}

export const copyPostLink = (postId: string): Promise<void> => copyShareLink({ kind: 'post', id: postId });
