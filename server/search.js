import TorrentSearchApi from 'torrent-search-api';

const REQUESTED_PROVIDERS = [
  'Limetorrents', 'TorrentProject', 'Yts'
];
const LOCAL_PROVIDER = 'PublicDomain';
const STREAMING_PROVIDER = 'Torrentio';
const PIRATEBAY_PLUS_PROVIDER = 'TPBplus';
const TORRENTSDB_PROVIDER = 'TorrentsDB';
const TPB_PORN_PROVIDER = 'TPBPorn';
const DEFAULT_CATEGORY = 'All';
const DEFAULT_LIMIT = 30;
const DEFAULT_PROVIDER_LIMIT = 8;
const SEARCH_TIMEOUT_MS = 15_000;
const MAGNET_TIMEOUT_MS = 8_000;
const TORRENTIO_TIMEOUT_MS = 20_000;
const PIRATEBAY_PLUS_TIMEOUT_MS = 20_000;
const TORRENTSDB_TIMEOUT_MS = 20_000;
const TPB_PORN_TIMEOUT_MS = 20_000;
const CINEMETA_TIMEOUT_MS = 8_000;
const CINEMETA_BASE_URL = 'https://v3-cinemeta.strem.io';

const IMDB_LOOKUP_PATTERN = /(tt\d{6,}(?::\d+:\d+)?|kitsu:\d+)/i;
const INFO_HASH_PATTERN = /^[a-fA-F0-9]{40}$/;
const ALLOWED_TORRENTIO_TYPES = new Set(['movie', 'series', 'anime', 'other']);
const STREAM_ID_PROVIDERS = new Set([STREAMING_PROVIDER, PIRATEBAY_PLUS_PROVIDER, TORRENTSDB_PROVIDER]);
const SOURCE_PRIORITY = { Torrentio: 0, TPBplus: 1, TorrentsDB: 2, TPBPorn: 3, Limetorrents: 4, Yts: 5, TorrentProject: 6, PublicDomain: 7 };

function resolveTorrentioBaseUrl() {
  const raw = (process.env.TORRENTIO_BASE_URL || 'https://torrentio.strem.fun').replace(/\/$/, '');
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      throw new Error(`Unsupported TORRENTIO_BASE_URL protocol: ${parsed.protocol}`);
    }
    return parsed.toString().replace(/\/$/, '');
  } catch (error) {
    console.warn(`Invalid TORRENTIO_BASE_URL, falling back to default: ${error.message}`);
    return 'https://torrentio.strem.fun';
  }
}

const TORRENTIO_BASE_URL = resolveTorrentioBaseUrl();

function resolvePirateBayPlusBaseUrl() {
  const raw = (process.env.PIRATEBAY_PLUS_BASE_URL || 'https://thepiratebay-plus.strem.fun').replace(/\/$/, '');
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      throw new Error(`Unsupported PIRATEBAY_PLUS_BASE_URL protocol: ${parsed.protocol}`);
    }
    return parsed.toString().replace(/\/$/, '');
  } catch (error) {
    console.warn(`Invalid PIRATEBAY_PLUS_BASE_URL, falling back to default: ${error.message}`);
    return 'https://thepiratebay-plus.strem.fun';
  }
}

const PIRATEBAY_PLUS_BASE_URL = resolvePirateBayPlusBaseUrl();

function resolveTorrentsDbBaseUrl() {
  const raw = (process.env.TORRENTSDB_BASE_URL || 'https://torrentsdb.com').replace(/\/$/, '');
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      throw new Error(`Unsupported TORRENTSDB_BASE_URL protocol: ${parsed.protocol}`);
    }
    return parsed.toString().replace(/\/$/, '');
  } catch (error) {
    console.warn(`Invalid TORRENTSDB_BASE_URL, falling back to default: ${error.message}`);
    return 'https://torrentsdb.com';
  }
}

const TORRENTSDB_BASE_URL = resolveTorrentsDbBaseUrl();

function resolveTpbPornBaseUrl() {
  const raw = (process.env.TPB_PORN_BASE_URL || 'https://stremio-tpb-porn.sliplane.app').replace(/\/$/, '');
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      throw new Error(`Unsupported TPB_PORN_BASE_URL protocol: ${parsed.protocol}`);
    }
    return parsed.toString().replace(/\/$/, '');
  } catch (error) {
    console.warn(`Invalid TPB_PORN_BASE_URL, falling back to default: ${error.message}`);
    return 'https://stremio-tpb-porn.sliplane.app';
  }
}

const TPB_PORN_BASE_URL = resolveTpbPornBaseUrl();

const PUBLIC_DOMAIN_RESULTS = [
  {
    name: 'Sintel - Blender Open Movie',
    seeds: 4,
    size: '123 MB',
    magnet:
      'magnet:?xt=urn:btih:08ada5a7a6183aae1e09d831df6748d566095a10&dn=Sintel&tr=udp%3A%2F%2Ftracker.openbittorrent.com%3A80%2Fannounce&tr=udp%3A%2F%2Ftracker.opentrackr.org%3A1337%2Fannounce&tr=udp%3A%2F%2Ftracker.internetwarriors.net%3A1337%2Fannounce',
    source: LOCAL_PROVIDER,
    category: 'Movies',
    keywords: ['sintel', 'blender', 'open movie', 'test', 'public domain']
  }
];

let initialized = false;

const providerDiagnostics = new Map();

function resetDiagnostics() {
  providerDiagnostics.clear();
  for (const name of REQUESTED_PROVIDERS) {
    providerDiagnostics.set(name, {
      name,
      active: false,
      lastSearchedAt: null,
      totalSearches: 0,
      totalResults: 0,
      totalMagnetFailures: 0,
      totalErrors: 0,
      totalTimeouts: 0,
      lastError: null,
      lastResultCount: 0,
      status: 'uninitialized'
    });
  }
  providerDiagnostics.set(LOCAL_PROVIDER, {
    name: LOCAL_PROVIDER,
    active: true,
    lastSearchedAt: null,
    totalSearches: 0,
    totalResults: 0,
    totalMagnetFailures: 0,
    totalErrors: 0,
    totalTimeouts: 0,
    lastError: null,
    lastResultCount: 0,
    status: 'active'
  });
  providerDiagnostics.set(STREAMING_PROVIDER, {
    name: STREAMING_PROVIDER,
    active: true,
    lastSearchedAt: null,
    totalSearches: 0,
    totalResults: 0,
    totalMagnetFailures: 0,
    totalErrors: 0,
    totalTimeouts: 0,
    lastError: null,
    lastResultCount: 0,
    status: 'active'
  });
  providerDiagnostics.set(PIRATEBAY_PLUS_PROVIDER, {
    name: PIRATEBAY_PLUS_PROVIDER,
    active: true,
    lastSearchedAt: null,
    totalSearches: 0,
    totalResults: 0,
    totalMagnetFailures: 0,
    totalErrors: 0,
    totalTimeouts: 0,
    lastError: null,
    lastResultCount: 0,
    status: 'active'
  });
  providerDiagnostics.set(TORRENTSDB_PROVIDER, {
    name: TORRENTSDB_PROVIDER,
    active: true,
    lastSearchedAt: null,
    totalSearches: 0,
    totalResults: 0,
    totalMagnetFailures: 0,
    totalErrors: 0,
    totalTimeouts: 0,
    lastError: null,
    lastResultCount: 0,
    status: 'active'
  });
  providerDiagnostics.set(TPB_PORN_PROVIDER, {
    name: TPB_PORN_PROVIDER,
    active: true,
    lastSearchedAt: null,
    totalSearches: 0,
    totalResults: 0,
    totalMagnetFailures: 0,
    totalErrors: 0,
    totalTimeouts: 0,
    lastError: null,
    lastResultCount: 0,
    status: 'active'
  });
}

