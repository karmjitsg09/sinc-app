import { showToastError, showToastSuccess } from '../context/ToastContext';

export const postLink = (postId: string): string => `${window.location.origin}/post/${postId}`;

export async function copyPostLink(postId: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(postLink(postId));
    showToastSuccess('Link copied');
  } catch {
    showToastError('Could not copy the link. Your browser did not allow it.');
  }
}
