import ws from 'ws';
import mime from 'mime-types';
import torrentManager from '../torrent-manager.js';

const WebSocketServer = ws.Server;

const MEDIA_MIME_TYPES = new Set([
  'video/mp4',
  'video/webm',
  'video/x-matroska',
  'video/ogg',
  'audio/mpeg',
  'audio/ogg',
  'audio/wave',
  'audio/x-wav',
  'audio/flac'
]);

// Codec strings are intentionally minimal. Hardcoding specific H.264 profile
// levels (e.g. avc1.64001E = High@3.0) would falsely reject 1080p content
// that uses Higher@4.0/4.1 — very common in YTS rips. Letting the browser
// match on the container MIME alone is strictly more permissive and matches
// what Chrome/Firefox accept for direct <video src="…mp4"> playback.
// Verified working in: Chrome 87+, Firefox 67+, Safari 17+, Edge 88+.
const CODEC_MAP = {
  'video/mp4': 'video/mp4',
  'video/webm': 'video/webm',
  'video/x-matroska': 'video/x-matroska',
  'video/ogg': 'video/ogg',
  'audio/mpeg': 'audio/mpeg',
  'audio/ogg': 'audio/ogg',
  'audio/wave': 'audio/wave',
  'audio/x-wav': 'audio/x-wav',
  'audio/flac': 'audio/flac'
};

function timestamp() {
  return new Date().toISOString();
}

function resolveMIMEType(fileName) {
  const lookup = mime.lookup(fileName);
  if (!lookup) return null;
  return CODEC_MAP[lookup] || lookup;
}

function resolveBaseMIME(fileName) {
  return mime.lookup(fileName) || 'application/octet-stream';
}

function createPersistentReader(file, wsInstance, startOffset) {
  let destroyed = false;
  let paused = false;
  let drainCheck = null;
  let currentStream = null;
  let offset = startOffset;

  function destroyStream() {
    if (currentStream) {
      currentStream.removeAllListeners();
      currentStream.destroy();
      currentStream = null;
    }
    if (drainCheck) {
      clearInterval(drainCheck);
      drainCheck = null;
    }
  }

  // createReadStream({ start }) reads from `offset` to the end of the file in
  // a single stream. The previous version called pump() in the ws.send
  // callback, which destroyed the stream and opened a new one for every
  // single chunk — turning a steady stream into thousands of 1-chunk
  // bursts and causing visible stutter. Now the stream runs to completion
  // naturally; we only pause/resume it for backpressure, and pump() is
  // only called for initial start and explicit seek.
  function pump() {
    if (destroyed || wsInstance.readyState !== wsInstance.OPEN || paused) return;
    if (offset >= file.length) {
      wsInstance.send(JSON.stringify({ type: 'done' }));
      wsInstance.close(1000, 'Stream complete');
      return;
    }

    destroyStream();
    currentStream = file.createReadStream({ start: offset });

    currentStream.on('data', (chunk) => {
      if (destroyed || wsInstance.readyState !== wsInstance.OPEN) {
        destroyStream();
        return;
      }

      offset += chunk.length;

      const ok = wsInstance.send(chunk);

      if (!ok && !paused) {
        paused = true;
        if (currentStream) currentStream.pause();
        if (drainCheck) clearInterval(drainCheck);
        drainCheck = setInterval(() => {
          if (destroyed) {
            clearInterval(drainCheck);
            drainCheck = null;
            return;
          }
          if (wsInstance.bufferedAmount <= 256 * 1024) {
            clearInterval(drainCheck);
            drainCheck = null;
            paused = false;
            if (currentStream) currentStream.resume();
          }
        }, 50);
      }
    });

    currentStream.on('end', () => {
      if (destroyed || wsInstance.readyState !== wsInstance.OPEN) return;
      if (offset >= file.length) {
        wsInstance.send(JSON.stringify({ type: 'done' }));
        wsInstance.close(1000, 'Stream complete');
      }
    });

    currentStream.on('error', (err) => {
      console.error(`[${timestamp()}] WS stream error:`, err.message);
      if (!destroyed) {
        wsInstance.close(4002, 'Stream error');
      }
    });
  }

  function seek(newOffset) {
    offset = newOffset;
    destroyStream();
    pump();
  }

  function destroy() {
    destroyed = true;
    destroyStream();
  }

  return { pump, seek, destroy };
}

export function attachWebSocketServer(server) {
  // NOTE: do NOT set `path: '/api/stream-ws'` here. ws@7.5.11 does an
  // *exact* string match on req.url against the path option and returns
  // HTTP 400 on the upgrade request for any sub-path. Since every real
  // client connects to /api/stream-ws/:infoHash/:fileIndex, that exact-
  // match rejection blocked every single MSE connection silently. The
  // connection handler below validates the full URL via regex instead.
  const wss = new WebSocketServer({ server });

  wss.on('connection', (ws, req) => {
    const url = new URL(req.url, `http://${req.headers.host}`);
    const pathMatch = /^\/api\/stream-ws\/([a-fA-F0-9]+)\/(\d+)$/.exec(url.pathname);

    if (!pathMatch) {
      ws.close(4000, 'Invalid URL format. Use /api/stream-ws/:infoHash/:fileIndex');
      return;
    }

    const [, infoHash, fileIndexStr] = pathMatch;
    const fileIndex = Number(fileIndexStr);

    if (!Number.isInteger(fileIndex) || fileIndex < 0) {
      ws.close(4001, 'Invalid file index');
      return;
    }

    const file = torrentManager.getFile(infoHash, fileIndex);
    if (!file) {
      ws.close(4004, 'File not found');
      return;
    }

    const mimeType = resolveMIMEType(file.name);
    if (!mimeType || !MEDIA_MIME_TYPES.has(resolveBaseMIME(file.name))) {
      ws.close(4005, `Unsupported file type: ${file.name}`);
      return;
    }

    console.log(`[${timestamp()}] WS connected: ${infoHash}:${fileIndex} (${file.name}, ${file.length} bytes)`);

    const metadata = JSON.stringify({
      type: 'metadata',
      mimeType,
      length: file.length,
      name: file.name
    });
    ws.send(metadata);

    const reader = createPersistentReader(file, ws, 0);
    reader.pump();

    ws.on('message', (data) => {
      try {
        const msg = JSON.parse(data.toString());
        if (msg.type === 'seek' && typeof msg.offset === 'number') {
          reader.seek(msg.offset);
        }
      } catch {
        // ignore parse errors
      }
    });

    ws.on('close', () => {
      reader.destroy();
      console.log(`[${timestamp()}] WS disconnected: ${infoHash}:${fileIndex}`);
    });

    ws.on('error', () => {
      reader.destroy();
    });
  });

  return wss;
}
