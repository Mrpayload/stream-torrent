import React from 'react';

export function useTorrent(infoHash) {
  const [status, setStatus] = React.useState(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState('');

  React.useEffect(() => {
    if (!infoHash) return undefined;

    let cancelled = false;

    const source = new EventSource(`/api/stream/${infoHash}/events`);

    source.onmessage = (event) => {
      if (cancelled) return;
      try {
        const body = JSON.parse(event.data);
        setStatus(body);
        setError('');
        setLoading(false);
      } catch {
        // ignore parse errors
      }
    };

    source.addEventListener('removed', () => {
      if (cancelled) return;
      setError('Torrent was removed.');
      setLoading(false);
      source.close();
    });

    source.onerror = () => {
      if (cancelled) return;
      setError('Lost connection to torrent stream. Retrying...');
      setLoading(false);
    };

    return () => {
      cancelled = true;
      source.close();
    };
  }, [infoHash]);

  return { status, loading, error };
}
