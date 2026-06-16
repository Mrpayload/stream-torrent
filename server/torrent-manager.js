import WebTorrent from 'webtorrent-hybrid';
import LRU from 'lru-cache';

const DEFAULT_MAX_CONNS = 200;
const DEFAULT_UPLOAD_LIMIT = 2 * 1024 * 1024;
const DEFAULT_METADATA_TIMEOUT_MS = 60 * 1000;
const DEFAULT_IDLE_TIMEOUT_MS = 30 * 60 * 1000;
const CLEANUP_INTERVAL_MS = 60 * 1000;
const DEFAULT_PIECE_CACHE_SIZE_MB = 64;
const DEFAULT_PREFETCH_HEAD_MB = 8;
const DEFAULT_PREFETCH_TAIL_MB = 8;

const TRACKER_LIST = [
  'udp://tracker.opentrackr.org:1337/announce',
  'udp://tracker.openbittorrent.com:6969/announce',
  'udp://exodus.desync.com:6969/announce',
  'udp://tracker.torrent.eu.org:451/announce',
  'udp://tracker.moeking.me:6969/announce',
  'udp://tracker.coppersurfer.tk:6969/announce',
  'udp://tracker.leechers-paradise.org:6969/announce',
  'udp://tracker.dump.cl:6969/announce',
  'wss://tracker.openwebtorrent.com',
  'wss://tracker.btorrent.xyz',
  'wss://tracker.webtorrent.io',
  'wss://tracker.fastcast.nz'
];

const DHT_BOOTSTRAP_NODES = [
  'router.bittorrent.com:6881',
  'dht.transmissionbt.com:6881',
  'router.utorrent.com:6881',
  'dht.aelitis.com:6881'
];

const MEDIA_EXTENSIONS = new Set([
  '.mp4',
  '.m4v',
  '.webm',
  '.mkv',
  '.avi',
  '.mov',
  '.mp3',
  '.m4a',
  '.aac',
  '.ogg',
  '.opus',
  '.flac',
  '.wav'
]);

