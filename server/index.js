import cors from 'cors';
import express from 'express';
import { createServer } from 'http';
import searchRoutes from './routes/search.js';
import streamRoutes from './routes/stream.js';
import { attachWebSocketServer } from './routes/stream-ws.js';
import torrentManager from './torrent-manager.js';

const PORT = process.env.PORT || 3001;

const app = express();
const server = createServer(app);

app.use(cors());
app.use(express.json());

app.use((req, res, next) => {
  const startedAt = Date.now();
  res.on('finish', () => {
    console.log(`[${new Date().toISOString()}] ${req.method} ${req.originalUrl} ${res.statusCode} ${Date.now() - startedAt}ms`);
  });
  next();
});

app.get('/api/health', (_req, res) => {
  res.json({
    status: 'ok',
    service: 'stream-torrent-server',
    torrentEngine: torrentManager.getEngineStatus()
  });
});

app.use('/api/stream', streamRoutes);
app.use('/api/search', searchRoutes);

app.use((err, _req, res, _next) => {
  const statusCode = err.statusCode || 500;
  console.error(`[${new Date().toISOString()}] ${statusCode} ${err.message}`);
  if (statusCode >= 500) console.error(err);
  res.status(statusCode).json({ error: err.message || 'Internal server error' });
});

attachWebSocketServer(server);

server.listen(PORT, () => {
  console.log(`Stream Torrent server listening on http://localhost:${PORT}`);
});
