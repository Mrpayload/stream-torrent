import React from 'react';

function formatBytesPerSecond(bytes) {
  if (!bytes) return '0 KB/s';
  const units = ['B/s', 'KB/s', 'MB/s'];
  let value = bytes;
  let unitIndex = 0;

  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }

  return `${value.toFixed(value >= 10 ? 0 : 1)} ${units[unitIndex]}`;
}

function formatEta(status) {
  if (!status?.downloadSpeed || !status.files?.length) return 'Unknown';
  const total = status.files.reduce((sum, file) => sum + file.length, 0);
  const remaining = Math.max(total - status.downloaded, 0);
  const seconds = Math.ceil(remaining / status.downloadSpeed);
  if (!Number.isFinite(seconds)) return 'Unknown';
  if (seconds < 60) return `${seconds}s`;
  if (seconds < 3600) return `${Math.ceil(seconds / 60)}m`;
  return `${Math.ceil(seconds / 3600)}h`;
}

// Inline SVGs for status indicators
const StatusIcon = () => (
  <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
    <path d="M21.21 15.89A10 10 0 1 1 8 2.83" />
    <path d="M22 12A10 10 0 0 0 12 2v10z" />
  </svg>
);

const PercentIcon = () => (
  <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
    <line x1="19" y1="5" x2="5" y2="19" />
    <circle cx="6.5" cy="6.5" r="2.5" />
    <circle cx="17.5" cy="17.5" r="2.5" />
  </svg>
);

const PeersIcon = () => (
  <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
    <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
    <circle cx="9" cy="7" r="4" />
    <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
    <path d="M16 3.13a4 4 0 0 1 0 7.75" />
  </svg>
);

const DownloadIcon = () => (
  <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
    <line x1="12" y1="5" x2="12" y2="19" />
    <polyline points="19 12 12 19 5 12" />
  </svg>
);

const UploadIcon = () => (
  <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
    <line x1="12" y1="19" x2="12" y2="5" />
    <polyline points="5 12 12 5 19 12" />
  </svg>
);

const ClockIcon = () => (
  <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
    <circle cx="12" cy="12" r="10" />
    <polyline points="12 6 12 12 16 14" />
  </svg>
);

export default function TorrentStatus({ status, activeView = 'status', hasResults = false, onActiveViewChange, resultsContent = null }) {
  const progress = Math.round((status?.progress || 0) * 1000) / 10;
  const hasNoPeers = status?.ready && status.peers === 0 && progress < 100;
  const showResults = hasResults && activeView === 'results';

  return (
    <section className="panel-section status-panel">
      <div className="status-panel-tabs" aria-label="Player side panel view">
        <button
          className={`status-panel-tab ${!showResults ? 'active' : ''}`}
          type="button"
          onClick={() => onActiveViewChange?.('status')}
        >
          <StatusIcon />
          <span>Status</span>
        </button>
        {hasResults ? (
          <button
            className={`status-panel-tab ${showResults ? 'active' : ''}`}
            type="button"
            onClick={() => onActiveViewChange?.('results')}
          >
            <span>Results</span>
          </button>
        ) : null}
      </div>
      {showResults ? resultsContent : (
        <>
          {status?.metadataTimedOut && (
            <p className="feedback error">Metadata lookup is taking longer than expected. Try a magnet with trackers or wait for DHT peers.</p>
          )}
          {hasNoPeers && (
            <p className="feedback loading">No peers yet. Playback will start when peers connect.</p>
          )}
          <div className="progress-track" aria-label="Torrent progress">
            <div style={{ width: `${Math.min(progress, 100)}%` }} />
          </div>
          <div className="stat-grid">
            <span>
              <PercentIcon />
              <span>Progress</span>
            </span>
            <strong>{progress}%</strong>

            <span>
              <PeersIcon />
              <span>Peers</span>
            </span>
            <strong>{status?.peers ?? 0}</strong>

            <span>
              <DownloadIcon />
              <span>Down</span>
            </span>
            <strong>{formatBytesPerSecond(status?.downloadSpeed)}</strong>

            <span>
              <UploadIcon />
              <span>Up</span>
            </span>
            <strong>{formatBytesPerSecond(status?.uploadSpeed)}</strong>

            <span>
              <ClockIcon />
              <span>ETA</span>
            </span>
            <strong>{formatEta(status)}</strong>
          </div>
        </>
      )}
    </section>
  );
}