function numberFromEnv(name, fallback) {
  const parsed = Number(process.env[name]);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function getExtension(name) {
  const dotIndex = name.lastIndexOf('.');
  return dotIndex === -1 ? '' : name.slice(dotIndex).toLowerCase();
}

function isValidMagnet(magnet) {
  return typeof magnet === 'string' && /^magnet:\?xt=urn:btih:[a-zA-Z0-9]{32,40}(?:&|$)/.test(magnet);
}

function serializeFile(file, index) {
  return {
    index,
    name: file.name,
    path: file.path,
    length: file.length,
    isMedia: MEDIA_EXTENSIONS.has(getExtension(file.name))
  };
}

function timestamp() {
  return new Date().toISOString();
}

function appendTrackersToMagnet(magnet) {
  const existingTrs = [...magnet.matchAll(/(?:^|&)tr=([^&]*)/g)].map((m) =>
    decodeURIComponent(m[1])
  );
  const existingSet = new Set(existingTrs);
  const newTrackers = TRACKER_LIST.filter((tr) => !existingSet.has(tr));

  if (newTrackers.length === 0) return magnet;

  const separator = magnet.includes('?') ? '&' : '?';
  const trackerParams = newTrackers.map((tr) => `tr=${encodeURIComponent(tr)}`).join('&');
  return `${magnet}${separator}${trackerParams}`;
}

class PieceCache {
  constructor(maxSizeBytes) {
    this.cache = new LRU({
      max: maxSizeBytes,
      length: (buffer) => buffer.byteLength,
      maxAge: 1000 * 60 * 30
    });
    this.hits = 0;
    this.misses = 0;
  }

  get(infoHash, fileIndex, start, end) {
    const key = `${infoHash}:${fileIndex}:${start}-${end}`;
    const buffer = this.cache.get(key);
    if (buffer) {
      this.hits++;
      return buffer;
    }
    this.misses++;
    return null;
  }

  set(infoHash, fileIndex, start, end, buffer) {
    if (!Buffer.isBuffer(buffer) || buffer.length === 0) return;
    const key = `${infoHash}:${fileIndex}:${start}-${end}`;
    this.cache.set(key, buffer);
  }

  has(infoHash, fileIndex, start, end) {
    const key = `${infoHash}:${fileIndex}:${start}-${end}`;
    return this.cache.has(key);
  }

  getStats() {
    return {
      items: this.cache.itemCount,
      sizeBytes: this.cache.length,
      sizeMB: (this.cache.length / 1024 / 1024).toFixed(2),
      maxMB: (this.cache.max / 1024 / 1024).toFixed(2),
      hits: this.hits,
      misses: this.misses,
      hitRate: this.hits + this.misses > 0
        ? ((this.hits / (this.hits + this.misses)) * 100).toFixed(1) + '%'
        : 'N/A'
    };
  }

  reset() {
    this.cache.reset();
  }
}

class TorrentManager {
  constructor() {
    this.maxConns = numberFromEnv('TORRENT_MAX_CONNS', DEFAULT_MAX_CONNS);
    this.uploadLimit = numberFromEnv('TORRENT_UPLOAD_LIMIT', DEFAULT_UPLOAD_LIMIT);
    this.metadataTimeoutMs = numberFromEnv('TORRENT_METADATA_TIMEOUT_MS', DEFAULT_METADATA_TIMEOUT_MS);
    this.idleTimeoutMs = numberFromEnv('TORRENT_IDLE_TIMEOUT_MS', DEFAULT_IDLE_TIMEOUT_MS);
    this.prefetchHeadBytes = numberFromEnv('PREFETCH_HEAD_MB', DEFAULT_PREFETCH_HEAD_MB) * 1024 * 1024;
    this.prefetchTailBytes = numberFromEnv('PREFETCH_TAIL_MB', DEFAULT_PREFETCH_TAIL_MB) * 1024 * 1024;

    const cacheSizeMB = numberFromEnv('PIECE_CACHE_SIZE_MB', DEFAULT_PIECE_CACHE_SIZE_MB);
    this.pieceCache = new PieceCache(cacheSizeMB * 1024 * 1024);

    this.client = new WebTorrent({
      maxConns: this.maxConns,
      tracker: {
        announce: TRACKER_LIST,
        interval: 60000
      },
      dht: {
        bootstrap: DHT_BOOTSTRAP_NODES
      },
      lsd: true,
      utp: true,
      tcp: true
    });
    this.startedAt = new Date();
    this.torrentMeta = new Map();
    this.activeFileSelections = new Map();

    if (typeof this.client.throttleUpload === 'function') {
      this.client.throttleUpload(this.uploadLimit);
    }

    this.cleanupInterval = setInterval(() => {
      this.cleanupStaleTorrents().catch((error) => {
        console.error(`[${timestamp()}] Stale torrent cleanup failed:`, error);
      });
    }, CLEANUP_INTERVAL_MS);

    this.cleanupInterval.unref?.();

    console.log(`[${timestamp()}] Piece cache: ${cacheSizeMB} MB | Max connections: ${this.maxConns} | Upload limit: ${(this.uploadLimit / 1024 / 1024).toFixed(1)} MB/s`);
  }

  addMagnet(magnet) {
    if (!isValidMagnet(magnet)) {
      throw new Error('Invalid magnet link');
    }

    const enhanced = appendTrackersToMagnet(magnet);
    return this.addTorrentInput(enhanced);
  }

  addTorrent(buffer) {
    if (!Buffer.isBuffer(buffer)) {
      throw new Error('Torrent file must be provided as a Buffer');
    }

    return this.addTorrentInput(buffer);
  }

  addTorrentInput(input) {
    const existingTorrent = this.client.get(input);
    if (existingTorrent) {
      this.touchTorrent(existingTorrent.infoHash);
      return existingTorrent.infoHash;
    }

    const downloadPath = process.env.TORRENT_DOWNLOAD_PATH || 'V:\\Antgravity\\torrent\\.tmp';
    const torrent = this.client.add(input, {
      path: downloadPath,
      strategy: 'sequential',
      trackers: TRACKER_LIST
    });
    this.trackTorrent(torrent);

    torrent.on('metadata', () => {
      this.clearMetadataTimer(torrent.infoHash);
      this.prioritizeMediaFiles(torrent);
      this.prefetchPrimaryFile(torrent);
    });
    torrent.on('error', (error) => {
      console.error(`[${timestamp()}] Torrent ${torrent.infoHash || 'unknown'} error:`, error);
    });

    return torrent.infoHash;
  }

  getTorrent(infoHash) {
    const torrent = this.client.get(infoHash);
    if (!torrent) return null;
    this.touchTorrent(infoHash);

    const metadata = this.torrentMeta.get(infoHash);

    return {
      infoHash: torrent.infoHash,
      name: torrent.name || null,
      ready: Boolean(torrent.ready),
      progress: torrent.progress || 0,
      downloaded: torrent.downloaded || 0,
      uploaded: torrent.uploaded || 0,
      downloadSpeed: torrent.downloadSpeed || 0,
      uploadSpeed: torrent.uploadSpeed || 0,
      peers: torrent.numPeers || 0,
      files: torrent.files?.map(serializeFile) || [],
      metadataTimedOut: Boolean(metadata?.metadataTimedOut),
      lastAccessedAt: metadata?.lastAccessedAt?.toISOString() || null
    };
  }

  getFile(infoHash, fileIndex) {
    const torrent = this.client.get(infoHash);
    if (!torrent) return null;
    this.touchTorrent(infoHash);

    const index = Number(fileIndex);
    if (!Number.isInteger(index) || index < 0) return undefined;

    return torrent.files?.[index];
  }

  prioritizeFile(infoHash, fileIndex) {
    const torrent = this.client.get(infoHash);
    if (!torrent?.files?.length) return false;

    const index = Number(fileIndex);
    if (!Number.isInteger(index) || index < 0 || index >= torrent.files.length) return false;

    this.touchTorrent(infoHash);

    const previousSelection = this.activeFileSelections.get(infoHash);
    if (previousSelection) {
      torrent.deselect(previousSelection.from, previousSelection.to, previousSelection.priority);
    }

    const activeFile = torrent.files[index];
    const selection = {
      from: activeFile._startPiece,
      to: activeFile._endPiece,
      priority: 2
    };
    torrent.select(selection.from, selection.to, selection.priority);
    this.activeFileSelections.set(infoHash, selection);
    return true;
  }

  getCacheStats() {
    return this.pieceCache.getStats();
  }

  removeTorrent(infoHash) {
    return new Promise((resolve, reject) => {
      const torrent = this.client.get(infoHash);
      if (!torrent) {
        resolve(false);
        return;
      }

      this.client.remove(infoHash, (error) => {
        if (error) {
          reject(error);
          return;
        }

        this.clearMetadataTimer(infoHash);
        this.torrentMeta.delete(infoHash);
        this.activeFileSelections.delete(infoHash);
        resolve(true);
      });
    });
  }

  getEngineStatus() {
    return {
      status: 'ready',
      maxConns: this.maxConns,
      uploadLimit: this.uploadLimit,
      metadataTimeoutMs: this.metadataTimeoutMs,
      idleTimeoutMs: this.idleTimeoutMs,
      torrents: this.client.torrents.length,
      startedAt: this.startedAt.toISOString(),
      pieceCache: this.getCacheStats()
    };
  }

  trackTorrent(torrent) {
    const metadataTimer = setTimeout(() => {
      const metadata = this.torrentMeta.get(torrent.infoHash);
      if (!metadata || torrent.ready) return;

      metadata.metadataTimedOut = true;
      console.warn(`[${timestamp()}] Metadata lookup timeout for torrent ${torrent.infoHash}`);
    }, this.metadataTimeoutMs);

    metadataTimer.unref?.();

    this.torrentMeta.set(torrent.infoHash, {
      addedAt: new Date(),
      lastAccessedAt: new Date(),
      metadataTimedOut: false,
      metadataTimer
    });
  }

  touchTorrent(infoHash) {
    const metadata = this.torrentMeta.get(infoHash);
    if (metadata) metadata.lastAccessedAt = new Date();
  }

  clearMetadataTimer(infoHash) {
    const metadata = this.torrentMeta.get(infoHash);
    if (metadata?.metadataTimer) {
      clearTimeout(metadata.metadataTimer);
      metadata.metadataTimer = null;
    }
  }

  async cleanupStaleTorrents() {
    const now = Date.now();
    const staleInfoHashes = [];

    for (const torrent of this.client.torrents) {
      const metadata = this.torrentMeta.get(torrent.infoHash);
      const lastAccessedAt = metadata?.lastAccessedAt?.getTime() || this.startedAt.getTime();
      if (now - lastAccessedAt > this.idleTimeoutMs) staleInfoHashes.push(torrent.infoHash);
    }

    await Promise.all(staleInfoHashes.map((infoHash) => this.removeTorrent(infoHash)));

    if (staleInfoHashes.length) {
      console.log(`[${timestamp()}] Removed stale torrents: ${staleInfoHashes.join(', ')}`);
    }

    return staleInfoHashes.length;
  }

  prioritizeMediaFiles(torrent) {
    const mediaFiles = torrent.files.filter((file) => MEDIA_EXTENSIONS.has(getExtension(file.name)));

    if (mediaFiles.length === 0) return;

    const primaryMediaFile = mediaFiles.reduce((largest, file) => (file.length > largest.length ? file : largest));

    for (const file of torrent.files) {
      if (typeof file.deselect === 'function') file.deselect();
    }

    if (typeof primaryMediaFile.select === 'function') primaryMediaFile.select();
  }

  prefetchPrimaryFile(torrent) {
    if (!torrent.ready || !torrent.files || torrent.files.length === 0) return;

    const mediaFiles = torrent.files.filter((file) => MEDIA_EXTENSIONS.has(getExtension(file.name)));
    if (mediaFiles.length === 0) return;

    const primaryFile = mediaFiles.reduce((largest, file) => (file.length > largest.length ? file : largest));
    const fileIndex = torrent.files.indexOf(primaryFile);

    // Cap the head prefetch at half the file so a single 10GB file can't
    // burn the entire 64MB LRU cache on its own, evicting other torrents.
    const headBudget = Math.min(this.prefetchHeadBytes, Math.floor(primaryFile.length / 2));
    const headEnd = Math.min(headBudget, primaryFile.length) - 1;
    if (headEnd >= 0) {
      this.prefetchRange(torrent.infoHash, primaryFile, fileIndex, 0, headEnd);
    }

    const tailStart = Math.max(primaryFile.length - this.prefetchTailBytes, headEnd + 1);
    if (tailStart < primaryFile.length) {
      this.prefetchRange(torrent.infoHash, primaryFile, fileIndex, tailStart, primaryFile.length - 1);
    }
  }

  prefetchRange(infoHash, file, fileIndex, start, end) {
    const cacheKey = `${infoHash}:${fileIndex}:${start}-${end}`;
    if (this.pieceCache.has(infoHash, fileIndex, start, end)) return;

    const stream = file.createReadStream({ start, end });
    const chunks = [];

    stream.on('data', (chunk) => {
      chunks.push(chunk);
    });

    stream.on('end', () => {
      const buffer = Buffer.concat(chunks);
      this.pieceCache.set(infoHash, fileIndex, start, end, buffer);
      console.log(`[${timestamp()}] Prefetched ${infoHash}:${fileIndex} [${start}-${end}] (${buffer.length} bytes)`);
    });

    stream.on('error', () => {
      // Silent fail — prefetch is best-effort
    });
  }

  readFromCache(infoHash, fileIndex, start, end) {
    return this.pieceCache.get(infoHash, fileIndex, start, end);
  }

  writeToCache(infoHash, fileIndex, start, end, buffer) {
    this.pieceCache.set(infoHash, fileIndex, start, end, buffer);
  }
}

const torrentManager = new TorrentManager();

export default torrentManager;
