'use client';

import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Maximize2, Play, RefreshCw, VideoOff, Volume2, VolumeX } from 'lucide-react';
import { rememberRatio } from '../../lib/mediaRatio';
import { addPlayer, setMuted, togglePlayer, useMuted } from '../../lib/playback';
import { hashUrl } from '../../lib/thumbHash';

interface Props {
  source: string;
  /** undefined while the address is on its way, '' when there is none. */
  url?: string;
  /** Shown until the video has a picture. */
  cover?: string;
  /** What the cover looks like, blurred, until it is loaded (lib/thumbHash). */
  hash?: string;
  label: string;
  /** 1 for a player in a window over the page; those go first. */
  layer?: number;
  /** Reads the file ahead of time, for the one that comes next. */
  preload?: boolean;
  onExpired: () => boolean;
  /** No buttons of its own: the view around it has them. */
  bare?: boolean;
  /** Opens the whole-screen view. */
  onOpen?: () => void;
}

/** Wider than this, filling the upright frame would cut away too much: the whole picture is shown, with itself blurred behind it. */
const WIDE = 0.7;
const CONTROLS_MS = 2600;

/** A video without the browser's player: it starts by itself when it is in view, a tap pauses it, and its buttons fade away. */
export default function ReelVideo({ source, url, cover, hash, label, layer = 0, preload, onExpired, bare, onOpen }: Props) {
  const frame = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const backdrop = useRef<HTMLCanvasElement>(null);
  const muted = useMuted();
  const [near, setNear] = useState(false);
  const [playing, setPlaying] = useState(false);
  // started: it has shown a picture. waiting: it ran out of data.
  const [state, setState] = useState<'loading' | 'ready' | 'broken'>('loading');
  const [waiting, setWaiting] = useState(false);
  const [wide, setWide] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [controls, setControls] = useState(false);
  const fade = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const load = !!url && (near || preload) && state !== 'broken';

  const showControls = () => {
    setControls(true);
    clearTimeout(fade.current);
    fade.current = setTimeout(() => setControls(false), CONTROLS_MS);
  };
  useEffect(() => () => clearTimeout(fade.current), []);

  // Only what is on screen or about to be is loaded.
  useEffect(() => {
    const seen = new IntersectionObserver(([entry]) => entry.isIntersecting && setNear(true), { rootMargin: '100% 0px' });
    seen.observe(frame.current!);
    return () => seen.disconnect();
  }, []);

  useLayoutEffect(() => {
    if (!load || !video.current) return;
    return addPlayer(video.current, layer);
  }, [load, layer, attempt]);

  // A short pause while it loads is not worth a spinner.
  const [spinning, setSpinning] = useState(false);
  useEffect(() => {
    const busy = near && (state === 'loading' || waiting);
    if (!busy) return setSpinning(false);
    const timer = setTimeout(() => setSpinning(true), 300);
    return () => clearTimeout(timer);
  }, [near, state, waiting]);

  const toggle = () => {
    if (!video.current) return;
    togglePlayer(video.current);
    showControls();
  };

  const failed = url === '' || state === 'broken';
  return (
    <div
      ref={frame}
      className={`reel${wide ? ' is-wide' : ''}${playing ? ' is-playing' : ''}${controls || !playing ? ' has-controls' : ''}${state === 'ready' ? ' is-ready' : ''}`}
      onPointerMove={(e) => e.pointerType === 'mouse' && showControls()}
      onFocus={showControls}
      aria-busy={!failed && state === 'loading'}
    >
      {failed ? (
        <div className="reel-failed" role="alert">
          <VideoOff size={26} aria-hidden="true" />
          <span>{url === '' ? 'This video is not available.' : 'This video did not load.'}</span>
          {url !== '' && (
            <button type="button" className="reel-retry" onClick={() => { setAttempt(attempt + 1); setState('loading'); }}><RefreshCw size={16} aria-hidden="true" />Try again</button>
          )}
        </div>
      ) : (
        <>
          {hash && state !== 'ready' && <span className="reel-cover is-hash" style={{ backgroundImage: `url("${hashUrl(hash)}")` }} />}
          {cover && state !== 'ready' && <img className="reel-cover" src={cover} alt="" decoding="async" />}
          <canvas ref={backdrop} className="reel-backdrop" width={18} height={32} aria-hidden="true" />
          {load && (
            <video
              key={attempt}
              ref={video}
              // Phones show no first picture unless a moment is asked for. Not every browser takes that, so a second try goes without.
              src={attempt ? url : `${url}#t=0.01`}
              playsInline
              loop
              muted
              preload={preload ? 'auto' : 'metadata'}
              disablePictureInPicture
              tabIndex={-1}
              aria-hidden="true"
              onLoadedMetadata={(e) => {
                const { videoWidth: w, videoHeight: h } = e.currentTarget;
                rememberRatio(source, w, h);
                setWide(w / h > WIDE);
              }}
              onLoadedData={(e) => {
                setState('ready');
                const c = backdrop.current;
                c?.getContext('2d')?.drawImage(e.currentTarget, 0, 0, c.width, c.height);
              }}
              onPlaying={() => { setPlaying(true); setWaiting(false); }}
              onPlay={showControls}
              onWaiting={() => setWaiting(true)}
              onCanPlay={() => setWaiting(false)}
              onPause={() => { setPlaying(false); setWaiting(false); }}
              onError={() => {
                if (!attempt) setAttempt(1);
                else if (!onExpired()) setState('broken');
              }}
            />
          )}
          <button type="button" className="reel-tap" onClick={toggle} aria-label={`${playing ? 'Pause' : 'Play'} ${label}`} />
          {spinning && <span className="reel-spinner" aria-hidden="true" />}
          {!playing && state === 'ready' && !waiting && <span className="reel-play" aria-hidden="true"><Play size={30} fill="currentColor" /></span>}
          {!bare && <div className="reel-controls">
            {onOpen && <button type="button" className="reel-btn is-open" onClick={onOpen} aria-label="Watch full screen" title="Watch full screen"><Maximize2 size={18} /></button>}
            <button type="button" className="reel-btn is-sound" onClick={() => { setMuted(!muted); showControls(); }} aria-label={muted ? 'Turn sound on' : 'Turn sound off'} title={muted ? 'Sound on' : 'Sound off'}>
              {muted ? <VolumeX size={18} /> : <Volume2 size={18} />}
            </button>
          </div>}
        </>
      )}
    </div>
  );
}
