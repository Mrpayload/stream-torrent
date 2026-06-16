import React from 'react';

// Inline SVG Icons
const SeedIcon = () => (
  <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
    <path d="m17 11-5-5-5 5" />
    <path d="M12 18V6" />
  </svg>
);

const StreamPlayIcon = () => (
  <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
    <polygon points="6 3 20 12 6 21 6 3" />
  </svg>
);

function parseSizeToBytes(size) {
  if (typeof size !== 'string') return 0;
  const match = /([\d.]+)\s*([KMGT]?B)/i.exec(size);
  if (!match) return 0;

  const value = Number(match[1]);
  if (!Number.isFinite(value)) return 0;

  const unit = match[2].toUpperCase();
  const multipliers = {
    B: 1,
    KB: 1024,
    MB: 1024 ** 2,
    GB: 1024 ** 3,
    TB: 1024 ** 4
  };

  return value * (multipliers[unit] || 0);
}

function compareText(left, right) {
  return String(left || '').localeCompare(String(right || ''), undefined, { sensitivity: 'base' });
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

export default function ResultsList({ results, onSelect, loading = false, fetchState = 'idle' }) {
  const [sortMode, setSortMode] = React.useState('seeds-desc');
  const [sourceFilter, setSourceFilter] = React.useState('all');
  const [streamReadyOnly, setStreamReadyOnly] = React.useState(false);

  const sourceOptions = React.useMemo(() => {
    return [...new Set(results.map((result) => result.source).filter(Boolean))].sort(compareText);
  }, [results]);

  React.useEffect(() => {
    if (sourceFilter === 'all') return;
    if (!sourceOptions.includes(sourceFilter)) setSourceFilter('all');
  }, [sourceFilter, sourceOptions]);

  React.useEffect(() => {
    if (!results.length) setStreamReadyOnly(false);
  }, [results.length]);

  const visibleResults = React.useMemo(() => {
    const streamReadyResults = streamReadyOnly
      ? [...results]
        .sort((left, right) => getStreamReadyScore(right) - getStreamReadyScore(left) || (right.seeds || 0) - (left.seeds || 0))
        .slice(0, 7)
      : results;

    const filtered = sourceFilter === 'all'
      ? [...streamReadyResults]
      : streamReadyResults.filter((result) => result.source === sourceFilter);

    filtered.sort((left, right) => {
      switch (sortMode) {
        case 'seeds-asc':
          return (left.seeds || 0) - (right.seeds || 0);
        case 'name-asc':
          return compareText(left.name, right.name);
        case 'size-desc':
          return parseSizeToBytes(right.size) - parseSizeToBytes(left.size);
        case 'size-asc':
          return parseSizeToBytes(left.size) - parseSizeToBytes(right.size);
        case 'source-asc':
          return compareText(left.source, right.source) || compareText(left.name, right.name);
        case 'seeds-desc':
        default:
          return (right.seeds || 0) - (left.seeds || 0);
      }
    });

    return filtered;
  }, [results, sortMode, sourceFilter, streamReadyOnly]);

  if (!results.length) {
    return (
      <section className="results-panel empty-state">
        <h2>Results</h2>
        {loading ? (
          <div className="results-loading">
            <div className="loading-dots" aria-hidden="true">
              <span />
              <span />
              <span />
            </div>
            <p>Searching providers...</p>
          </div>
        ) : (
          <p>Search results will appear here. Try "test" or "sintel" for a known legal sample.</p>
        )}
      </section>
    );
  }

  return (
    <section className="results-panel">
      <h2>
        <span>Results</span>
        <span className="results-heading-actions">
          <small style={{ fontSize: '0.9rem', color: 'var(--text-secondary)', fontWeight: 500 }}>
            {streamReadyOnly
              ? `${visibleResults.length} stream ready shown`
              : visibleResults.length === results.length
                ? `${results.length} items found`
                : `${visibleResults.length} of ${results.length} shown`}
          </small>
          <button className={`stream-ready-toggle ${streamReadyOnly ? 'active' : ''}`} type="button" onClick={() => setStreamReadyOnly((value) => !value)}>
            {streamReadyOnly ? 'Show All' : 'Stream Ready'}
          </button>
        </span>
      </h2>
      {fetchState === 'loading' ? (
        <div className="results-fetch-banner loading">
          <span className="loading-dot-inline" aria-hidden="true" />
          <span>Loading results...</span>
        </div>
      ) : null}
      {fetchState === 'complete' ? (
        <div className="results-fetch-banner complete">
          <span>All results fetched</span>
        </div>
      ) : null}
      <div className="results-toolbar" aria-label="Sort and filter results">
        <label className="results-control">
          <span>Sort by</span>
          <select value={sortMode} onChange={(event) => setSortMode(event.target.value)}>
            <option value="seeds-desc">Seeds: high to low</option>
            <option value="seeds-asc">Seeds: low to high</option>
            <option value="name-asc">Name: A to Z</option>
            <option value="size-desc">Size: large to small</option>
            <option value="size-asc">Size: small to large</option>
            <option value="source-asc">Source</option>
          </select>
        </label>
        <label className="results-control">
          <span>Filter</span>
          <select value={sourceFilter} onChange={(event) => setSourceFilter(event.target.value)}>
            <option value="all">All sources</option>
            {sourceOptions.map((source) => (
              <option key={source} value={source}>{source}</option>
            ))}
          </select>
        </label>
      </div>
      <div className="results-list">
        {visibleResults.map((result) => {
          const sourceClass = result.source ? result.source.toLowerCase().replace(/[^a-z0-9]/g, '') : '';
          return (
            <article className="result-card" key={`${result.source}-${result.name}-${result.magnet.slice(0, 32)}`}>
              <div style={{ flex: 1, marginRight: '1rem', minWidth: 0 }}>
                <span className={`source-badge ${sourceClass}`}>{result.source}</span>
                <h3 title={result.name}>{result.name}</h3>
                <div className="result-meta-row">
                  <span>{result.size}</span>
                  {result.category && (
                    <>
                      <span>•</span>
                      <span style={{ textTransform: 'capitalize' }}>{result.category}</span>
                    </>
                  )}
                </div>
              </div>
              <div className="result-actions">
                <div className="seed-count">
                  <SeedIcon />
                  <span>{result.seeds} seeds</span>
                </div>
                <button type="button" onClick={() => onSelect(result)}>
                  <StreamPlayIcon />
                  <span>Stream</span>
                </button>
              </div>
            </article>
          );
        })}
        {!visibleResults.length ? (
          <div className="results-no-match">
            <p>No results match this filter.</p>
            <button type="button" onClick={() => setSourceFilter('all')}>Show all sources</button>
          </div>
        ) : null}
      </div>
    </section>
  );
}
