import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { openDatabase } from './db.mjs';
import { createLichessClient } from './lichess.mjs';
import { askTutor } from './tutor.mjs';

const SYNC_FILE_RE = /^(state|backup-[0-6]|backup-vor-wiederherstellung)\.json$/;
const MAX_SYNC_BYTES = 32 * 1024 * 1024; // 32 MiB
const MAX_JSON_BYTES = 1 * 1024 * 1024; // 1 MiB
const LICHESS_TOKEN_SECRET = 'lichess_token';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.wasm': 'application/wasm',
  '.mp3': 'audio/mpeg',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.woff2': 'font/woff2',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.txt': 'text/plain; charset=utf-8',
};

function sendJson(res, status, data, extraHeaders = {}) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    ...extraHeaders,
  });
  res.end(body);
}

function readRequestBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let settled = false;

    req.on('data', (chunk) => {
      if (settled) return;
      total += chunk.length;
      if (total > maxBytes) {
        settled = true;
        const err = new Error('Payload too large');
        err.status = 413;
        reject(err);
        req.resume();
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      if (settled) return;
      settled = true;
      resolve(Buffer.concat(chunks).toString('utf8'));
    });

    req.on('error', (err) => {
      if (settled) return;
      settled = true;
      reject(err);
    });
  });
}

async function readJsonBody(req, maxBytes = MAX_JSON_BYTES) {
  const raw = await readRequestBody(req, maxBytes);
  if (!raw.trim()) return {};
  try {
    return JSON.parse(raw);
  } catch {
    const err = new Error('Invalid JSON body');
    err.status = 400;
    throw err;
  }
}

function cacheHeaderForStaticPath(pathname) {
  if (pathname.startsWith('/assets/')) {
    return 'public, max-age=31536000, immutable';
  }
  if (/^\/(engine|pieces|puzzles|data|sound)\//.test(pathname)) {
    return 'public, max-age=604800';
  }
  if (pathname === '/' || pathname === '/index.html' || pathname === '/sw.js' || pathname === '/manifest.webmanifest') {
    return 'no-cache';
  }
  return 'public, max-age=3600';
}

function serveStaticFile(req, res, filePath, cacheControl) {
  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  const buf = readFileSync(filePath);
  res.writeHead(200, {
    'Content-Type': contentType,
    'Content-Length': buf.length,
    'Cache-Control': cacheControl,
  });
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  res.end(buf);
}

/**
 * Übernimmt Sync-Dateien, die SelfChess als einzelne JSON-Dateien im Datenordner abgelegt hat
 * (state.json, backup-0.json …), einmalig in SQLite. Vorhandene Einträge werden nie überschrieben,
 * die Originaldateien bleiben als Sicherung liegen.
 */
export function importLegacySyncFiles(db, dataDir, log = () => {}) {
  let names = [];
  try {
    names = readdirSync(dataDir).filter((n) => SYNC_FILE_RE.test(n));
  } catch {
    return [];
  }
  const imported = [];
  for (const name of names) {
    const key = `sync:${name}`;
    if (db.getKv(key) !== null) continue;
    try {
      const raw = readFileSync(path.join(dataDir, name), 'utf8');
      JSON.parse(raw);
      db.setKv(key, raw);
      imported.push(name);
    } catch (error) {
      log(`SelfChess-Datei ${name} übersprungen: ${error.message}`);
    }
  }
  if (imported.length) log(`SelfChess-Stand übernommen: ${imported.join(', ')}`);
  return imported;
}

