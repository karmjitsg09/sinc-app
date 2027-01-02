import { createElement, useState } from 'react';
import type { ChangeEvent } from 'react';
import { PhotoCropEditor } from '../components/profile/PhotoCropEditor';
import { uploadProfilePhoto } from './profileService';

const MAX_BYTES = 5 * 1024 * 1024;

export function usePhotoUpload(userId: string | undefined, type: 'avatar' | 'professional', onDone: (url: string) => void, onError: (message: string | null) => void) {
  const [uploading, setUploading] = useState(false);
  const [file, setFile] = useState<File | null>(null);

  function onChange(e: ChangeEvent<HTMLInputElement>) {
    const selected = e.target.files?.[0];
    e.target.value = '';
    if (!selected || !userId) return;
    if (selected.size > MAX_BYTES) return onError('The photo must be smaller than 5 MB.');
    if (!selected.type.startsWith('image/')) return onError('Please choose an image.');
    onError(null);
    setFile(selected);
  }

  async function editExisting(url: string) {
    if (!url || !userId || uploading) return;
    setUploading(true);
    onError(null);
    try {
      const response = await fetch(url);
      if (!response.ok) throw new Error('Photo unavailable');
      const blob = await response.blob();
      if (!blob.type.startsWith('image/')) throw new Error('Invalid image');
      setFile(new File([blob], 'existing-photo', { type: blob.type }));
    } catch {
      onError('This photo could not be opened for editing. Please upload it again.');
    } finally {
      setUploading(false);
    }
  }

  async function save(cropped: File) {
    if (!userId) throw new Error('Please sign in to save your photo.');
    setUploading(true);
    try {
      const url = await uploadProfilePhoto(cropped, userId, type);
      onDone(url);
      setFile(null);
    } finally {
      setUploading(false);
    }
  }

  const editor = file ? createElement(PhotoCropEditor, { file, onCancel: () => setFile(null), onSave: save }) : null;
  return { uploading, onChange, editExisting, editor };
}
