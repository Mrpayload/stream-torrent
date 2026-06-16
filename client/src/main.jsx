import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Link, Route, Routes, useLocation, useNavigate, useParams } from 'react-router-dom';
import FileSelector from './components/FileSelector.jsx';
import Player from './components/Player.jsx';
import ResultsList from './components/ResultsList.jsx';
import SearchBar from './components/SearchBar.jsx';
import TorrentStatus from './components/TorrentStatus.jsx';
import { useTorrent } from './hooks/useTorrent.js';
import './styles.css';

const LOGO_SRC = '/st-logo.png';

function SplashScreen() {
  return (
    <div className="splash-screen" aria-label="Stream Torrent loading">
      <div className="splash-backdrop" />
      <div className="splash-grid" />
      <div className="splash-orbit" aria-hidden="true">
        <span />
        <span />
        <span />
        <span />
      </div>
      <div className="splash-card">
        <div className="splash-logo-wrap">
          <img className="splash-logo" src={LOGO_SRC} alt="Stream Torrent" />
          <span className="splash-scan" aria-hidden="true" />
        </div>
        <p className="splash-kicker">Connecting to swarm</p>
        <h1>Stream Torrent</h1>
        <div className="splash-loader" aria-hidden="true">
          <span />
          <span />
          <span />
        </div>
        <p className="splash-status">Preparing realtime stream</p>
      </div>
    </div>
  );
}

function AppLayout() {
  const [showSplash, setShowSplash] = React.useState(true);

  React.useEffect(() => {
    const splashTimer = setTimeout(() => setShowSplash(false), 4000);
    return () => clearTimeout(splashTimer);
  }, []);

  return (
    <>
      {showSplash ? <SplashScreen /> : null}
      <div className="app-frame">
        <header className="site-header">
          <Link className="brand" to="/">
            <span className="brand-mark">
              <img src={LOGO_SRC} alt="" />
            </span>
            <span>Stream Torrent</span>
          </Link>
          <span className="local-pill">Local mode</span>
        </header>
        <Routes>
          <Route path="/" element={<SearchPage />} />
          <Route path="/torrent/:infoHash" element={<TorrentPage />} />
        </Routes>
      </div>
    </>
  );
}

function resultKey(result) {
  return `${result.source || ''}-${result.name || ''}-${(result.magnet || '').slice(0, 48)}`;
}

function sortResults(results) {
  return [...results].sort((left, right) => {
    if ((right.seeds || 0) !== (left.seeds || 0)) return (right.seeds || 0) - (left.seeds || 0);
    return String(left.source || '').localeCompare(String(right.source || ''), undefined, { sensitivity: 'base' });
  });
}

function mergeResults(existingResults, incomingResults) {
  const merged = new Map(existingResults.map((result) => [resultKey(result), result]));
  for (const result of incomingResults) {
    const key = resultKey(result);
    const existing = merged.get(key);
    if (!existing || (result.seeds || 0) > (existing.seeds || 0)) merged.set(key, result);
  }
  return sortResults([...merged.values()]);
}

function getSourceSummary(results) {
  const bySource = results.reduce((acc, result) => {
    acc[result.source] = (acc[result.source] || 0) + 1;
    return acc;
  }, {});
  return Object.keys(bySource).length
    ? ` (${Object.entries(bySource).map(([source, count]) => `${count} ${source}`).join(', ')})`
    : '';
}

function parseSizeToBytes(size) {
  if (typeof size !== 'string') return 0;
  const match = /([\d.]+)\s*([KMGT]?B)/i.exec(size);
  if (!match) return 0;
  const value = Number(match[1]);
  if (!Number.isFinite(value)) return 0;
  const unit = match[2].toUpperCase();
  const multipliers = { B: 1, KB: 1024, MB: 1024 ** 2, GB: 1024 ** 3, TB: 1024 ** 4 };
  return value * (multipliers[unit] || 0);
}

