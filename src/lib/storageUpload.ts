import { supabase, supabaseProjectUrl, supabasePublishableKey } from './supabase';

/** Uploads one file with real progress, which the storage client does not report. `signal` stops it. */
export async function uploadWithProgress(bucket: string, path: string, file: File, onProgress?: (fraction: number) => void, signal?: AbortSignal): Promise<void> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('Sign in again to upload.');
  signal?.throwIfAborted();
  await new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${supabaseProjectUrl}/storage/v1/object/${bucket}/${path.split('/').map(encodeURIComponent).join('/')}`);
    xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    xhr.setRequestHeader('apikey', supabasePublishableKey);
    xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream');
    xhr.setRequestHeader('Cache-Control', 'max-age=3600');
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress?.(e.loaded / e.total);
    // Every file has a path of its own, so one that is there already came with an earlier try.
    xhr.onload = () => ((xhr.status >= 200 && xhr.status < 300) || /"Duplicate"/.test(xhr.responseText) ? resolve() : reject(new Error(xhr.responseText || 'Upload failed')));
    xhr.onerror = () => reject(new Error('Network error while uploading'));
    xhr.onabort = () => reject(new DOMException('Upload cancelled', 'AbortError'));
    signal?.addEventListener('abort', () => xhr.abort(), { once: true });
    xhr.send(file);
  });
}
