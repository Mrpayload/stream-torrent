# Stream Torrent

Local torrent streaming web app for testing magnet links and media playback through a Node.js backend.

This project is intended for legal/public-domain content and files you have the right to access. The included `PublicDomain` search provider exposes the Sintel open movie magnet for reliable local testing.

## Stack

- Backend: Node.js, Express, `webtorrent-hybrid`
- Frontend: React, Vite, React Router
- Streaming: HTTP range requests from WebTorrent file streams
- Search: `torrent-search-api` providers, Stremio addon APIs, and `PublicDomain` fallback

## Requirements

- Node.js 20+
- npm
- A network that allows BitTorrent/WebRTC tracker traffic

## Install

```bash
npm install
```

## Run Locally

```bash
npm run dev
```

Open `http://localhost:5173`.

The Vite client proxies `/api` requests to the Express server on `http://localhost:3001`.

## Verify

1. Search `sintel`.
2. Choose the `PublicDomain` result.
3. Wait for metadata and peers.
4. Click play.
5. Open Chrome DevTools Network tab and verify media requests return `206 Partial Content`.

You can also paste this known legal test magnet directly:

```text
magnet:?xt=urn:btih:08ada5a7a6183aae1e09d831df6748d566095a10&dn=Sintel&tr=udp%3A%2F%2Ftracker.openbittorrent.com%3A80%2Fannounce&tr=udp%3A%2F%2Ftracker.opentrackr.org%3A1337%2Fannounce&tr=udp%3A%2F%2Ftracker.internetwarriors.net%3A1337%2Fannounce
```

## Scripts

```bash
npm run dev
npm run dev:server
npm run dev:client
npm run build --workspace client
```

## Backend API

- `GET /api/health`
- `GET /api/search/providers`
- `GET /api/search?q=<query>&provider=<optional>&limit=<optional>`
- `GET /api/search/stream?q=<query>&limit=<optional>` (SSE streaming search)
- `POST /api/stream` with JSON `{ "magnet": "magnet:?xt=..." }`
- `POST /api/stream` with multipart `.torrent` file field named `torrent`
- `GET /api/stream/:infoHash/status`
- `GET /api/stream/:infoHash/:fileIndex`
- `DELETE /api/stream/:infoHash`

## Environment Variables

- `PORT`: backend port, default `3001`
- `TORRENT_MAX_CONNS`: max torrent peer connections, default `55`
- `TORRENT_UPLOAD_LIMIT`: upload throttle bytes/sec, default `524288`
- `TORRENT_METADATA_TIMEOUT_MS`: metadata warning timeout, default `60000`
- `TORRENT_IDLE_TIMEOUT_MS`: stale torrent cleanup timeout, default `1800000`
- `TORRENTIO_BASE_URL`: override Torrentio addon URL
- `PIRATEBAY_PLUS_BASE_URL`: override TPBplus addon URL
- `TORRENTSDB_BASE_URL`: override TorrentsDB addon URL
- `TPB_PORN_BASE_URL`: override TPBPorn addon URL

## Player Shortcuts

- `Space`: play/pause
- `F`: fullscreen

## Search Providers

| Provider | Type | Notes |
|---|---|---|
| Torrentio | Stremio addon | IMDB/Kitsu ID lookup (movies, series, anime) |
| TPBplus | Stremio addon | The Pirate Bay via Stremio (movies, series) |
| TorrentsDB | Stremio addon | Torrents database via Stremio (movies, series) |
| TPBPorn | Stremio addon | TPB catalog+stream two-step flow |
| Limetorrents | Scraper | Primary scraper |
| TorrentProject | Scraper | Aggregator |
| Yts | Direct API | Movie torrents (patched to `yts.am`) |
| PublicDomain | Local | Legal test content (Sintel) |

**Removed providers** (no fix possible): `1337x` (Cloudflare), `ThePirateBay` (all alternatives blocked), `Eztv` (outdated selectors), `KickassTorrents` (outdated selectors), `Torrent9` (outdated selectors), `Rarbg` (site shut down), `Torrentz2` (all mirrors 404).

## Streaming Search

Search results stream in via SSE as each provider responds. Raw-query providers (Limetorrents, TorrentProject, Yts) start immediately. IMDB-based providers (Torrentio, TPBplus, TorrentsDB) start after Cinemeta resolves the name to an IMDB ID.

## Stream Ready

Click **Stream Ready** on the results panel to show the top 7 results ranked by provider reliability, seed count, and file size. This filters out results unlikely to stream smoothly.

## Player Results Tab

The player page includes a **Results** tab in the side panel showing the current playing result plus top stream-ready alternatives. Click any result to switch sources instantly without returning to the search page.

## Notes

- Search providers are public website scrapers and can be slow, blocked, or return inconsistent data.
- Provider health diagnostics are logged to the server console and exposed via `/api/search/providers`.
- npm audit warnings remain from older torrent/search dependencies. Treat this as a local-only prototype until those dependencies are replaced or isolated.