function getStreamReadyScore(result) {
  const source = String(result.source || '').toLowerCase();
  const providerScore = {
    tpbplus: 600,
    torrentsdb: 550,
    torrentio: 500,
    yts: 300,
    limetorrents: 120,
    torrentproject: 100
  }[source] || 0;

  const sizeBytes = parseSizeToBytes(result.size);
  const GB = 1024 ** 3;
  let sizePenalty = 0;
  if (sizeBytes >= 80 * GB) sizePenalty = -180;
  else if (sizeBytes >= 50 * GB) sizePenalty = -140;
  else if (sizeBytes >= 25 * GB) sizePenalty = -90;
  else if (sizeBytes >= 12 * GB) sizePenalty = -45;

  return providerScore + Math.min(result.seeds || 0, 250) + sizePenalty;
}

function getPlayerStreamReadyResults(selectedResult, results) {
  if (!selectedResult) return results;
  const byMagnet = new Map();
  const addResult = (result) => {
    if (!result?.magnet) return;
    const key = result.magnet.toLowerCase();
    if (!byMagnet.has(key)) byMagnet.set(key, result);
  };

  addResult(selectedResult);
  [...results]
    .sort((left, right) => getStreamReadyScore(right) - getStreamReadyScore(left) || (right.seeds || 0) - (left.seeds || 0))
    .slice(0, 7)
    .forEach(addResult);

  return [...byMagnet.values()];
}

