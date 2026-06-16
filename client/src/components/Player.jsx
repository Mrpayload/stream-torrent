import React from 'react';
import { useMediaSource } from '../hooks/useMediaSource.js';

const AUDIO_EXTENSIONS = new Set(['mp3', 'm4a', 'aac', 'ogg', 'opus', 'flac', 'wav']);
const NATIVE_RANGE_EXTENSIONS = new Set(['mp4', 'm4v', 'mkv', 'avi', 'mov', 'mp3', 'm4a', 'aac', 'flac', 'wav']);
const MAX_RETRIES = 3;
const INITIAL_RETRY_DELAY = 1000;

function isAudio(file) {
  const extension = file?.name.split('.').pop()?.toLowerCase();
  return AUDIO_EXTENSIONS.has(extension);
}

function usesNativeRangePlayback(file) {
  const extension = file?.name.split('.').pop()?.toLowerCase();
  return NATIVE_RANGE_EXTENSIONS.has(extension);
}

function DirectPlayer({ infoHash, file }) {
  const mediaRef = React.useRef(null);
  const retryCountRef = React.useRef(0);
  const retryTimerRef = React.useRef(null);
  const [message, setMessage] = React.useState('');
  const [retrying, setRetrying] = React.useState(false);

  const src = `/api/stream/${infoHash}/${file?.index}`;

  React.useEffect(() => {
    retryCountRef.current = 0;
    setRetrying(false);
    if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
    setMessage('');
  }, [file?.index, infoHash]);

  React.useEffect(() => {
    function handleKeyDown(event) {
      const tagName = event.target?.tagName?.toLowerCase();
      if (tagName === 'input' || tagName === 'textarea') return;
      const media = mediaRef.current;
      if (!media) return;
      if (event.key === ' ') {
        event.preventDefault();
        if (media.paused) media.play().catch(() => {});
        else media.pause();
      }
      if (event.key.toLowerCase() === 'f' && media.requestFullscreen) {
        event.preventDefault();
        media.requestFullscreen().catch(() => {});
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  React.useEffect(() => {
    return () => { if (retryTimerRef.current) clearTimeout(retryTimerRef.current); };
  }, []);

  function handleMediaError() {
    const attempt = retryCountRef.current;
    if (attempt >= MAX_RETRIES) {
      setMessage('Stream failed after maximum retries.');
      setRetrying(false);
      return;
    }
    const delay = INITIAL_RETRY_DELAY * Math.pow(2, attempt);
    retryCountRef.current = attempt + 1;
    setRetrying(true);
    setMessage(`Retrying in ${Math.round(delay / 1000)}s (attempt ${retryCountRef.current}/${MAX_RETRIES})...`);
    retryTimerRef.current = setTimeout(() => {
      const media = mediaRef.current;
      if (media) media.load();
    }, delay);
  }

  const mediaProps = {
    ref: mediaRef,
    controls: true,
    src,
    preload: 'auto',
    onError: handleMediaError,
    onCanPlay: () => { retryCountRef.current = 0; setRetrying(false); setMessage(''); },
    onWaiting: () => { if (!retrying) setMessage('Waiting for peers...'); },
    onPlaying: () => { setRetrying(false); setMessage(''); }
  };

  return (
    <>
      {isAudio(file) ? (
        <div className="audio-shell">
          <p>{file.name}</p>
          <audio {...mediaProps} />
        </div>
      ) : (
        <video className="video-player" {...mediaProps} />
      )}
      {message ? <p className="feedback loading">{message}</p> : null}
    </>
  );
}

function getBufferHealthSeconds(media) {
  if (!media || !media.buffered || media.buffered.length === 0) return 0;
  const currentTime = media.currentTime;
  for (let i = 0; i < media.buffered.length; i += 1) {
    if (media.buffered.start(i) <= currentTime && currentTime <= media.buffered.end(i)) {
      return Math.max(0, media.buffered.end(i) - currentTime);
    }
  }
  return 0;
}

function MSEPlayer({ infoHash, file }) {
  const mediaRef = React.useRef(null);
  const { supported, status, message, failed } = useMediaSource(mediaRef, infoHash, file?.index);
  const [fallback, setFallback] = React.useState(false);
  const [bufferHealth, setBufferHealth] = React.useState(0);
  const [isWaiting, setIsWaiting] = React.useState(false);
  const [isPaused, setIsPaused] = React.useState(true);

  React.useEffect(() => {
    setFallback(false);
    setBufferHealth(0);
    setIsWaiting(false);
    setIsPaused(true);
  }, [file?.index, infoHash]);

  React.useEffect(() => {
    function handleKeyDown(event) {
      const tagName = event.target?.tagName?.toLowerCase();
      if (tagName === 'input' || tagName === 'textarea') return;
      const media = mediaRef.current;
      if (!media) return;
      if (event.key === ' ') {
        event.preventDefault();
        if (media.paused) media.play().catch(() => {});
        else media.pause();
      }
      if (event.key.toLowerCase() === 'f' && media.requestFullscreen) {
        event.preventDefault();
        media.requestFullscreen().catch(() => {});
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Track buffer health so users can see whether playback is keeping up
  // with the torrent download — this is the “real-time as it loads” signal.
  // Note: mediaRef.current is read at effect setup time; the effect re-runs
  // when fallback/failed/file/infoHash change, which always re-binds to the
  // current ref value.
  React.useEffect(() => {
    if (fallback || failed) return undefined;
    const media = mediaRef.current;
    if (!media) return undefined;

    const update = () => {
      const health = getBufferHealthSeconds(media);
      setBufferHealth(health);
    };

    const onWaiting = () => {
      setIsWaiting(true);
      update();
    };
    const onPlaying = () => {
      setIsWaiting(false);
      setIsPaused(false);
      update();
    };
    const onPause = () => {
      setIsPaused(true);
    };
    const onEnded = () => {
      setIsWaiting(false);
      setIsPaused(true);
    };

    update();
    setIsPaused(media.paused);
    const interval = setInterval(update, 1000);
    media.addEventListener('progress', update);
    media.addEventListener('timeupdate', update);
    media.addEventListener('waiting', onWaiting);
    media.addEventListener('playing', onPlaying);
    media.addEventListener('pause', onPause);
    media.addEventListener('ended', onEnded);

    return () => {
      clearInterval(interval);
      media.removeEventListener('progress', update);
      media.removeEventListener('timeupdate', update);
      media.removeEventListener('waiting', onWaiting);
      media.removeEventListener('playing', onPlaying);
      media.removeEventListener('pause', onPause);
      media.removeEventListener('ended', onEnded);
    };
  }, [fallback, failed, file?.index, infoHash]);

  if (fallback || !supported || failed) {
    return <DirectPlayer infoHash={infoHash} file={file} />;
  }

  // No onError/onPlaying here — the buffer-health effect owns those events
  // and useMediaSource already drives the failed→fallback path.
  const mediaProps = {
    ref: mediaRef,
    controls: true,
    preload: 'auto'
  };

  // Show a "loading" pill the moment the user sees a buffering event,
  // even before status flips to 'streaming' (which only happens once the
  // first binary frame lands). This is the most user-visible part of
  // "real-time as it loads". Hide while paused so we don't tell the
  // user we're "buffering" when they intentionally stopped playback.
  const showBufferPill = !failed && !isPaused && (isWaiting || status === 'streaming');
  const bufferHealthLabel = isWaiting
    ? 'Buffering\u2026'
    : bufferHealth > 0
      ? `Buffered ahead: ${bufferHealth.toFixed(1)}s`
      : 'Loading first bytes\u2026';
  const bufferHealthClass = isWaiting || bufferHealth < 1
    ? 'critical'
    : bufferHealth < 5
      ? 'low'
      : 'good';

  return (
    <>
      {isAudio(file) ? (
        <div className="audio-shell">
          <p>{file.name}</p>
          <audio {...mediaProps} />
        </div>
      ) : (
        <video className="video-player" {...mediaProps} />
      )}
      {message ? <p className={`feedback ${failed ? 'error' : 'loading'}`}>{message}</p> : null}
      {showBufferPill ? (
        <p className={`feedback buffer-health ${bufferHealthClass}`}>
          <span className="buffer-dot" />
          <span>{bufferHealthLabel}</span>
        </p>
      ) : null}
    </>
  );
}

const FilmIcon = () => (
  <svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" style={{ marginBottom: '1.25rem', color: 'var(--text-muted)', opacity: 0.65 }}>
    <rect x="2" y="2" width="20" height="20" rx="2.18" ry="2.18" />
    <line x1="7" y1="2" x2="7" y2="22" />
    <line x1="17" y1="2" x2="17" y2="22" />
    <line x1="2" y1="12" x2="22" y2="12" />
    <line x1="2" y1="7" x2="7" y2="7" />
    <line x1="2" y1="17" x2="7" y2="17" />
    <line x1="17" y1="17" x2="22" y2="17" />
    <line x1="17" y1="7" x2="22" y2="7" />
  </svg>
);

export default function Player({ infoHash, file }) {
  if (!file) {
    return (
      <div className="player-placeholder">
        <FilmIcon />
        <span>Select a video or audio file from the sidebar list to start streaming.</span>
      </div>
    );
  }

  return (
    <div className="media-frame">
      {usesNativeRangePlayback(file) ? (
        <DirectPlayer infoHash={infoHash} file={file} />
      ) : (
        <MSEPlayer infoHash={infoHash} file={file} />
      )}
      <p className="shortcut-hint">
        <span>Shortcuts:</span>
        <span><kbd>Space</kbd> Play/Pause</span>
        <span><kbd>F</kbd> Fullscreen</span>
      </p>
    </div>
  );
}
