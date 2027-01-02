import { rgbaToThumbHash, thumbHashToDataURL } from 'thumbhash';

/** What a chosen picture looks like in at most 25 bytes, as base64. Empty when the browser cannot read it: the post goes without. */
export async function hashPicture(file: Blob): Promise<string> {
  try {
    const picture = await createImageBitmap(file);
    const scale = Math.min(1, 100 / Math.max(picture.width, picture.height));
    const width = Math.max(1, Math.round(picture.width * scale));
    const height = Math.max(1, Math.round(picture.height * scale));
    const context = Object.assign(document.createElement('canvas'), { width, height }).getContext('2d', { willReadFrequently: true })!;
    context.drawImage(picture, 0, 0, width, height);
    picture.close();
    return btoa(String.fromCharCode(...rgbaToThumbHash(width, height, context.getImageData(0, 0, width, height).data)));
  } catch (err) {
    console.warn('[thumbHash] No preview for this picture:', err);
    return '';
  }
}

const pictures = new Map<string, string | undefined>();

/** The blurred picture a hash stands for, as the address of an image. */
export function hashUrl(hash: string | null | undefined): string | undefined {
  if (!hash) return undefined;
  if (!pictures.has(hash)) {
    let url: string | undefined;
    try {
      url = thumbHashToDataURL(Uint8Array.from(atob(hash), (c) => c.charCodeAt(0)));
    } catch {
      url = undefined; // Not a hash. The picture loads over the usual placeholder.
    }
    pictures.set(hash, url);
  }
  return pictures.get(hash);
}