function updateDiagnostics(providerName, update) {
  const existing = providerDiagnostics.get(providerName);
  if (!existing) return;
  Object.assign(existing, update);
}

function logProviderEvent(providerName, event, details) {
  const ts = new Date().toISOString();
  const msg = `[${ts}] Provider "${providerName}": ${event}${details ? ' — ' + details : ''}`;
  console.log(msg);
}

function withTimeout(promise, ms, message) {
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      setTimeout(() => reject(new Error(message)), ms);
    })
  ]);
}

function createHttpError(statusCode, message) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

function createCinemetaNotFoundError(query) {
  return createHttpError(404, `No Cinemeta match for "${query}". Try an IMDB ID like tt0133093 or a more specific title.`);
}

function extractIdFromQuery(query) {
  if (typeof query !== 'string') return null;
  const match = IMDB_LOOKUP_PATTERN.exec(query);
  return match ? match[1] : null;
}

function resolveTorrentioType(id, requestedType) {
  if (requestedType && ALLOWED_TORRENTIO_TYPES.has(requestedType)) return requestedType;
  return inferTorrentioType(id);
}

function initCinemetaDiagnostics() {
  return {
    name: 'Cinemeta',
    active: true,
    lastSearchedAt: null,
    totalSearches: 0,
    totalResults: 0,
    totalErrors: 0,
    totalTimeouts: 0,
    lastError: null,
    lastResultCount: 0,
    status: 'active'
  };
}

let CINEMETA_DIAG = initCinemetaDiagnostics();

function logCinemetaEvent(event, details) {
  logProviderEvent('Cinemeta', event, details);
}

function updateCinemetaDiagnostics(update) {
  Object.assign(CINEMETA_DIAG, update);
}

function normalizeCinemetaId(value) {
  if (typeof value !== 'string') return null;
  const match = IMDB_LOOKUP_PATTERN.exec(value);
  return match ? match[1] : null;
}

async function queryCinemetaForType(query, type) {
  const url = `${CINEMETA_BASE_URL}/catalog/${type}/top/search=${encodeURIComponent(query)}.json`;
  const startTime = Date.now();
  const response = await withTimeout(
    fetch(url, { headers: { Accept: 'application/json' } }),
    CINEMETA_TIMEOUT_MS,
    `Timed out while querying Cinemeta (${type})`
  );    if (!response.ok) {
      const err = new Error(`Cinemeta (${type}) responded with HTTP ${response.status}`);
      if (response.status >= 500) err.statusCode = 502;
      else if (response.status >= 400) err.statusCode = response.status;
      else err.statusCode = 502;
      throw err;
    }
  const body = await response.json();
  const metas = Array.isArray(body?.metas) ? body.metas : [];
  for (const meta of metas) {
    const id = normalizeCinemetaId(meta?.id) || normalizeCinemetaId(meta?.imdb_id);
    if (id) {
      logCinemetaEvent('search', `type=${type} resolved=${id} metas=${metas.length} ms=${Date.now() - startTime}`);
      return { id, type, meta };
    }
  }
  return null;
}

async function resolveCinemetaId(query) {
  const startTime = Date.now();
  updateCinemetaDiagnostics({ totalSearches: CINEMETA_DIAG.totalSearches + 1 });
  const probeTypes = ['movie', 'series', 'anime'];
  const hardFailures = [];
  for (const type of probeTypes) {
    try {
      const result = await queryCinemetaForType(query, type);
      if (result) {
        updateCinemetaDiagnostics({
          totalResults: CINEMETA_DIAG.totalResults + 1,
          lastResultCount: 1,
          lastSearchedAt: new Date().toISOString(),
          status: 'ok',
          lastError: null
        });
        return result;
      }
    } catch (error) {
      const isTimeout = error.message && error.message.includes('Timed out');
      const isClientError = error.statusCode && error.statusCode >= 400 && error.statusCode < 500;
      updateCinemetaDiagnostics({
        totalErrors: CINEMETA_DIAG.totalErrors + 1,
        lastError: error.message || String(error),
        lastResultCount: 0,
        lastSearchedAt: new Date().toISOString(),
        status: isTimeout ? 'timeout' : 'error'
      });
      logCinemetaEvent(isTimeout ? 'timeout' : 'error', `type=${type} error=\"${error.message}\" ms=${Date.now() - startTime}`);
      if (isClientError) {
        throw error;
      }
      hardFailures.push({ type, error });
    }
  }
  if (hardFailures.length === probeTypes.length) {
    const last = hardFailures[hardFailures.length - 1];
    throw last.error;
  }
  updateCinemetaDiagnostics({
    lastResultCount: 0,
    lastSearchedAt: new Date().toISOString(),
    status: 'empty',
    lastError: null
  });
  logCinemetaEvent('search', `query=\"${query}\" no matches ms=${Date.now() - startTime}`);
  return null;
}

function inferTorrentioType(id) {
  if (!id) return 'movie';
  if (/^tt\d{6,}:\d+:\d+$/i.test(id)) return 'series';
  if (id.toLowerCase().startsWith('kitsu:')) return 'anime';
  return 'movie';
}

function parseStreamTitle(rawTitle) {
  if (typeof rawTitle !== 'string') {
    return { label: '', seeds: 0, size: 'Unknown', source: '' };
  }

  const lines = rawTitle.split(/\r?\n/);
  const label = (lines[0] || '').trim();

  const seedsMatch = /[\u{1F464}]\s*(\d+)/u.exec(rawTitle);
  const seeds = seedsMatch ? Number(seedsMatch[1]) : 0;

  const sizeMatch = /[\u{1F4BE}]\s*([\d.]+\s*[KMGT]?B)/iu.exec(rawTitle);
  const size = sizeMatch ? sizeMatch[1].trim() : 'Unknown';

  const sourceMatch = /\u2699\ufe0f\s*([^\n]+)/u.exec(rawTitle);
  const source = sourceMatch ? sourceMatch[1].trim() : '';

  return { label, seeds, size, source };
}

function buildMagnetFromInfoHash(infoHash, filename = '', sources = []) {
  if (!infoHash || !INFO_HASH_PATTERN.test(infoHash)) return null;

  const trackers = [];
  const seen = new Set();
  const addTracker = (url) => {
    if (!url || seen.has(url)) return;
    seen.add(url);
    trackers.push(url);
  };

  for (const raw of sources) {
    if (typeof raw !== 'string') continue;
    const url = raw.startsWith('tracker:') ? raw.slice('tracker:'.length) : raw;
    try {
      const parsed = new URL(url);
      if (parsed.protocol === 'udp:' || parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        addTracker(url);
      }
    } catch {
      // ignore unparseable entries
    }
  }

  const fallbackTrackers = [
    'udp://tracker.opentrackr.org:1337/announce',
    'udp://tracker.openbittorrent.com:6969/announce',
    'udp://open.stealth.si:80/announce'
  ];
  for (const tracker of fallbackTrackers) addTracker(tracker);

  const params = [`xt=urn:btih:${infoHash}`];
  if (filename) params.push(`dn=${encodeURIComponent(filename)}`);
  for (const tracker of trackers) params.push(`tr=${encodeURIComponent(tracker)}`);

  return `magnet:?${params.join('&')}`;
}