function SearchPage() {
  const navigate = useNavigate();
  const [results, setResults] = React.useState([]);
  const [status, setStatus] = React.useState({ type: 'idle', message: 'Paste a magnet link or search public torrent indexes.' });
  const [resultsFetchState, setResultsFetchState] = React.useState('idle');
  const searchSourceRef = React.useRef(null);
  const searchIdRef = React.useRef(0);
  const streamedResultsRef = React.useRef([]);
  const completedProvidersRef = React.useRef(0);
  const expectedProvidersRef = React.useRef(0);

  React.useEffect(() => {
    return () => searchSourceRef.current?.close();
  }, []);

  async function startTorrent(magnetOrResult, relatedResults = []) {
    searchSourceRef.current?.close();
    setResultsFetchState('idle');
    const selectedResult = typeof magnetOrResult === 'string' ? null : magnetOrResult;
    const magnet = selectedResult?.magnet || magnetOrResult;
    setStatus({ type: 'loading', message: 'Starting torrent...' });
    const response = await fetch('/api/stream', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ magnet })
    });
    const body = await response.json();

    if (!response.ok) throw new Error(body.error || 'Could not start torrent');
    if (!body.infoHash) throw new Error('Torrent engine did not return an infoHash');
    const navigationState = selectedResult
      ? { result: selectedResult, results: getPlayerStreamReadyResults(selectedResult, relatedResults) }
      : undefined;
    navigate(`/torrent/${body.infoHash}`, navigationState ? { state: navigationState } : undefined);
  }

  function searchTorrents(query, mode) {
    const isImdbLookup = mode === 'imdb';
    const isName = mode === 'name';
    searchSourceRef.current?.close();
    const searchId = searchIdRef.current + 1;
    searchIdRef.current = searchId;
    streamedResultsRef.current = [];
    completedProvidersRef.current = 0;
    expectedProvidersRef.current = 0;
    setResults([]);
    setResultsFetchState('loading');
    setStatus({
      type: 'loading',
      message: isName
        ? `Searching "${query}" across torrent indexes and stream sources (via Cinemeta)...`
        : isImdbLookup
          ? `Looking up "${query}" across stream sources...`
          : `Searching for "${query}"...`
    });

    const source = new EventSource(`/api/search/stream?q=${encodeURIComponent(query)}&limit=16&_=${Date.now()}`);
    searchSourceRef.current = source;

    source.onmessage = (event) => {
      if (searchIdRef.current !== searchId) return;
      const body = JSON.parse(event.data);

      if (body.type === 'resolved' && body.resolvedId) {
        setStatus({ type: 'loading', message: `Resolved ${body.resolvedId}. Searching providers...` });
        return;
      }

      if (body.type === 'provider-results') {
        completedProvidersRef.current = body.completedProviders || completedProvidersRef.current;
        expectedProvidersRef.current = Math.max(expectedProvidersRef.current, body.expectedProviders || 0);
        streamedResultsRef.current = mergeResults(streamedResultsRef.current, body.results || []);
        setResults(streamedResultsRef.current);
        const remaining = Math.max(expectedProvidersRef.current - completedProvidersRef.current, 0);
        const count = streamedResultsRef.current.length;
        setStatus({
          type: 'loading',
          message: count
            ? `Showing ${count} result${count === 1 ? '' : 's'}. Latest: ${body.provider}. Searching ${remaining} more source${remaining === 1 ? '' : 's'}...`
            : `No ${body.provider} results yet. Searching ${remaining} more source${remaining === 1 ? '' : 's'}...`
        });
        return;
      }

      if (body.type === 'provider-error') {
        completedProvidersRef.current = body.completedProviders || completedProvidersRef.current;
        expectedProvidersRef.current = Math.max(expectedProvidersRef.current, body.expectedProviders || 0);
        return;
      }

      if (body.type === 'done') {
        source.close();
        if (searchSourceRef.current === source) searchSourceRef.current = null;
        const finalResults = body.results?.length ? body.results : streamedResultsRef.current;
        streamedResultsRef.current = finalResults;
        setResults(finalResults);
        setResultsFetchState('complete');
        const sourceSummary = getSourceSummary(finalResults);
        const resolvedId = body.diagnostics?.Cinemeta?.resolvedId;
        if (finalResults.length) {
          setStatus({
            type: 'success',
            message: `Found ${finalResults.length} result${finalResults.length === 1 ? '' : 's'}${isName && resolvedId ? ` for ${resolvedId}` : ''}${sourceSummary}.`
          });
        } else {
          setStatus({
            type: 'empty',
            message: isName
              ? `No Cinemeta match for "${query}". Try an IMDB ID like tt0133093.`
              : isImdbLookup
                ? 'No streams for that ID.'
                : 'No results found.'
          });
        }
      }

      if (body.type === 'fatal-error') {
        source.close();
        if (searchSourceRef.current === source) searchSourceRef.current = null;
        setResultsFetchState('idle');
        setStatus({ type: 'error', message: body.error || 'Search failed' });
      }
    };

    source.onerror = () => {
      if (searchIdRef.current !== searchId) return;
      source.close();
      if (searchSourceRef.current === source) searchSourceRef.current = null;
      setResultsFetchState('idle');
      setStatus({ type: 'error', message: 'Search stream disconnected.' });
    };
  }

  async function handleSubmit(value, mode) {
    try {
      const trimmed = value.trim();
      if (mode === 'magnet') {
        await startTorrent(trimmed);
        return;
      }

      await searchTorrents(trimmed, mode);
    } catch (error) {
      setStatus({ type: 'error', message: error.message });
    }
  }

  return (
    <main className="page-grid search-page">
      <section className="hero-panel">
        <p className="eyebrow">Realtime torrent streaming</p>
        <h1>Search, select, stream.</h1>
        <p>
          Built for local playback. Paste a magnet link directly or search providers, then start media playback as soon as pieces arrive.
        </p>
        <SearchBar onSubmit={handleSubmit} disabled={status.type === 'loading'} torrentioEnabled />
        <p className={`feedback ${status.type}`}>{status.message}</p>
      </section>
      <ResultsList results={results} onSelect={(result) => startTorrent(result, results)} loading={status.type === 'loading'} fetchState={resultsFetchState} />
    </main>
  );
}

