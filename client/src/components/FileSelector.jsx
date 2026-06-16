import React from 'react';

const VIDEO_EXTENSIONS = new Set(['mp4', 'm4v', 'webm', 'mkv', 'avi', 'mov']);
const AUDIO_EXTENSIONS = new Set(['mp3', 'm4a', 'aac', 'ogg', 'opus', 'flac', 'wav']);

function formatBytes(bytes) {
  if (!bytes) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let value = bytes;
  let unitIndex = 0;

  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }

  return `${value.toFixed(value >= 10 || unitIndex === 0 ? 0 : 1)} ${units[unitIndex]}`;
}

function getFileType(file) {
  const extension = file.name.split('.').pop()?.toLowerCase();
  if (VIDEO_EXTENSIONS.has(extension)) return 'video';
  if (AUDIO_EXTENSIONS.has(extension)) return 'audio';
  return 'other';
}

function labelForType(type) {
  if (type === 'video') return 'Video';
  if (type === 'audio') return 'Audio';
  return 'Other Files';
}

// Fire two range requests when a file is picked so both ends of the file
// are already flowing through the torrent by the time the <video> element
// opens its connection. This is the difference between "instant playback"
// and "spinning wheel" for slow-start MP4s (moov atom at the end), which
// is the common YTS layout. Any failure is silently swallowed.
function preBufferFile(infoHash, fileIndex, fileLength) {
  const controller = new AbortController();
  const fetchRange = (range) => {
    fetch(`/api/stream/${infoHash}/${fileIndex}`, {
      method: 'GET',
      headers: { Range: range },
      signal: controller.signal
    })
      .then((response) => {
        if (!response.ok && response.status !== 206) return null;
        return response.arrayBuffer();
      })
      .catch(() => {});
  };

  // First MB — primes the sequential download for fast-start playback.
  fetchRange('bytes=0-1048575');
  // Tail — covers the moov atom for slow-start MP4 so the browser does not
  // stall waiting for it once it asks for the end of the file.
  if (Number.isFinite(fileLength) && fileLength > 0) {
    const tailStart = Math.max(fileLength - 2 * 1024 * 1024, 0);
    fetchRange(`bytes=${tailStart}-${fileLength - 1}`);
  } else {
    console.warn(`preBufferFile: missing fileLength for ${infoHash}:${fileIndex} — tail pre-warm skipped`);
  }
  return controller;
}

// Inline SVGs for file list
const FolderIcon = () => (
  <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
    <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />
  </svg>
);

const VideoFileIcon = () => (
  <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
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

const AudioFileIcon = () => (
  <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
    <path d="M9 18V5l12-2v13" />
    <circle cx="6" cy="18" r="3" />
    <circle cx="18" cy="16" r="3" />
  </svg>
);

const GeneralFileIcon = () => (
  <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
    <polyline points="14 2 14 8 20 8" />
  </svg>
);

const PlayStatusIcon = () => (
  <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="2">
    <polygon points="6 3 20 12 6 21 6 3" />
  </svg>
);

export default function FileSelector({ infoHash, files, selectedFileIndex, onSelect }) {
  // Effect is the single source of truth for pre-warming. It fires for the
  // initial auto-selected file (main.jsx sets selectedFileIndex without
  // going through any click handler) and on every subsequent selection
  // change. The cleanup captures the controller in a closure so abort
  // happens exactly once per transition.
  //
  // Deps intentionally use a stable derived value (the selected file's
  // length) rather than the whole `files` array, so the effect does NOT
  // re-fire on every status poll that produces a new `files` reference
  // for the same selected file. This avoids aborting an in-flight
  // prebuffer just because useTorrent returned a fresh status object.
  const selectedFileLength = files.find((entry) => entry.index === selectedFileIndex)?.length;
  React.useEffect(() => {
    if (selectedFileIndex == null || !infoHash) return undefined;
    const controller = preBufferFile(infoHash, selectedFileIndex, selectedFileLength);
    return () => controller.abort();
  }, [infoHash, selectedFileIndex, selectedFileLength]);

  const handleSelect = React.useCallback((fileIndex) => {
    onSelect(fileIndex);
  }, [onSelect]);

  const groups = files.reduce(
    (accumulator, file) => {
      accumulator[getFileType(file)].push(file);
      return accumulator;
    },
    { video: [], audio: [], other: [] }
  );

  return (
    <section className="panel-section file-list-panel">
      <h2>
        <FolderIcon />
        <span>Files</span>
      </h2>
      {!files.length && <p className="muted">Files will appear once metadata loads.</p>}
      
      {['video', 'audio', 'other'].map((type) => {
        if (!groups[type].length) return null;

        return (
          <div className="file-group" key={type}>
            <h3>
              {type === 'video' && <VideoFileIcon />}
              {type === 'audio' && <AudioFileIcon />}
              {type === 'other' && <GeneralFileIcon />}
              <span>{labelForType(type)}</span>
            </h3>
            {groups[type].map((file) => (
              <button
                className={`file-row ${selectedFileIndex === file.index ? 'selected' : ''}`}
                type="button"
                key={file.index}
                disabled={type === 'other'}
                onClick={() => handleSelect(file.index)}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flex: 1, minWidth: 0 }}>
                  {selectedFileIndex === file.index && type !== 'other' && (
                    <span style={{ color: 'var(--color-primary)', display: 'inline-flex' }}>
                      <PlayStatusIcon />
                    </span>
                  )}
                  <span title={file.name}>{file.name}</span>
                </div>
                <small>{formatBytes(file.length)}</small>
              </button>
            ))}
          </div>
        );
      })}
    </section>
  );
}
