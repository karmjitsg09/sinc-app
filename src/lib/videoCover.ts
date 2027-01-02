/** The longest side of a cover made from a video. */
const MAX_SIDE = 1280;

/** What a video shows now, as a picture. Null when the browser cannot read it. */
export function captureFrame(video: HTMLVideoElement): Promise<{ file: File; width: number; height: number } | null> {
  const { videoWidth: w, videoHeight: h } = video;
  if (!w || !h) return Promise.resolve(null);
  const scale = Math.min(1, MAX_SIDE / Math.max(w, h));
  const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(w * scale), height: Math.round(h * scale) });
  const { width, height } = canvas;
  canvas.getContext('2d')!.drawImage(video, 0, 0, width, height);
  return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob && { file: new File([blob], 'cover.jpg', { type: 'image/jpeg' }), width, height }), 'image/jpeg', 0.86));
}

/** The start of a chosen video file as a picture, so the post has something to show at once. Null when that takes too long. */
export function firstFrame(url: string, wait = 4000): Promise<{ file: File; width: number; height: number } | null> {
  const video = Object.assign(document.createElement('video'), { muted: true, playsInline: true, preload: 'auto' });
  return new Promise<HTMLVideoElement | null>((resolve) => {
    setTimeout(() => resolve(null), wait);
    video.onloadeddata = () => (video.currentTime = Math.min(0.1, video.duration / 2 || 0));
    video.onseeked = () => resolve(video);
    video.onerror = () => resolve(null);
    video.src = url;
  }).then((ready) => ready && captureFrame(ready));
}
