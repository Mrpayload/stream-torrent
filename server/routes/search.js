import { Router } from 'express';
import { getProviders, searchTorrents, searchTorrentsStream } from '../search.js';

const router = Router();

function createHttpError(statusCode, message) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

router.get('/providers', (_req, res) => {
  res.json({ providers: getProviders() });
});

router.get('/stream', async (req, res, next) => {
  const query = req.query.q?.trim();
  const provider = req.query.provider?.trim();
  const limit = Math.min(Number(req.query.limit) || 20, 50);

  if (!query) {
    next(createHttpError(400, 'Search query is required'));
    return;
  }

  let closed = false;
  req.on('close', () => {
    closed = true;
  });

  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0',
    'Pragma': 'no-cache',
    'Expires': '0',
    'X-Accel-Buffering': 'no',
    Connection: 'keep-alive'
  });
  res.flushHeaders?.();

  const sendEvent = (payload) => {
    if (closed || res.destroyed) return;
    res.write(`data: ${JSON.stringify(payload)}\n\n`);
  };

  try {
    await searchTorrentsStream({
      query,
      provider,
      limit,
      type: req.query.type,
      onEvent: sendEvent,
      isClosed: () => closed || res.destroyed
    });
  } catch (error) {
    sendEvent({ type: 'fatal-error', error: error.message || 'Search failed' });
  } finally {
    if (!closed && !res.destroyed) res.end();
  }
});

router.get('/', async (req, res, next) => {
  try {
    const query = req.query.q?.trim();
    const provider = req.query.provider?.trim();
    const limit = Math.min(Number(req.query.limit) || 20, 50);

    if (!query) throw createHttpError(400, 'Search query is required');

    const { results, diagnostics } = await searchTorrents({ query, provider, limit, type: req.query.type });
    res.json({ query, provider: provider || null, results, diagnostics });
  } catch (error) {
    next(error.statusCode ? error : createHttpError(400, error.message || 'Search failed'));
  }
});

export default router;