function TorrentPage() {
  const { infoHash } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const { status, loading, error } = useTorrent(infoHash);
  const [selectedFileIndex, setSelectedFileIndex] = React.useState(null);
  const [sidePanelView, setSidePanelView] = React.useState('status');
  const [switchingResult, setSwitchingResult] = React.useState(null);

  const searchContext = React.useMemo(() => {
    const stateContext = location.state?.result ? location.state : null;
    if (stateContext) return stateContext;
    try {
      const storedContext = sessionStorage.getItem(`torrent-result:${infoHash}`);
      return storedContext ? JSON.parse(storedContext) : null;
    } catch {
      return null;
    }
  }, [infoHash, location.state]);

  React.useEffect(() => {
    if (!location.state?.result) return;
    try {
      sessionStorage.setItem(`torrent-result:${infoHash}`, JSON.stringify(location.state));
    } catch {
      // Session storage is only a refresh fallback; playback must not depend on it.
    }
  }, [infoHash, location.state]);

  React.useEffect(() => {
    setSelectedFileIndex(null);
    setSidePanelView('status');
    setSwitchingResult(null);
  }, [infoHash]);

  React.useEffect(() => {
    if (selectedFileIndex !== null || !status?.files?.length) return;
    const firstMediaFile = status.files.find((file) => file.isMedia);
    if (firstMediaFile) setSelectedFileIndex(firstMediaFile.index);
  }, [selectedFileIndex, status]);

  const selectedFile = status?.files?.find((file) => file.index === selectedFileIndex) || null;
  const relatedResults = Array.isArray(searchContext?.results) ? searchContext.results : [];
  const selectedResult = searchContext?.result || null;

  async function switchResult(result) {
    if (switchingResult) return;
    setSwitchingResult(result);
    try {
      const response = await fetch('/api/stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ magnet: result.magnet })
      });
      const body = await response.json();

      if (!response.ok) throw new Error(body.error || 'Could not start torrent');
      if (!body.infoHash) throw new Error('Torrent engine did not return an infoHash');
      navigate(`/torrent/${body.infoHash}`, { state: { result, results: relatedResults } });
    } catch {
      setSwitchingResult(null);
    }
  }

  const resultsContent = relatedResults.length ? (
    <div className="player-results-list">
      {switchingResult ? (
        <div className="results-switching-feedback">
          <span className="loading-dot-inline" aria-hidden="true" />
          <span>Switching to <strong>{switchingResult.source}</strong>...</span>
        </div>
      ) : null}
      {relatedResults.map((result) => {
        const sourceClass = result.source ? result.source.toLowerCase().replace(/[^a-z0-9]/g, '') : '';
        const isPlaying = selectedResult?.magnet === result.magnet;
        const isSwitching = switchingResult?.magnet === result.magnet;
        return (
          <button
            className={`player-result-row ${isPlaying ? 'playing' : ''}`}
            type="button"
            key={`${result.source}-${result.name}-${result.magnet.slice(0, 32)}`}
            onClick={() => switchResult(result)}
            disabled={isPlaying || !!switchingResult}
          >
            <span className={`source-badge ${sourceClass}`}>{result.source}</span>
            <span className="player-result-details">
              <span className="player-result-name" title={result.name}>{result.name}</span>
              <span className="player-result-meta">
                <span>{result.size || 'Unknown size'}</span>
                <span>•</span>
                <span>{result.seeds ?? 0} seeds</span>
              </span>
            </span>
            {isSwitching ? <span className="switching-indicator" aria-hidden="true" /> : null}
          </button>
        );
      })}
    </div>
  ) : null;

  return (
    <main className="page-grid player-page">
      <section className="player-card">
        <div className="player-header">
          <p className="eyebrow">Now streaming</p>
          <h1>{status?.name || 'Loading torrent metadata...'}</h1>
        </div>
        {error ? <p className="feedback error">{error}</p> : null}
        {loading && !status?.ready ? <p className="feedback loading">Waiting for metadata and peers...</p> : null}
        <Player infoHash={infoHash} file={selectedFile} />
      </section>
      <aside className="side-panel">
        <TorrentStatus
          status={status}
          activeView={sidePanelView}
          hasResults={relatedResults.length > 1}
          onActiveViewChange={setSidePanelView}
          resultsContent={resultsContent}
        />
        <FileSelector infoHash={infoHash} files={status?.files || []} selectedFileIndex={selectedFileIndex} onSelect={setSelectedFileIndex} />
      </aside>
    </main>
  );
}

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <BrowserRouter>
      <AppLayout />
    </BrowserRouter>
  </React.StrictMode>
);