function buildTorrentioMagnet(stream) {
  return buildMagnetFromInfoHash(stream?.infoHash, stream?.behaviorHints?.filename || '', stream?.sources || []);
}

function inferTorrentioCategory(type) {
  if (type === 'series') return 'TV';
  if (type === 'anime') return 'Anime';
  if (type === 'other') return 'Other';
  return 'Movies';
}

function normalizeProviderName(providerName) {
  if (!providerName) return '';
  const lower = providerName.toLowerCase();

  if (lower === 'piratebay' || lower === 'thepiratebay' || lower === 'tpb') return 'ThePirateBay';
  if (lower === 'yts') return 'Yts';
  if (lower === 'eztv') return 'Eztv';
  if (lower === 'rarbg' || lower === 'rar.bg') return 'Rarbg';
  if (lower === 'limetorrents' || lower === 'lime') return 'Limetorrents';
  if (lower === '1337x' || lower === '1337') return '1337x';
  if (lower === 'kickass' || lower === 'kickasstorrents' || lower === 'kat') return 'KickassTorrents';
  if (lower === 'torrentproject' || lower === 'tp') return 'TorrentProject';
  if (lower === 'torrentz2' || lower === 'torrentz') return 'Torrentz2';
  if (lower === 'torrent9' || lower === 't9') return 'Torrent9';
  if (lower === 'publicdomain' || lower === 'public-domain') return LOCAL_PROVIDER;
  if (lower === 'torrentio' || lower === 'torrentio.strem.fun') return STREAMING_PROVIDER;
  if (lower === 'torrentsdb' || lower === 'torrents-db' || lower === 'tdb' || lower === 'torrentsdb.com') return TORRENTSDB_PROVIDER;
  if (
    lower === 'tpbplus' ||
    lower === 'tpb+' ||
    lower === 'piratebayplus' ||
    lower === 'thepiratebayplus' ||
    lower === 'thepiratebay+' ||
    lower === 'thepiratebay-plus.strem.fun'
  ) return PIRATEBAY_PLUS_PROVIDER;
  if (
    lower === 'tpbporn' ||
    lower === 'tpb-porn' ||
    lower === 'tpb 4k porn' ||
    lower === 'stremio-tpb-porn' ||
    lower === 'stremio-tpb-porn.sliplane.app'
  ) return TPB_PORN_PROVIDER;

  return providerName;
}

function getNumericValue(...values) {
  for (const value of values) {
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    if (typeof value === 'string') {
      const parsed = Number(value.replace(/,/g, '').trim());
      if (Number.isFinite(parsed)) return parsed;
    }
  }

  return 0;
}

function getProviderName(result, fallback) {
  return result.provider || result.providerName || result.source || fallback;
}

function getResultName(result) {
  return result.title || result.name || result.torrent || 'Untitled torrent';
}

function getResultCategory(result) {
  return result.category || result.type || DEFAULT_CATEGORY;
}

