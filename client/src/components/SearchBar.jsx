import React from 'react';

const IMDB_PATTERN = /(^|\s)(tt\d{6,}|kitsu:\d+)/i;
const ALPHANUMERIC_PATTERN = /[\p{L}\p{N}]/u;

function detectMode(value, torrentioEnabled) {
  const trimmed = value.trim();
  if (!trimmed) return 'empty';
  if (trimmed.startsWith('magnet:?')) return 'magnet';
  if (IMDB_PATTERN.test(trimmed)) return 'imdb';
  if (torrentioEnabled && ALPHANUMERIC_PATTERN.test(trimmed)) return 'name';
  return 'search';
}

function buttonLabel(mode) {
  switch (mode) {
    case 'magnet': return 'Stream Magnet';
    case 'imdb': return 'Lookup IMDb';
    case 'name': return 'Search Torrentio';
    case 'search': return 'Search';
    default: return 'Search';
  }
}

function placeholderFor(mode) {
  if (mode === 'imdb') return 'IMDB ID detected — press Lookup to query Torrentio';
  if (mode === 'name') return 'Type a movie or show name — will look up on Torrentio (e.g. The Matrix)';
  return 'Search movies/audio, paste magnet link, or enter IMDb ID...';
}

// Inline SVG components
const SearchIcon = () => (
  <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
    <circle cx="11" cy="11" r="8"></circle>
    <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
  </svg>
);

const MagnetIcon = () => (
  <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
    <path d="m11 8-5 5a4 4 0 0 0 0 5.66 4 4 0 0 0 5.66 0l5-5a4.5 4.5 0 0 0 0-6.36 4.5 4.5 0 0 0-6.36 0L5.64 12" />
  </svg>
);

const MovieIcon = () => (
  <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
    <rect x="2" y="5" width="20" height="14" rx="2"/>
    <line x1="6" y1="5" x2="6" y2="19"/>
    <line x1="18" y1="5" x2="18" y2="19"/>
  </svg>
);

export default function SearchBar({ onSubmit, disabled, torrentioEnabled = false }) {
  const [value, setValue] = React.useState('');
  const mode = detectMode(value, torrentioEnabled);

  function handleSubmit(event) {
    event.preventDefault();
    const trimmed = value.trim();
    if (!trimmed) return;
    onSubmit(trimmed, mode);
  }

  return (
    <div className="search-form-wrapper">
      <form className="search-form" onSubmit={handleSubmit}>
        <input
          aria-label="Search torrents or paste magnet link"
          placeholder={placeholderFor(mode)}
          value={value}
          disabled={disabled}
          onChange={(event) => setValue(event.target.value)}
        />
        <button type="submit" disabled={disabled || mode === 'empty'}>
          <SearchIcon />
          <span>{buttonLabel(mode)}</span>
        </button>
      </form>
      
      {mode !== 'empty' && (
        <div className={`search-badge-indicator ${mode}`}>
          {mode === 'magnet' && (
            <>
              <MagnetIcon />
              <span>Magnet Link Detected</span>
            </>
          )}
          {mode === 'imdb' && (
            <>
              <MovieIcon />
              <span>IMDb ID Detected</span>
            </>
          )}
          {mode === 'name' && (
            <>
              <MovieIcon />
              <span>Torrentio Name Search</span>
            </>
          )}
          {mode === 'search' && (
            <>
              <SearchIcon />
              <span>Text Search Query</span>
            </>
          )}
        </div>
      )}
    </div>
  );
}
