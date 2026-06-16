import React from 'react';

// Proactively evict buffered ranges that are well behind the current
// playback position. This keeps the SourceBuffer from filling up and
// throwing QuotaExceededError, which would otherwise cause 200ms gaps
// in playback every time the buffer hits its limit. Scans ALL buffered
// ranges (the previous version only looked at buffered.start(0) and
// could leave stale ranges in place after a seek).
function evictOldBuffered(sourceBuffer, video) {
  if (!sourceBuffer || !video || sourceBuffer.buffered.length === 0) return;
  const currentTime = video.currentTime;
  // Walk every range, remove any whose end is more than 10s behind
  // currentTime. Keep a 10s look-behind so seeking back a few seconds
  // remains instant.
  for (let i = sourceBuffer.buffered.length - 1; i >= 0; i -= 1) {
    const start = sourceBuffer.buffered.start(i);
    const end = sourceBuffer.buffered.end(i);
    if (end < currentTime - 10) {
      const removeEnd = Math.max(start, currentTime - 10);
      if (removeEnd > start) {
        try {
          sourceBuffer.remove(start, removeEnd);
        } catch {}
      }
    }
  }
}

function getWSUrl(infoHash, fileIndex) {
  const loc = window.location;
  const protocol = loc.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${loc.host}/api/stream-ws/${infoHash}/${fileIndex}`;
}

// If no bytes arrive within this window of opening the MediaSource, give up
// and fall back to direct HTTP playback so the user is never stuck.
const MSE_STARTUP_TIMEOUT_MS = 12_000;

export function useMediaSource(videoRef, infoHash, fileIndex) {
  const [supported] = React.useState(() => {
    return typeof window !== 'undefined' && 'MediaSource' in window && window.MediaSource.isTypeSupported;
  });
  const [status, setStatus] = React.useState('idle');
  const [message, setMessage] = React.useState('');
  const [failed, setFailed] = React.useState(false);

  React.useEffect(() => {
    if (!supported || !videoRef.current || infoHash == null || fileIndex == null) return;

    const video = videoRef.current;
    let destroyed = false;
    let mediaSource = null;
    let sourceBuffer = null;
    let ws = null;
    let objectUrl = null;
    const appendQueue = [];
    let appending = false;
    // Use a ref-like object so event handlers always read the latest status
    // (avoids stale-closure issues with React state).
    const statusRef = { current: 'idle' };

    function queueAppend(data) {
      appendQueue.push(data);
      processQueue();
    }

    function processQueue() {
      if (appending || appendQueue.length === 0 || !sourceBuffer || sourceBuffer.updating) return;
      appending = true;
      const chunk = appendQueue.shift();
      try {
        sourceBuffer.appendBuffer(chunk);
      } catch (err) {
        if (err.name === 'QuotaExceededError') {
          evictOldBuffered(sourceBuffer, video);
          appendQueue.unshift(chunk);
          setTimeout(() => { appending = false; processQueue(); }, 200);
        } else {
          console.error('appendBuffer error:', err);
          appending = false;
        }
      }
    }

    function teardown() {
      if (ws) {
        ws.onclose = null;
        ws.onerror = null;
        try { ws.close(); } catch {}
        ws = null;
      }
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
        objectUrl = null;
      }
      if (mediaSource && mediaSource.readyState === 'open') {
        try { mediaSource.endOfStream(); } catch {}
      }
      // Detach the broken object URL from the <video> element so it does not
      // surface a generic MEDIA_ERR_SRC_NOT_SUPPORTED error after fallback.
      try {
        video.removeAttribute('src');
        video.load();
      } catch {}
      mediaSource = null;
      sourceBuffer = null;
    }

    function failStreaming(reason) {
      if (destroyed) return;
      destroyed = true;
      statusRef.current = 'failed';
      setMessage(reason);
      setFailed(true);
      teardown();
    }

    mediaSource = new MediaSource();
    objectUrl = URL.createObjectURL(mediaSource);
    video.src = objectUrl;

    // Watchdog: if no bytes arrive within MSE_STARTUP_TIMEOUT_MS of opening
    // the MediaSource, give up and fall back to direct HTTP playback so the
    // user is never stuck. Armed immediately so a missing `sourceopen`
    // event (rare codec/MIME edge case) is still bounded.
    let watchdog = null;
    function armWatchdog() {
      if (watchdog) clearTimeout(watchdog);
      watchdog = setTimeout(() => {
        if (!destroyed && statusRef.current === 'idle') {
          failStreaming('No data received from MSE stream. Falling back to direct playback.');
        }
      }, MSE_STARTUP_TIMEOUT_MS);
    }
    function disarmWatchdog() {
      if (watchdog) { clearTimeout(watchdog); watchdog = null; }
    }
    armWatchdog();

    mediaSource.addEventListener('sourceopen', () => {
      if (destroyed) return;
      // Re-arm the watchdog so the WebSocket gets a full 12s window from
      // when sourceopen fires (not from MediaSource creation), avoiding
      // premature timeout on slow codecs.
      armWatchdog();

      ws = new WebSocket(getWSUrl(infoHash, fileIndex));
      ws.binaryType = 'arraybuffer';

      ws.onmessage = (event) => {
        if (destroyed) return;

        if (typeof event.data === 'string') {
          try {
            const msg = JSON.parse(event.data);

            if (msg.type === 'metadata') {
              if (!MediaSource.isTypeSupported(msg.mimeType)) {
                failStreaming(`Browser does not support ${msg.mimeType}. Falling back to direct playback.`);
                return;
              }

              try {
                sourceBuffer = mediaSource.addSourceBuffer(msg.mimeType);
              } catch (err) {
                console.error('addSourceBuffer error:', err);
                failStreaming('Failed to create SourceBuffer. Falling back to direct playback.');
                return;
              }

              sourceBuffer.mode = 'segments';
              sourceBuffer.addEventListener('updateend', () => {
                appending = false;
                // Proactively keep the buffer lean so the next append
                // doesn't hit QuotaExceededError and trigger the 200ms
                // retry-back path.
                if (video && sourceBuffer.buffered.length > 0) {
                  evictOldBuffered(sourceBuffer, video);
                }
                processQueue();
              });

              setStatus('streaming');
              statusRef.current = 'streaming';
              disarmWatchdog();
              setMessage(`Streaming via MSE (${msg.mimeType})`);
            } else if (msg.type === 'done') {
              if (mediaSource.readyState === 'open') {
                try { mediaSource.endOfStream(); } catch {}
              }
              setStatus('complete');
              statusRef.current = 'complete';
              setMessage('Stream complete');
            }
          } catch {}
          return;
        }

        if (event.data instanceof ArrayBuffer) {
          if (sourceBuffer && !sourceBuffer.updating) {
            queueAppend(event.data);
          } else {
            appendQueue.push(event.data);
            processQueue();
          }
        }
      };

      ws.onerror = () => {
        if (!destroyed) {
          failStreaming('WebSocket error. Falling back to direct playback.');
        }
      };

      ws.onclose = () => {
        // WebSocket messages are delivered in order, so any 'done' frame
        // arrives before this close event flips statusRef to 'complete'.
        // We deliberately do NOT special-case close code 1000 here: a
        // premature 1000 (e.g. server bug) must still fall back.
        if (!destroyed && statusRef.current !== 'complete') {
          failStreaming('WebSocket closed unexpectedly. Falling back to direct playback.');
        }
      };
    });

    video.addEventListener('error', () => {
      if (!destroyed) {
        failStreaming('Playback error during MSE streaming.');
      }
    });

    return () => {
      disarmWatchdog();
      destroyed = true;
      teardown();
    };
  }, [supported, videoRef, infoHash, fileIndex]);

  return { supported, status, message, failed };
}