function dedupeKey(result) {
  return getResultName(result)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

async function getMagnet(result) {
  if (typeof result.magnet === 'string' && result.magnet.startsWith('magnet:?')) return result.magnet;
  if (typeof result.magnetLink === 'string' && result.magnetLink.startsWith('magnet:?')) return result.magnetLink;

  // For Yts results with hash, construct magnet link directly
  if (result.provider === 'Yts' && result.hash) {
    const encodedTitle = encodeURIComponent(result.title || 'YTS Torrent');
    return `magnet:?xt=urn:btih:${result.hash}&dn=${encodedTitle}&tr=udp://tracker.opentrackr.org:1337/announce&tr=udp://tracker.openbittorrent.com:80/announce&tr=udp://tracker.internetwarriors.net:1337/announce`;
  }

  try {
    return await withTimeout(
      TorrentSearchApi.getMagnet(result),
      MAGNET_TIMEOUT_MS,
      'Timed out while resolving magnet link'
    );
  } catch {
    return null;
  }
}

async function searchTorrentio(id, type, limit) {
  const providerName = STREAMING_PROVIDER;
  const diag = providerDiagnostics.get(providerName);
  const startTime = Date.now();
  const url = `${TORRENTIO_BASE_URL}/stream/${type}/${id}.json`;

  try {
    const response = await withTimeout(
      fetch(url, { headers: { Accept: 'application/json' } }),
      TORRENTIO_TIMEOUT_MS,
      `Timed out while querying ${providerName}`
    );
    if (!response.ok) {
      const err = new Error(`Torrentio responded with HTTP ${response.status}`);
      if (response.status >= 500) err.statusCode = 502;
      else if (response.status >= 400) err.statusCode = response.status;
      else err.statusCode = 502;
      throw err;
    }
    const body = await response.json();
    const streams = Array.isArray(body?.streams) ? body.streams : [];
    const category = inferTorrentioCategory(type);
    const results = [];

    let magnetFailures = 0;
    for (const stream of streams) {
      const magnet = buildTorrentioMagnet(stream);
      if (!magnet) {
        if (stream?.infoHash) magnetFailures += 1;
        continue;
      }
      const { label, seeds, size } = parseStreamTitle(stream.title);
      const filename = stream.behaviorHints?.filename || label || stream.name || 'Torrentio stream';

      results.push({
        name: filename,
        seeds,
        size,
        magnet,
        source: providerName,
        category
      });

      if (results.length >= limit) break;
    }

    if (diag && magnetFailures > 0) {
      diag.totalMagnetFailures += magnetFailures;
    }

    if (diag) {
      diag.totalSearches += 1;
      diag.totalResults += results.length;
      diag.lastResultCount = results.length;
      diag.lastSearchedAt = new Date().toISOString();
      diag.status = results.length > 0 ? 'ok' : 'empty';
      diag.lastError = null;
    }
    logProviderEvent(providerName, 'search', `id=${id} type=${type} results=${results.length} ms=${Date.now() - startTime}`);
    return results;
  } catch (error) {
    const isTimeout = error.message && error.message.includes('Timed out');
    if (diag) {
      diag.totalSearches += 1;
      diag.lastResultCount = 0;
      diag.lastSearchedAt = new Date().toISOString();
      diag.lastError = error.message || String(error);
      if (isTimeout) {
        diag.totalTimeouts += 1;
        diag.status = 'timeout';
      } else {
        diag.totalErrors += 1;
        diag.status = 'error';
      }
    }
    logProviderEvent(providerName, isTimeout ? 'timeout' : 'error', `id=${id} error=\"${error.message}\" ms=${Date.now() - startTime}`);
    throw error;
  }
}

async function searchPirateBayPlus(id, type, limit) {
  const providerName = PIRATEBAY_PLUS_PROVIDER;
  const diag = providerDiagnostics.get(providerName);
  const startTime = Date.now();
  const normalizedType = type === 'series' ? 'series' : 'movie';
  const url = `${PIRATEBAY_PLUS_BASE_URL}/stream/${normalizedType}/${id}.json`;

  try {
    if (!id || !id.toLowerCase().startsWith('tt')) {
      return [];
    }

    const response = await withTimeout(
      fetch(url, { headers: { Accept: 'application/json' } }),
      PIRATEBAY_PLUS_TIMEOUT_MS,
      `Timed out while querying ${providerName}`
    );
    if (!response.ok) {
      const err = new Error(`${providerName} responded with HTTP ${response.status}`);
      if (response.status >= 500) err.statusCode = 502;
      else if (response.status >= 400) err.statusCode = response.status;
      else err.statusCode = 502;
      throw err;
    }

    const body = await response.json();
    const streams = Array.isArray(body?.streams) ? body.streams : [];
    const category = normalizedType === 'series' ? 'TV' : 'Movies';
    const results = [];

    let magnetFailures = 0;
    for (const stream of streams) {
      const { label, seeds, size } = parseStreamTitle(stream.title);
      const filename = label || stream.name || 'TPBplus stream';
      const magnet = buildMagnetFromInfoHash(stream.infoHash, filename);
      if (!magnet) {
        if (stream?.infoHash) magnetFailures += 1;
        continue;
      }

      results.push({
        name: filename,
        seeds,
        size,
        magnet,
        source: providerName,
        category
      });

      if (results.length >= limit) break;
    }

    if (diag && magnetFailures > 0) {
      diag.totalMagnetFailures += magnetFailures;
    }

    if (diag) {
      diag.totalSearches += 1;
      diag.totalResults += results.length;
      diag.lastResultCount = results.length;
      diag.lastSearchedAt = new Date().toISOString();
      diag.status = results.length > 0 ? 'ok' : 'empty';
      diag.lastError = null;
    }
    logProviderEvent(providerName, 'search', `id=${id} type=${normalizedType} results=${results.length} ms=${Date.now() - startTime}`);
    return results;
  } catch (error) {
    const isTimeout = error.message && error.message.includes('Timed out');
    if (diag) {
      diag.totalSearches += 1;
      diag.lastResultCount = 0;
      diag.lastSearchedAt = new Date().toISOString();
      diag.lastError = error.message || String(error);
      if (isTimeout) {
        diag.totalTimeouts += 1;
        diag.status = 'timeout';
      } else {
        diag.totalErrors += 1;
        diag.status = 'error';
      }
    }
    logProviderEvent(providerName, isTimeout ? 'timeout' : 'error', `id=${id} error="${error.message}" ms=${Date.now() - startTime}`);
    throw error;
  }
}

async function searchTorrentsDb(id, type, limit) {
  const providerName = TORRENTSDB_PROVIDER;
  const diag = providerDiagnostics.get(providerName);
  const startTime = Date.now();
  const normalizedType = type === 'series' || /^tt\d{6,}:\d+:\d+$/i.test(id) ? 'series' : 'movie';
  const url = `${TORRENTSDB_BASE_URL}/stream/${normalizedType}/${id}.json`;

  try {
    if (!id || (!id.toLowerCase().startsWith('tt') && !id.toLowerCase().startsWith('kitsu:'))) {
      return [];
    }

    const response = await withTimeout(
      fetch(url, { headers: { Accept: 'application/json' } }),
      TORRENTSDB_TIMEOUT_MS,
      `Timed out while querying ${providerName}`
    );
    if (!response.ok) {
      const err = new Error(`${providerName} responded with HTTP ${response.status}`);
      if (response.status >= 500) err.statusCode = 502;
      else if (response.status >= 400) err.statusCode = response.status;
      else err.statusCode = 502;
      throw err;
    }

    const body = await response.json();
    const streams = Array.isArray(body?.streams) ? body.streams : [];
    const category = normalizedType === 'series' ? 'TV' : 'Movies';
    const results = [];

    let magnetFailures = 0;
    for (const stream of streams) {
      const { label, seeds, size, source } = parseStreamTitle(stream.title);
      const filename = stream.behaviorHints?.filename || label || stream.name || 'TorrentsDB stream';
      const magnet = buildMagnetFromInfoHash(stream.infoHash, filename, stream.sources || []);
      if (!magnet) {
        if (stream?.infoHash) magnetFailures += 1;
        continue;
      }

      results.push({
        name: filename,
        seeds,
        size,
        magnet,
        source: providerName,
        category: source || category
      });

      if (results.length >= limit) break;
    }

    if (diag && magnetFailures > 0) {
      diag.totalMagnetFailures += magnetFailures;
    }

    if (diag) {
      diag.totalSearches += 1;
      diag.totalResults += results.length;
      diag.lastResultCount = results.length;
      diag.lastSearchedAt = new Date().toISOString();
      diag.status = results.length > 0 ? 'ok' : 'empty';
      diag.lastError = null;
    }
    logProviderEvent(providerName, 'search', `id=${id} type=${normalizedType} results=${results.length} ms=${Date.now() - startTime}`);
    return results;
  } catch (error) {
    const isTimeout = error.message && error.message.includes('Timed out');
    if (diag) {
      diag.totalSearches += 1;
      diag.lastResultCount = 0;
      diag.lastSearchedAt = new Date().toISOString();
      diag.lastError = error.message || String(error);
      if (isTimeout) {
        diag.totalTimeouts += 1;
        diag.status = 'timeout';
      } else {
        diag.totalErrors += 1;
        diag.status = 'error';
      }
    }
    logProviderEvent(providerName, isTimeout ? 'timeout' : 'error', `id=${id} error="${error.message}" ms=${Date.now() - startTime}`);
    throw error;
  }
}

async function searchTpbPorn(query, limit) {
  const providerName = TPB_PORN_PROVIDER;
  const diag = providerDiagnostics.get(providerName);
  const startTime = Date.now();

  try {
    if (!query?.trim()) return [];

    const searchUrl = `${TPB_PORN_BASE_URL}/catalog/Porn/xxx_top/search=${encodeURIComponent(query.trim())}.json`;
    const searchResponse = await withTimeout(
      fetch(searchUrl, { headers: { Accept: 'application/json' } }),
      TPB_PORN_TIMEOUT_MS,
      `Timed out while querying ${providerName} catalog`
    );
    if (!searchResponse.ok) {
      const err = new Error(`${providerName} catalog responded with HTTP ${searchResponse.status}`);
      if (searchResponse.status >= 500) err.statusCode = 502;
      else if (searchResponse.status >= 400) err.statusCode = searchResponse.status;
      else err.statusCode = 502;
      throw err;
    }

    const searchBody = await searchResponse.json();
    const metas = Array.isArray(searchBody?.metas) ? searchBody.metas : [];
    if (metas.length === 0) {
      if (diag) {
        diag.totalSearches += 1;
        diag.totalResults += 0;
        diag.lastResultCount = 0;
        diag.lastSearchedAt = new Date().toISOString();
        diag.status = 'empty';
        diag.lastError = null;
      }
      logProviderEvent(providerName, 'search', `query="${query}" results=0 ms=${Date.now() - startTime}`);
      return [];
    }

    const results = [];
    let magnetFailures = 0;

    for (const meta of metas) {
      if (results.length >= limit) break;
      if (!meta.id) continue;

      try {
        const streamUrl = `${TPB_PORN_BASE_URL}/stream/Porn/${encodeURIComponent(meta.id)}.json`;
        const streamResponse = await withTimeout(
          fetch(streamUrl, { headers: { Accept: 'application/json' } }),
          TPB_PORN_TIMEOUT_MS,
          `Timed out while querying ${providerName} stream`
        );
        if (!streamResponse.ok) continue;

        const streamBody = await streamResponse.json();
        const streams = Array.isArray(streamBody?.streams) ? streamBody.streams : [];

        for (const stream of streams) {
          if (results.length >= limit) break;

          const filename = stream.behaviorHints?.filename || meta.name || stream.name || 'TPBPorn stream';
          const magnet = buildMagnetFromInfoHash(stream.infoHash, filename, stream.sources || []);
          if (!magnet) {
            if (stream?.infoHash) magnetFailures += 1;
            continue;
          }

          const description = stream.description || '';
          const sizeMatch = /([\d.]+\s*[KMGT]?iB)/i.exec(description);
          const size = sizeMatch ? sizeMatch[1] : 'Unknown';
          const seedsMatch = /(\d+)\s*seeds?/i.exec(description);
          const seeds = seedsMatch ? Number(seedsMatch[1]) : 0;

          results.push({
            name: filename,
            seeds,
            size,
            magnet,
            source: providerName,
            category: 'Porn'
          });
        }
      } catch {
        // skip individual stream failures
      }
    }

    if (diag && magnetFailures > 0) {
      diag.totalMagnetFailures += magnetFailures;
    }

    if (diag) {
      diag.totalSearches += 1;
      diag.totalResults += results.length;
      diag.lastResultCount = results.length;
      diag.lastSearchedAt = new Date().toISOString();
      diag.status = results.length > 0 ? 'ok' : 'empty';
      diag.lastError = null;
    }
    logProviderEvent(providerName, 'search', `query="${query}" results=${results.length} ms=${Date.now() - startTime}`);
    return results;
  } catch (error) {
    const isTimeout = error.message && error.message.includes('Timed out');
    if (diag) {
      diag.totalSearches += 1;
      diag.lastResultCount = 0;
      diag.lastSearchedAt = new Date().toISOString();
      diag.lastError = error.message || String(error);
      if (isTimeout) {
        diag.totalTimeouts += 1;
        diag.status = 'timeout';
      } else {
        diag.totalErrors += 1;
        diag.status = 'error';
      }
    }
    logProviderEvent(providerName, isTimeout ? 'timeout' : 'error', `query="${query}" error="${error.message}" ms=${Date.now() - startTime}`);
    throw error;
  }
}

async function searchYtsDirect(query, limit) {
  const providerName = 'Yts';
  const diag = providerDiagnostics.get(providerName);
  const startTime = Date.now();

  try {
    const response = await fetch(`https://yts.am/api/v2/list_movies.json?query_term=${encodeURIComponent(query)}&limit=${limit}`);
    const data = await response.json();

    if (data.status !== 'ok' || !data.data.movies) {
      if (diag) {
        diag.totalSearches += 1;
        diag.totalResults += 0;
        diag.lastResultCount = 0;
        diag.lastSearchedAt = new Date().toISOString();
        diag.status = 'empty';
        diag.lastError = null;
      }
      logProviderEvent(providerName, 'search', `query="${query}" results=0 ms=${Date.now() - startTime}`);
      return [];
    }

    const results = [];
    for (const movie of data.data.movies) {
      if (!movie.torrents) continue;
      for (const torrent of movie.torrents) {
        const hash = torrent.hash;
        if (!hash) continue;

        const encodedTitle = encodeURIComponent(`${movie.title} (${torrent.quality} ${torrent.type})`);
        const magnet = `magnet:?xt=urn:btih:${hash}&dn=${encodedTitle}&tr=udp://tracker.opentrackr.org:1337/announce&tr=udp://tracker.openbittorrent.com:80/announce&tr=udp://tracker.internetwarriors.net:1337/announce`;

        results.push({
          name: `${movie.title} (${torrent.quality} ${torrent.type})`,
          seeds: 0,
          size: torrent.size || 'Unknown',
          magnet,
          source: providerName,
          category: 'Movies'
        });
      }
    }

    if (diag) {
      diag.totalSearches += 1;
      diag.totalResults += results.length;
      diag.lastResultCount = results.length;
      diag.lastSearchedAt = new Date().toISOString();
      diag.status = results.length > 0 ? 'ok' : 'empty';
      diag.lastError = null;
    }

    logProviderEvent(providerName, 'search', `query="${query}" results=${results.length} ms=${Date.now() - startTime}`);
    return results;
  } catch (error) {
    if (diag) {
      diag.totalSearches += 1;
      diag.lastResultCount = 0;
      diag.lastSearchedAt = new Date().toISOString();
      diag.lastError = error.message || String(error);
      diag.totalErrors += 1;
      diag.status = 'error';
    }
    logProviderEvent(providerName, 'error', `query="${query}" error="${error.message}" ms=${Date.now() - startTime}`);
    return [];
  }
}

async function normalizeResult(result, fallbackProvider) {
  const magnet = await getMagnet(result);
  if (typeof magnet !== 'string' || !magnet.startsWith('magnet:?')) return null;

  return {
    name: getResultName(result),
    seeds: getNumericValue(result.seeds, result.seeders, result.seed),
    size: result.size || result.length || 'Unknown',
    magnet,
    source: getProviderName(result, fallbackProvider),
    category: getResultCategory(result)
  };
}

function initializeSearchProviders() {
  if (initialized) return;

  resetDiagnostics();
  TorrentSearchApi.disableAllProviders();

  const PROVIDER_PATCHES = {
    Yts: { baseUrl: 'https://yts.am' }
  };

  for (const providerName of REQUESTED_PROVIDERS) {
    try {
      TorrentSearchApi.enableProvider(providerName);

      const patch = PROVIDER_PATCHES[providerName];
      if (patch) {
        TorrentSearchApi.overrideConfig(providerName, patch);
        logProviderEvent(providerName, 'patched', `config override applied: ${JSON.stringify(patch)}`);
      }

      updateDiagnostics(providerName, { active: true, status: 'enabled' });
      logProviderEvent(providerName, 'enabled');
    } catch (error) {
      updateDiagnostics(providerName, { active: false, status: 'enable_failed', lastError: error.message });
      console.warn(`Could not enable torrent provider ${providerName}: ${error.message}`);
    }
  }

  initialized = true;
}

function getActiveProviderNames() {
  initializeSearchProviders();
  return [...TorrentSearchApi.getActiveProviders().map((provider) => provider.name), LOCAL_PROVIDER, STREAMING_PROVIDER, PIRATEBAY_PLUS_PROVIDER, TORRENTSDB_PROVIDER, TPB_PORN_PROVIDER];
}

function getProviders() {
  initializeSearchProviders();
  const activeNames = new Set(getActiveProviderNames());

  const scrapedProviders = TorrentSearchApi.getProviders()
    .filter((provider) => REQUESTED_PROVIDERS.includes(provider.name))
    .map((provider) => {
      const diag = providerDiagnostics.get(provider.name) || {};
      return {
        name: provider.name,
        public: provider.public,
        active: activeNames.has(provider.name),
        categories: provider.categories || [],
        diagnostics: {
          status: diag.status || 'unknown',
          totalSearches: diag.totalSearches || 0,
          totalResults: diag.totalResults || 0,
          totalErrors: diag.totalErrors || 0,
          totalTimeouts: diag.totalTimeouts || 0,
          totalMagnetFailures: diag.totalMagnetFailures || 0,
          lastError: diag.lastError || null,
          lastSearchedAt: diag.lastSearchedAt || null,
          lastResultCount: diag.lastResultCount || 0
        }
      };
    });

  const localDiag = providerDiagnostics.get(LOCAL_PROVIDER) || {};
  const torrentioDiag = providerDiagnostics.get(STREAMING_PROVIDER) || {};
  const pirateBayPlusDiag = providerDiagnostics.get(PIRATEBAY_PLUS_PROVIDER) || {};
  const torrentsDbDiag = providerDiagnostics.get(TORRENTSDB_PROVIDER) || {};
  const tpbPornDiag = providerDiagnostics.get(TPB_PORN_PROVIDER) || {};
  return [
    ...scrapedProviders,
    {
      name: LOCAL_PROVIDER,
      public: true,
      active: true,
      categories: ['All', 'Movies'],
      diagnostics: {
        status: localDiag.status || 'active',
        totalSearches: localDiag.totalSearches || 0,
        totalResults: localDiag.totalResults || 0,
        totalErrors: 0,
        totalTimeouts: 0,
        totalMagnetFailures: 0,
        lastError: null,
        lastSearchedAt: localDiag.lastSearchedAt || null,
        lastResultCount: localDiag.lastResultCount || 0
      }
    },
    {
      name: STREAMING_PROVIDER,
      public: true,
      active: true,
      categories: ['Movies', 'TV', 'Anime'],
      idPrefixes: ['tt', 'kitsu:'],
      diagnostics: {
        status: torrentioDiag.status || 'active',
        totalSearches: torrentioDiag.totalSearches || 0,
        totalResults: torrentioDiag.totalResults || 0,
        totalErrors: torrentioDiag.totalErrors || 0,
        totalTimeouts: torrentioDiag.totalTimeouts || 0,
        totalMagnetFailures: torrentioDiag.totalMagnetFailures || 0,
        lastError: torrentioDiag.lastError || null,
        lastSearchedAt: torrentioDiag.lastSearchedAt || null,
        lastResultCount: torrentioDiag.lastResultCount || 0
      }
    },
    {
      name: PIRATEBAY_PLUS_PROVIDER,
      public: true,
      active: true,
      categories: ['Movies', 'TV'],
      idPrefixes: ['tt'],
      diagnostics: {
        status: pirateBayPlusDiag.status || 'active',
        totalSearches: pirateBayPlusDiag.totalSearches || 0,
        totalResults: pirateBayPlusDiag.totalResults || 0,
        totalErrors: pirateBayPlusDiag.totalErrors || 0,
        totalTimeouts: pirateBayPlusDiag.totalTimeouts || 0,
        totalMagnetFailures: pirateBayPlusDiag.totalMagnetFailures || 0,
        lastError: pirateBayPlusDiag.lastError || null,
        lastSearchedAt: pirateBayPlusDiag.lastSearchedAt || null,
        lastResultCount: pirateBayPlusDiag.lastResultCount || 0
      }
    },
    {
      name: TORRENTSDB_PROVIDER,
      public: true,
      active: true,
      categories: ['Movies', 'TV'],
      idPrefixes: ['tt', 'kitsu:'],
      diagnostics: {
        status: torrentsDbDiag.status || 'active',
        totalSearches: torrentsDbDiag.totalSearches || 0,
        totalResults: torrentsDbDiag.totalResults || 0,
        totalErrors: torrentsDbDiag.totalErrors || 0,
        totalTimeouts: torrentsDbDiag.totalTimeouts || 0,
        totalMagnetFailures: torrentsDbDiag.totalMagnetFailures || 0,
        lastError: torrentsDbDiag.lastError || null,
        lastSearchedAt: torrentsDbDiag.lastSearchedAt || null,
        lastResultCount: torrentsDbDiag.lastResultCount || 0
      }
    },
    {
      name: TPB_PORN_PROVIDER,
      public: true,
      active: true,
      categories: ['Porn'],
      idPrefixes: ['jstrm:', 'pt:', 'hs:'],
      diagnostics: {
        status: tpbPornDiag.status || 'active',
        totalSearches: tpbPornDiag.totalSearches || 0,
        totalResults: tpbPornDiag.totalResults || 0,
        totalErrors: tpbPornDiag.totalErrors || 0,
        totalTimeouts: tpbPornDiag.totalTimeouts || 0,
        totalMagnetFailures: tpbPornDiag.totalMagnetFailures || 0,
        lastError: tpbPornDiag.lastError || null,
        lastSearchedAt: tpbPornDiag.lastSearchedAt || null,
        lastResultCount: tpbPornDiag.lastResultCount || 0
      }
    }
  ];
}

function searchPublicDomain(query) {
  const searchText = query.toLowerCase();
  const diag = providerDiagnostics.get(LOCAL_PROVIDER);
  const results = PUBLIC_DOMAIN_RESULTS.filter((result) => {
    return result.keywords.some((keyword) => keyword.includes(searchText) || searchText.includes(keyword));
  }).map(({ keywords: _keywords, ...result }) => result);

  if (diag) {
    diag.totalSearches += 1;
    diag.totalResults += results.length;
    diag.lastResultCount = results.length;
    diag.lastSearchedAt = new Date().toISOString();
    diag.status = 'active';
  }
  logProviderEvent(LOCAL_PROVIDER, 'search', `query="${query}" results=${results.length}`);

  return results;
}

async function searchProvider(providerName, query, limit) {
  const diag = providerDiagnostics.get(providerName);
  const startTime = Date.now();

  try {
    const rawResults = await withTimeout(
      TorrentSearchApi.search([providerName], query, DEFAULT_CATEGORY, limit),
      SEARCH_TIMEOUT_MS,
      `Timed out while searching ${providerName}`
    );

    const normalized = await Promise.all(rawResults.map((result) => normalizeResult(result, providerName)));
    const results = normalized.filter(Boolean);
    const magnetFailures = rawResults.length - results.length;

    if (diag) {
      diag.totalSearches += 1;
      diag.totalResults += results.length;
      diag.totalMagnetFailures += magnetFailures;
      diag.lastResultCount = results.length;
      diag.lastSearchedAt = new Date().toISOString();
      diag.status = results.length > 0 ? 'ok' : 'empty';
      diag.lastError = null;
    }

    logProviderEvent(providerName, 'search', `query="${query}" results=${results.length} raw=${rawResults.length} magnet_failures=${magnetFailures} ms=${Date.now() - startTime}`);

    return results;
  } catch (error) {
    const isTimeout = error.message && error.message.includes('Timed out');

    if (diag) {
      diag.totalSearches += 1;
      diag.lastResultCount = 0;
      diag.lastSearchedAt = new Date().toISOString();
      diag.lastError = error.message || String(error);
      if (isTimeout) {
        diag.totalTimeouts += 1;
        diag.status = 'timeout';
      } else {
        diag.totalErrors += 1;
        diag.status = 'error';
      }
    }

    logProviderEvent(providerName, isTimeout ? 'timeout' : 'error', `query="${query}" error="${error.message}" ms=${Date.now() - startTime}`);

    throw error;
  }
}

function sortSearchResults(results) {
  return [...results].sort((left, right) => {
    if (right.seeds !== left.seeds) return right.seeds - left.seeds;
    const leftPriority = SOURCE_PRIORITY[left.source] ?? 99;
    const rightPriority = SOURCE_PRIORITY[right.source] ?? 99;
    return leftPriority - rightPriority;
  });
}

function getProviderPlan({ normalizedProvider, detectedId, resolvedTorrentioId }) {
  if (normalizedProvider === STREAMING_PROVIDER) return [STREAMING_PROVIDER];
  if (normalizedProvider === PIRATEBAY_PLUS_PROVIDER) return [PIRATEBAY_PLUS_PROVIDER];
  if (normalizedProvider === TORRENTSDB_PROVIDER) return [TORRENTSDB_PROVIDER];
  if (normalizedProvider === TPB_PORN_PROVIDER) return [TPB_PORN_PROVIDER];
  if (normalizedProvider) {
    const activeProviders = getActiveProviderNames();
    if (!activeProviders.includes(normalizedProvider)) {
      throw new Error(`Provider is not active: ${normalizedProvider}`);
    }
    return [normalizedProvider];
  }
  if (detectedId) {
    return detectedId.toLowerCase().startsWith('tt')
      ? [STREAMING_PROVIDER, PIRATEBAY_PLUS_PROVIDER, TORRENTSDB_PROVIDER]
      : [STREAMING_PROVIDER];
  }
  if (resolvedTorrentioId) return getActiveProviderNames();
  return getActiveProviderNames().filter((name) => !STREAM_ID_PROVIDERS.has(name));
}

function getRawQueryProviders(normalizedProvider, detectedId) {
  if (normalizedProvider) return STREAM_ID_PROVIDERS.has(normalizedProvider) ? [] : [normalizedProvider];
  if (detectedId) return [];
  return getActiveProviderNames().filter((name) => !STREAM_ID_PROVIDERS.has(name));
}

function getResolvedIdProviders(normalizedProvider, detectedId, resolvedTorrentioId) {
  if (!resolvedTorrentioId) return [];
  if (normalizedProvider) return STREAM_ID_PROVIDERS.has(normalizedProvider) ? [normalizedProvider] : [];
  if (detectedId) {
    return detectedId.toLowerCase().startsWith('tt')
      ? [STREAMING_PROVIDER, PIRATEBAY_PLUS_PROVIDER, TORRENTSDB_PROVIDER]
      : [STREAMING_PROVIDER];
  }
  return [STREAMING_PROVIDER, PIRATEBAY_PLUS_PROVIDER, TORRENTSDB_PROVIDER];
}

function buildSearchDiagnostics(providers, settledResults, { includeCinemeta, resolvedTorrentioId, cinemetaResolvedType }) {
  const diagnostics = {};
  for (const [i, providerName] of providers.entries()) {
    const settled = settledResults[i];
    const diag = providerDiagnostics.get(providerName) || {};
    diagnostics[providerName] = {
      status: diag.status || 'unknown',
      resultCount: diag.lastResultCount || 0,
      error: settled?.status === 'rejected' ? (settled.reason?.message || String(settled.reason)) : null,
      totalSearches: diag.totalSearches || 0,
      totalResults: diag.totalResults || 0,
      totalErrors: diag.totalErrors || 0,
      totalTimeouts: diag.totalTimeouts || 0,
      totalMagnetFailures: diag.totalMagnetFailures || 0
    };
  }

  if (includeCinemeta) {
    diagnostics.Cinemeta = {
      status: CINEMETA_DIAG.status,
      resultCount: CINEMETA_DIAG.lastResultCount,
      error: CINEMETA_DIAG.lastError,
      totalSearches: CINEMETA_DIAG.totalSearches,
      totalResults: CINEMETA_DIAG.totalResults,
      totalErrors: CINEMETA_DIAG.totalErrors,
      totalTimeouts: CINEMETA_DIAG.totalTimeouts,
      resolvedId: resolvedTorrentioId,
      resolvedType: cinemetaResolvedType
    };
  }

  return diagnostics;
}

function dispatchProviderSearch(providerName, { query, resolvedTorrentioId, type, cinemetaResolvedType, providerLimit }) {
  if (providerName === LOCAL_PROVIDER) return Promise.resolve(searchPublicDomain(query));
  if (providerName === 'Yts') return searchYtsDirect(query, providerLimit);
  if (providerName === STREAMING_PROVIDER) {
    return searchTorrentio(resolvedTorrentioId, resolveTorrentioType(resolvedTorrentioId, type || cinemetaResolvedType), providerLimit);
  }
  if (providerName === PIRATEBAY_PLUS_PROVIDER) {
    return searchPirateBayPlus(resolvedTorrentioId, type || cinemetaResolvedType, providerLimit);
  }
  if (providerName === TORRENTSDB_PROVIDER) {
    return searchTorrentsDb(resolvedTorrentioId, type || cinemetaResolvedType, providerLimit);
  }
  if (providerName === TPB_PORN_PROVIDER) return searchTpbPorn(query, providerLimit);
  return searchProvider(providerName, query, providerLimit);
}

async function searchTorrents({ query, provider, limit = DEFAULT_LIMIT, type }) {
  initializeSearchProviders();

  const normalizedProvider = provider ? normalizeProviderName(provider) : '';
  const explicitTorrentio = normalizedProvider === STREAMING_PROVIDER;
  const explicitPirateBayPlus = normalizedProvider === PIRATEBAY_PLUS_PROVIDER;
  const explicitTorrentsDb = normalizedProvider === TORRENTSDB_PROVIDER;
  const explicitTpbPorn = normalizedProvider === TPB_PORN_PROVIDER;
  const explicitStreamLookup = explicitTorrentio || explicitPirateBayPlus || explicitTorrentsDb;
  const detectedId = extractIdFromQuery(query);

  if (explicitStreamLookup && !detectedId && !query?.trim()) {
    throw createHttpError(400, `${normalizedProvider} lookups require an IMDB ID (tt1234567) or a movie/show name.`);
  }

  let resolvedTorrentioId = detectedId;
  let cinemetaResolvedType = null;

  const freeTextSearch = !normalizedProvider && !detectedId && query?.trim();
  if (explicitStreamLookup && !detectedId) {
    try {
      const resolution = await resolveCinemetaId(query.trim());
      if (!resolution) {
        throw createCinemetaNotFoundError(query.trim());
      }
      resolvedTorrentioId = resolution.id;
      cinemetaResolvedType = resolution.type;
    } catch (error) {
      if (error.statusCode) {
        throw error;
      }
      throw createHttpError(502, `Cinemeta is unreachable: ${error.message}`);
    }
  } else if (freeTextSearch) {
    try {
      const resolution = await resolveCinemetaId(query.trim());
      if (resolution) {
        resolvedTorrentioId = resolution.id;
        cinemetaResolvedType = resolution.type;
      }
    } catch (error) {
      console.warn(`Cinemeta resolution skipped for free-text search: ${error.message}`);
    }
  }

  const providers = getProviderPlan({ normalizedProvider, detectedId, resolvedTorrentioId });

  const providerLimit = Math.max(DEFAULT_PROVIDER_LIMIT, Math.ceil(limit / Math.max(providers.length, 1)));

  const settledResults = await Promise.allSettled(
    providers.map((providerName) => dispatchProviderSearch(providerName, { query, resolvedTorrentioId, type, cinemetaResolvedType, providerLimit }))
  );

  const byName = new Map();

  for (const result of settledResults) {
    if (result.status !== 'fulfilled') continue;

    for (const torrent of result.value) {
      const key = dedupeKey(torrent);
      const existing = byName.get(key);
      if (!existing || torrent.seeds > existing.seeds) byName.set(key, torrent);
    }
  }

  console.log(`[searchTorrents] After dedup: ${byName.size} unique results`);
  const sourceCounts = {};
  for (const [, t] of byName) { sourceCounts[t.source] = (sourceCounts[t.source] || 0) + 1; }
  console.log('[searchTorrents] By source:', JSON.stringify(sourceCounts));

  const diagnostics = buildSearchDiagnostics(providers, settledResults, {
    includeCinemeta: explicitStreamLookup || cinemetaResolvedType,
    resolvedTorrentioId,
    cinemetaResolvedType
  });

  return {
    results: sortSearchResults([...byName.values()]).slice(0, limit),
    diagnostics
  };
}

async function searchTorrentsStream({ query, provider, limit = DEFAULT_LIMIT, type, onEvent, isClosed = () => false }) {
  initializeSearchProviders();

  const normalizedProvider = provider ? normalizeProviderName(provider) : '';
  const explicitTorrentio = normalizedProvider === STREAMING_PROVIDER;
  const explicitPirateBayPlus = normalizedProvider === PIRATEBAY_PLUS_PROVIDER;
  const explicitTorrentsDb = normalizedProvider === TORRENTSDB_PROVIDER;
  const explicitStreamLookup = explicitTorrentio || explicitPirateBayPlus || explicitTorrentsDb;
  const detectedId = extractIdFromQuery(query);

  if (normalizedProvider && !getActiveProviderNames().includes(normalizedProvider)) {
    throw new Error(`Provider is not active: ${normalizedProvider}`);
  }
  if (explicitStreamLookup && !detectedId && !query?.trim()) {
    throw createHttpError(400, `${normalizedProvider} lookups require an IMDB ID (tt1234567) or a movie/show name.`);
  }

  let resolvedTorrentioId = detectedId;
  let cinemetaResolvedType = null;
  const rawProviders = getRawQueryProviders(normalizedProvider, detectedId);
  const needsCinemeta = (explicitStreamLookup && !detectedId) || (!normalizedProvider && !detectedId && query?.trim());
  const possibleResolvedCount = normalizedProvider
    ? (STREAM_ID_PROVIDERS.has(normalizedProvider) ? 1 : 0)
    : (detectedId ? getResolvedIdProviders(normalizedProvider, detectedId, detectedId).length : 3);
  const providerLimit = Math.max(DEFAULT_PROVIDER_LIMIT, Math.ceil(limit / Math.max(rawProviders.length + possibleResolvedCount, 1)));
  const byName = new Map();
  const settledByProvider = new Map();
  const completedProviders = new Set();
  const allProviders = new Set(rawProviders);

  const emit = (payload) => {
    if (!isClosed()) onEvent(payload);
  };

  const runProvider = async (providerName) => {
    allProviders.add(providerName);
    if (isClosed()) return [];
    try {
      const results = await dispatchProviderSearch(providerName, { query, resolvedTorrentioId, type, cinemetaResolvedType, providerLimit });
      settledByProvider.set(providerName, { status: 'fulfilled', value: results });
      completedProviders.add(providerName);
      for (const torrent of results) {
        const key = dedupeKey(torrent);
        const existing = byName.get(key);
        if (!existing || torrent.seeds > existing.seeds) byName.set(key, torrent);
      }
      emit({
        type: 'provider-results',
        provider: providerName,
        resultCount: results.length,
        completedProviders: completedProviders.size,
        expectedProviders: allProviders.size,
        results: sortSearchResults(results)
      });
      return results;
    } catch (error) {
      settledByProvider.set(providerName, { status: 'rejected', reason: error });
      completedProviders.add(providerName);
      emit({
        type: 'provider-error',
        provider: providerName,
        error: error.message || String(error),
        completedProviders: completedProviders.size,
        expectedProviders: allProviders.size
      });
      return [];
    }
  };

  emit({ type: 'start', query, rawProviders, resolvingCinemeta: needsCinemeta });

  const rawTasks = rawProviders.map((providerName) => runProvider(providerName));
  let resolvedProviders = [];
  let resolutionFailed = null;

  if (needsCinemeta) {
    try {
      const resolution = await resolveCinemetaId(query.trim());
      if (!resolution && explicitStreamLookup) throw createCinemetaNotFoundError(query.trim());
      if (resolution) {
        resolvedTorrentioId = resolution.id;
        cinemetaResolvedType = resolution.type;
      }
      emit({ type: 'resolved', query, resolvedId: resolvedTorrentioId, resolvedType: cinemetaResolvedType });
    } catch (error) {
      resolutionFailed = error;
      emit({ type: explicitStreamLookup ? 'fatal-error' : 'provider-error', provider: 'Cinemeta', error: error.message || String(error) });
      if (explicitStreamLookup) throw error;
    }
  } else {
    emit({ type: 'resolved', query, resolvedId: resolvedTorrentioId, resolvedType: cinemetaResolvedType });
  }

  if (resolvedTorrentioId && !resolutionFailed) {
    resolvedProviders = getResolvedIdProviders(normalizedProvider, detectedId, resolvedTorrentioId);
  }

  for (const providerName of resolvedProviders) allProviders.add(providerName);
  const resolvedTasks = resolvedProviders.map((providerName) => runProvider(providerName));

  await Promise.allSettled([...rawTasks, ...resolvedTasks]);

  const finalProviders = [...allProviders];
  const finalResults = sortSearchResults([...byName.values()]).slice(0, limit);
  const diagnostics = buildSearchDiagnostics(
    finalProviders,
    finalProviders.map((providerName) => settledByProvider.get(providerName) || { status: 'fulfilled', value: [] }),
    { includeCinemeta: needsCinemeta || Boolean(cinemetaResolvedType), resolvedTorrentioId, cinemetaResolvedType }
  );

  emit({
    type: 'done',
    resultCount: finalResults.length,
    completedProviders: completedProviders.size,
    expectedProviders: finalProviders.length,
    diagnostics,
    results: finalResults
  });

  return { results: finalResults, diagnostics };
}

export { getProviders, initializeSearchProviders, searchTorrents, searchTorrentsStream };
