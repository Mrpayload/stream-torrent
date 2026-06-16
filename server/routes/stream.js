import { Router } from 'express';
import mime from 'mime-types';
import multer from 'multer';
import torrentManager from '../torrent-manager.js';

const router = Router();
const MAX_CACHEABLE_RANGE_BYTES = 8 * 1024 * 1024;
const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 5 * 1024 * 1024
  }
});

function createHttpError(statusCode, message) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

function parseRangeHeader(rangeHeader, fileLength) {
  if (!rangeHeader) return null;

  const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader);
  if (!match) throw createHttpError(416, 'Invalid range header');

  let start = match[1] === '' ? null : Number(match[1]);
  let end = match[2] === '' ? null : Number(match[2]);

  if (start === null && end === null) throw createHttpError(416, 'Invalid range header');

  if (start === null) {
    const suffixLength = end;
    start = Math.max(fileLength - suffixLength, 0);
    end = fileLength - 1;
  } else {
    end = end ?? fileLength - 1;
  }

  if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= fileLength) {
    throw createHttpError(416, 'Range not satisfiable');
  }

  return { start, end: Math.min(end, fileLength - 1) };
}

function resolveTorrentFile(infoHash, fileIndex) {
  const status = torrentManager.getTorrent(infoHash);
  if (!status) throw createHttpError(404, 'Torrent not found');
  if (!status.ready || status.files.length === 0) throw createHttpError(409, 'Torrent metadata is not ready yet');

  const file = torrentManager.getFile(infoHash, fileIndex);
  if (file === undefined) throw createHttpError(400, 'Invalid file index');
  if (!file) throw createHttpError(404, 'File not found');

  return file;
}

function pipeTorrentFile(infoHash, fileIndex, file, range, res, next) {
  torrentManager.prioritizeFile(infoHash, fileIndex);

  if (!range) {
    const stream = file.createReadStream();
    stream.on('error', (error) => {
      if (!res.headersSent) {
        next(error);
        return;
      }
      res.destroy(error);
    });
    res.on('close', () => stream.destroy());
    stream.pipe(res);
    return;
  }

  const { start, end } = range;
  const rangeLength = end - start + 1;
  const shouldCache = rangeLength <= MAX_CACHEABLE_RANGE_BYTES;
  const cached = torrentManager.readFromCache(infoHash, fileIndex, start, end);
  if (cached) {
    res.end(cached);
    return;
  }

  const stream = file.createReadStream({ start, end });
  const chunks = [];

  stream.on('data', (chunk) => {
    if (shouldCache) chunks.push(chunk);

    if (!res.write(chunk)) {
      stream.pause();
      res.once('drain', () => stream.resume());
    }
  });

  stream.on('end', () => {
    if (shouldCache) {
      torrentManager.writeToCache(infoHash, fileIndex, start, end, Buffer.concat(chunks));
    }
    res.end();
  });

  stream.on('error', (error) => {
    if (!res.headersSent) {
      next(error);
      return;
    }
    res.destroy(error);
  });

  res.on('close', () => {
    stream.destroy();
  });
}

router.post('/', upload.single('torrent'), (req, res, next) => {
  try {
    const magnet = req.body?.magnet?.trim();
    const infoHash = req.file
      ? torrentManager.addTorrent(req.file.buffer)
      : torrentManager.addMagnet(magnet);

    res.json({ infoHash });
  } catch (error) {
    next(createHttpError(400, error.message || 'Could not add torrent'));
  }
});

router.delete('/:infoHash', async (req, res, next) => {
  try {
    const removed = await torrentManager.removeTorrent(req.params.infoHash);
    if (!removed) throw createHttpError(404, 'Torrent not found');

    res.status(204).end();
  } catch (error) {
    next(error);
  }
});

router.get('/:infoHash/status', (req, res, next) => {
  try {
    const status = torrentManager.getTorrent(req.params.infoHash);
    if (!status) throw createHttpError(404, 'Torrent not found');

    res.json(status);
  } catch (error) {
    next(error);
  }
});

router.get('/cache/stats', (req, res) => {
  res.json(torrentManager.getCacheStats());
});

router.get('/:infoHash/events', (req, res, next) => {
  try {
    const infoHash = req.params.infoHash;
    const status = torrentManager.getTorrent(infoHash);
    if (!status) throw createHttpError(404, 'Torrent not found');

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();

    let closed = false;

    function sendStatus() {
      if (closed) return;
      try {
        const currentStatus = torrentManager.getTorrent(infoHash);
        if (!currentStatus) {
          res.write(`event: removed\ndata: {}\n\n`);
          return;
        }
        res.write(`data: ${JSON.stringify(currentStatus)}\n\n`);
      } catch {
        // Torrent removed mid-stream
      }
    }

    sendStatus();

    const intervalId = setInterval(sendStatus, 1000);
    intervalId.unref?.();

    req.on('close', () => {
      closed = true;
      clearInterval(intervalId);
    });
  } catch (error) {
    next(error);
  }
});

router.get('/:infoHash/:fileIndex', (req, res, next) => {
  try {
    const infoHash = req.params.infoHash;
    const fileIndex = Number(req.params.fileIndex);
    const file = resolveTorrentFile(infoHash, fileIndex);
    const range = parseRangeHeader(req.headers.range, file.length);
    const contentType = mime.lookup(file.name) || 'application/octet-stream';

    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Content-Type', contentType);
    res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(file.name)}"`);

    if (range) {
      res.status(206);
      res.setHeader('Content-Range', `bytes ${range.start}-${range.end}/${file.length}`);
      res.setHeader('Content-Length', range.end - range.start + 1);
      pipeTorrentFile(infoHash, fileIndex, file, range, res, next);
      return;
    }

    res.status(200);
    res.setHeader('Content-Length', file.length);
    pipeTorrentFile(infoHash, fileIndex, file, null, res, next);
  } catch (error) {
    if (error.statusCode === 416) {
      res.setHeader('Content-Range', 'bytes */*');
    }
    next(error);
  }
});

export default router;