export function createAppServer({ dataDir = path.resolve('data'), distDir = path.resolve('dist'), env = process.env, fetchImpl = globalThis.fetch, log = () => {} } = {}) {
  const db = openDatabase(dataDir, env);
  importLegacySyncFiles(db, path.resolve(dataDir), log);
  const lichess = createLichessClient({ db, fetchImpl });
  const resolvedDist = path.resolve(distDir);

  const server = http.createServer(async (req, res) => {
    try {
      const method = (req.method || 'GET').toUpperCase();
      const rawUrl = req.url || '/';
      const rawPathname = rawUrl.split('?')[0];
      let decodedRawPath;
      try {
        decodedRawPath = decodeURIComponent(rawPathname);
      } catch {
        sendJson(res, 400, { error: 'Invalid URL encoding' });
        return;
      }
      if (decodedRawPath.includes('\0')) {
        sendJson(res, 400, { error: 'Invalid path' });
        return;
      }
      if (decodedRawPath.split(/[\\/]/).includes('..')) {
        sendJson(res, 403, { error: 'Forbidden' });
        return;
      }

      const url = new URL(rawUrl, 'http://127.0.0.1');
      const pathname = url.pathname;

      // Health endpoints
      if (method === 'GET' && pathname === '/api/health') {
        sendJson(
          res,
          200,
          {
            ok: true,
            version: '1.0.0',
            storage: 'sqlite',
            tutorCloud: Boolean(env?.OPENAI_API_KEY && String(env.OPENAI_API_KEY).trim()),
          },
          { 'Cache-Control': 'no-store' },
        );
        return;
      }

      if (method === 'GET' && pathname === '/sync/health') {
        sendJson(res, 200, { ok: true }, { 'Cache-Control': 'no-store' });
        return;
      }

      // Sync endpoints
      if (pathname.startsWith('/sync/')) {
        const file = pathname.slice('/sync/'.length);
        if (!SYNC_FILE_RE.test(file)) {
          sendJson(res, 400, { error: 'Invalid sync file name' }, { 'Cache-Control': 'no-store' });
          return;
        }

        const key = `sync:${file}`;
        if (method === 'GET') {
          const stored = db.getKv(key);
          if (stored === null) {
            sendJson(res, 404, { error: 'Not found' }, { 'Cache-Control': 'no-store' });
            return;
          }
          res.writeHead(200, {
            'Content-Type': 'application/json; charset=utf-8',
            'Content-Length': Buffer.byteLength(stored),
            'Cache-Control': 'no-store',
          });
          res.end(stored);
          return;
        }

        if (method === 'PUT') {
          const raw = await readRequestBody(req, MAX_SYNC_BYTES);
          try {
            JSON.parse(raw);
          } catch {
            sendJson(res, 400, { error: 'Invalid JSON payload' }, { 'Cache-Control': 'no-store' });
            return;
          }
          db.setKv(key, raw);
          sendJson(res, 200, { ok: true }, { 'Cache-Control': 'no-store' });
          return;
        }

        sendJson(res, 405, { error: 'Method not allowed' }, { 'Cache-Control': 'no-store' });
        return;
      }

      // Tutor endpoints
      if (method === 'GET' && pathname === '/api/tutor/status') {
        sendJson(
          res,
          200,
          {
            ok: true,
            cloudConfigured: Boolean(env?.OPENAI_API_KEY && String(env.OPENAI_API_KEY).trim()),
            model: env?.OPENAI_MODEL || 'gpt-4o-mini',
          },
          { 'Cache-Control': 'no-store' },
        );
        return;
      }

      if (method === 'POST' && pathname === '/api/tutor/ask') {
        const body = await readJsonBody(req);
        const sessionKey = String(body.session || 'default').slice(0, 128);
        const question = typeof body.question === 'string' ? body.question.trim() : '';

        if (question) {
          db.addTutorMessage({
            sessionKey,
            role: 'user',
            text: question,
            source: null,
            evidence: null,
          });
        }

        const reply = await askTutor({
          fen: body.fen || '',
          question,
          lines: Array.isArray(body.lines) ? body.lines : [],
          opening: body.opening || null,
          moveComparison: body.moveComparison || null,
          style: body.style === 'detailed' ? 'detailed' : 'brief',
          env,
          fetchImpl,
        });

        db.addTutorMessage({
          sessionKey,
          role: 'assistant',
          text: reply.text,
          source: reply.source,
          evidence: reply.evidence,
        });

        sendJson(res, 200, reply, { 'Cache-Control': 'no-store' });
        return;
      }

      if (pathname === '/api/tutor/history') {
        const sessionKey = String(url.searchParams.get('session') || 'default').slice(0, 128);
        if (method === 'GET') {
          const messages = db.getTutorHistory(sessionKey);
          sendJson(res, 200, { session: sessionKey, messages }, { 'Cache-Control': 'no-store' });
          return;
        }
        if (method === 'DELETE') {
          const deleted = db.clearTutorHistory(sessionKey);
          sendJson(res, 200, { ok: true, session: sessionKey, deleted }, { 'Cache-Control': 'no-store' });
          return;
        }
        sendJson(res, 405, { error: 'Method not allowed' }, { 'Cache-Control': 'no-store' });
        return;
      }

      // Lichess endpoints
      if (method === 'GET' && pathname === '/api/lichess/explore') {
        const result = await lichess.explore({
          fen: url.searchParams.get('fen') || '',
          db: url.searchParams.get('db') || 'masters',
          speeds: url.searchParams.get('speeds') || '',
          ratings: url.searchParams.get('ratings') || '',
        });
        sendJson(res, 200, { ok: true, ...result }, { 'Cache-Control': 'no-store' });
        return;
      }

      if (method === 'GET' && pathname === '/api/lichess/ratings') {
        const result = await lichess.ratingHistory(url.searchParams.get('username') || '');
        sendJson(res, 200, { ok: true, ...result }, { 'Cache-Control': 'no-store' });
        return;
      }

      if (pathname === '/api/lichess/token') {
        if (method === 'GET') {
          sendJson(res, 200, { configured: Boolean(db.getSecret(LICHESS_TOKEN_SECRET)) }, { 'Cache-Control': 'no-store' });
          return;
        }
        if (method === 'POST') {
          const body = await readJsonBody(req);
          const token = typeof body.token === 'string' ? body.token.trim() : '';
          if (!token) {
            sendJson(res, 400, { error: 'Token must not be empty' }, { 'Cache-Control': 'no-store' });
            return;
          }
          db.setSecret(LICHESS_TOKEN_SECRET, token);
          sendJson(res, 200, { ok: true, configured: true }, { 'Cache-Control': 'no-store' });
          return;
        }
        if (method === 'DELETE') {
          db.deleteSecret(LICHESS_TOKEN_SECRET);
          sendJson(res, 200, { ok: true, configured: false }, { 'Cache-Control': 'no-store' });
          return;
        }
        sendJson(res, 405, { error: 'Method not allowed' }, { 'Cache-Control': 'no-store' });
        return;
      }

      // SQLite backup download
      if (method === 'GET' && pathname === '/api/backup/download') {
        const buf = await db.createBackupBuffer();
        res.writeHead(200, {
          'Content-Type': 'application/x-sqlite3',
          'Content-Disposition': 'attachment; filename="schachatelier-backup.sqlite"',
          'Content-Length': buf.length,
          'Cache-Control': 'no-store',
        });
        res.end(buf);
        return;
      }

      // Unknown API route -> 404 JSON
      if (pathname.startsWith('/api/')) {
        sendJson(res, 404, { error: 'Not found' }, { 'Cache-Control': 'no-store' });
        return;
      }

      // Static files & SPA fallback
      if (method !== 'GET' && method !== 'HEAD') {
        sendJson(res, 405, { error: 'Method not allowed' });
        return;
      }

      let decodedPath;
      try {
        decodedPath = decodeURIComponent(pathname);
      } catch {
        sendJson(res, 400, { error: 'Invalid URL encoding' });
        return;
      }

      if (decodedPath.includes('\0')) {
        sendJson(res, 400, { error: 'Invalid path' });
        return;
      }

      // Reject any traversal segment explicitly (including encoded %2e%2e)
      const segments = decodedPath.split(/[\\/]/);
      if (segments.includes('..')) {
        sendJson(res, 403, { error: 'Forbidden' });
        return;
      }

      const normalizedRel = path.posix.normalize(decodedPath);
      const relWithoutSlash = normalizedRel.replace(/^\/+/, '');
      const candidate = path.resolve(resolvedDist, relWithoutSlash || 'index.html');
      if (candidate !== resolvedDist && !candidate.startsWith(resolvedDist + path.sep)) {
        sendJson(res, 403, { error: 'Forbidden' });
        return;
      }

      if (existsSync(candidate) && statSync(candidate).isFile()) {
        serveStaticFile(req, res, candidate, cacheHeaderForStaticPath(normalizedRel));
        return;
      }

      // SPA fallback for non-asset GETs (no file extension or route path)
      const hasFileExt = path.extname(normalizedRel) !== '';
      const indexFile = path.join(resolvedDist, 'index.html');
      if (!hasFileExt && existsSync(indexFile) && statSync(indexFile).isFile()) {
        serveStaticFile(req, res, indexFile, 'no-cache');
        return;
      }

      sendJson(res, 404, { error: 'Not found' });
    } catch (err) {
      const status = typeof err?.status === 'number' && err.status >= 400 && err.status < 600 ? err.status : 500;
      if (!res.headersSent) {
        sendJson(res, status, { error: err?.message || 'Internal server error' }, { 'Cache-Control': 'no-store' });
      } else {
        res.end();
      }
    }
  });

  async function close() {
    await new Promise((resolve) => {
      if (!server.listening) {
        resolve();
        return;
      }
      server.close(() => resolve());
    });
    db.close();
  }

  return { server, db, close };
}

const isDirectRun = Boolean(process.argv[1]) && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectRun) {
  const port = Number(process.env.PORT) || 4848;
  const dataDir = process.env.DATA_DIR || path.resolve('data');
  const distDir = process.env.DIST_DIR || path.resolve('dist');
  const app = createAppServer({ dataDir, distDir, env: process.env, log: (msg) => console.log(msg) });

  app.server.listen(port, '0.0.0.0', () => {
    console.log(`Schachatelier server listening on http://0.0.0.0:${port} (data: ${dataDir})`);
  });

  let shuttingDown = false;
  const shutdown = async (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`Received ${signal}, shutting down...`);
    try {
      await app.close();
      process.exit(0);
    } catch (err) {
      console.error('Shutdown error:', err);
      process.exit(1);
    }
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}
