import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { createAppServer } from '../server/index.mjs';

function rawHttpGet(baseUrl, rawPath) {
  const { hostname, port } = new URL(baseUrl);
  return new Promise((resolve, reject) => {
    const req = http.request({ hostname, port, path: rawPath, method: 'GET' }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString('utf8') }));
    });
    req.on('error', reject);
    req.end();
  });
}

function makeTempDir(prefix) {
  return mkdtempSync(path.join(os.tmpdir(), prefix));
}

async function startEphemeralServer(options) {
  const app = createAppServer(options);
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  const { port } = app.server.address();
  return { ...app, baseUrl: `http://127.0.0.1:${port}` };
}

describe('SelfChess Server', () => {
  let dataDir;
  let distDir;
  let app;
  let mockFetchHandler;

  before(async () => {
    dataDir = makeTempDir('selfchess-data-');
    distDir = makeTempDir('selfchess-dist-');

    // Create sample static dist files
    mkdirSync(path.join(distDir, 'assets'), { recursive: true });
    mkdirSync(path.join(distDir, 'engine'), { recursive: true });
    writeFileSync(path.join(distDir, 'index.html'), '<!doctype html><html><body>SelfChess</body></html>');
    writeFileSync(path.join(distDir, 'sw.js'), '// service worker');
    writeFileSync(path.join(distDir, 'manifest.webmanifest'), '{"name":"SelfChess"}');
    writeFileSync(path.join(distDir, 'assets', 'app-12345.js'), 'console.log("ok");');
    writeFileSync(path.join(distDir, 'assets', 'style-12345.css'), 'body{}');
    writeFileSync(path.join(distDir, 'engine', 'stockfish.wasm'), Buffer.from([0x00, 0x61, 0x73, 0x6d]));

    mockFetchHandler = async () => {
      throw new Error('Unexpected fetch call');
    };

    app = await startEphemeralServer({
      dataDir,
      distDir,
      env: {},
      fetchImpl: (url, init) => mockFetchHandler(url, init),
    });
  });

  after(async () => {
    await app.close();
    rmSync(dataDir, { recursive: true, force: true });
    rmSync(distDir, { recursive: true, force: true });
  });

  it('auto-generates .secret in dataDir when APP_SECRET is not provided', () => {
    assert.equal(existsSync(path.join(dataDir, '.secret')), true);
  });

  it('GET /api/health and GET /sync/health return expected JSON', async () => {
    const r1 = await fetch(`${app.baseUrl}/api/health`);
    assert.equal(r1.status, 200);
    const h1 = await r1.json();
    assert.deepEqual(h1, {
      ok: true,
      version: '1.0.0',
      storage: 'sqlite',
      tutorCloud: false,
    });

    const r2 = await fetch(`${app.baseUrl}/sync/health`);
    assert.equal(r2.status, 200);
    assert.match(r2.headers.get('content-type') || '', /application\/json/);
    assert.equal(r2.headers.get('cache-control'), 'no-store');
    assert.deepEqual(await r2.json(), { ok: true });
  });

  it('sync GET/PUT roundtrip, backup files, validation and 404 handling', async () => {
    // Missing state returns 404
    const missing = await fetch(`${app.baseUrl}/sync/state.json`);
    assert.equal(missing.status, 404);
    assert.equal(missing.headers.get('cache-control'), 'no-store');

    // PUT valid state.json
    const payload = { updatedAt: 1700000000000, device: 'PC-test', state: { puzzleLog: [1, 2] } };
    const putRes = await fetch(`${app.baseUrl}/sync/state.json`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    assert.equal(putRes.status, 200);
    assert.equal(putRes.headers.get('cache-control'), 'no-store');

    // GET state.json returns stored JSON
    const getRes = await fetch(`${app.baseUrl}/sync/state.json`);
    assert.equal(getRes.status, 200);
    assert.equal(getRes.headers.get('cache-control'), 'no-store');
    assert.deepEqual(await getRes.json(), payload);

    // Allowed backup names
    for (const file of ['backup-0.json', 'backup-6.json', 'backup-vor-wiederherstellung.json']) {
      const bPut = await fetch(`${app.baseUrl}/sync/${file}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ updatedAt: 1, device: 'PC', state: {} }),
      });
      assert.equal(bPut.status, 200);
    }

    // Disallowed filenames rejected with 400
    for (const bad of ['backup-7.json', 'other.json', 'state.txt']) {
      const res = await fetch(`${app.baseUrl}/sync/${bad}`);
      assert.equal(res.status, 400);
    }
    const travSync = await rawHttpGet(app.baseUrl, '/sync/%2e%2e/state.json');
    assert.equal(travSync.status, 403);

    // Invalid JSON body rejected with 400
    const badJson = await fetch(`${app.baseUrl}/sync/state.json`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: '{not-valid-json',
    });
    assert.equal(badJson.status, 400);
  });

  it('tutor status, offline ask (brief & detailed), history GET and DELETE', async () => {
    const statusRes = await fetch(`${app.baseUrl}/api/tutor/status`);
    assert.equal(statusRes.status, 200);
    assert.deepEqual(await statusRes.json(), {
      ok: true,
      cloudConfigured: false,
      model: 'gpt-4o-mini',
    });

    const lines = [
      { uci: ['e2e4', 'e7e5', 'g1f3'], san: ['e4', 'e5', 'Sf3'], scoreText: '+0.3', cp: 30 },
      { uci: ['d2d4', 'd7d5'], san: ['d4', 'd5'], scoreText: '+0.2', cp: 20 },
    ];

    const askBrief = await fetch(`${app.baseUrl}/api/tutor/ask`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        session: 'game-1',
        fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
        question: 'Was ist hier der beste Plan?',
        lines,
        opening: { eco: 'C50', name: 'Italienische Partie' },
        style: 'brief',
      }),
    });
    assert.equal(askBrief.status, 200);
    const briefData = await askBrief.json();
    assert.equal(briefData.source, 'local');
    assert.equal(briefData.notice, null);
    assert.ok(briefData.text.length > 0 && briefData.text.length <= 240);
    assert.match(briefData.text, /e4/);
    assert.equal(briefData.evidence.bestMove, 'e4');

    const askDetailed = await fetch(`${app.baseUrl}/api/tutor/ask`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        session: 'game-1',
        fen: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1',
        question: 'Warum war mein Zug schlecht?',
        lines,
        moveComparison: {
          playedSan: 'h5',
          bestSan: 'e4',
          lossCp: 180,
          verdict: 'ein Fehler',
          consequence: 'schwächst den Königsflügel',
          betterIdea: 'Zentrum besetzen',
        },
        style: 'detailed',
      }),
    });
    assert.equal(askDetailed.status, 200);
    const detailedData = await askDetailed.json();
    assert.equal(detailedData.source, 'local');
    assert.ok(detailedData.text.length <= 600);
    assert.match(detailedData.text, /h5/);
    assert.match(detailedData.text, /e4/);

    // History should contain 4 messages (2 user + 2 assistant)
    const histRes = await fetch(`${app.baseUrl}/api/tutor/history?session=game-1`);
    assert.equal(histRes.status, 200);
    const hist = await histRes.json();
    assert.equal(hist.session, 'game-1');
    assert.equal(hist.messages.length, 4);
    assert.equal(hist.messages[0].role, 'user');
    assert.equal(hist.messages[1].role, 'assistant');

    // Clear history
    const delRes = await fetch(`${app.baseUrl}/api/tutor/history?session=game-1`, { method: 'DELETE' });
    assert.equal(delRes.status, 200);
    const histAfter = await (await fetch(`${app.baseUrl}/api/tutor/history?session=game-1`)).json();
    assert.equal(histAfter.messages.length, 0);
  });

  it('cloud tutor works when valid and falls back on hallucination or API error', async () => {
    const cloudDataDir = makeTempDir('selfchess-cloud-');
    let cloudFetchBehavior;
    const cloudApp = await startEphemeralServer({
      dataDir: cloudDataDir,
      distDir,
      env: {
        OPENAI_API_KEY: 'sk-test-key',
        OPENAI_BASE_URL: 'https://mock.openai.local/v1',
        OPENAI_MODEL: 'gpt-4o-mini',
        APP_SECRET: 'fixed-test-secret',
      },
      fetchImpl: (url, init) => cloudFetchBehavior(url, init),
    });

    try {
      const health = await (await fetch(`${cloudApp.baseUrl}/api/health`)).json();
      assert.equal(health.tutorCloud, true);

      const lines = [{ uci: ['e2e4', 'e7e5'], san: ['e4', 'e5'], scoreText: '+0.3', cp: 30 }];

      // 1. Valid cloud response with cited moves in engine lines
      cloudFetchBehavior = async (url) => {
        assert.equal(url, 'https://mock.openai.local/v1/chat/completions');
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    text: 'e4 ergreift das Zentrum und bereitet nach e5 aktive Figuren vor.',
                    citedMoves: ['e4', 'e5'],
                  }),
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      };

      const okRes = await (
        await fetch(`${cloudApp.baseUrl}/api/tutor/ask`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ session: 'cloud-1', lines, question: 'Erkläre e4' }),
        })
      ).json();
      assert.equal(okRes.source, 'cloud');
      assert.equal(okRes.notice, null);
      assert.match(okRes.text, /Zentrum/);

      // 2. Hallucinated move -> fallback to local with notice
      cloudFetchBehavior = async () =>
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    text: 'Spiele Lh6 sofort für Matt.',
                    citedMoves: ['Lh6'],
                  }),
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );

      const hallRes = await (
        await fetch(`${cloudApp.baseUrl}/api/tutor/ask`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ session: 'cloud-1', lines, question: 'Matt?' }),
        })
      ).json();
      assert.equal(hallRes.source, 'local');
      assert.match(hallRes.notice || '', /verworfen/i);

      // 3. API failure -> fallback to local with notice
      cloudFetchBehavior = async () => new Response('upstream error', { status: 503 });
      const errRes = await (
        await fetch(`${cloudApp.baseUrl}/api/tutor/ask`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ session: 'cloud-1', lines, question: 'Plan?' }),
        })
      ).json();
      assert.equal(errRes.source, 'local');
      assert.match(errRes.notice || '', /503/);
    } finally {
      await cloudApp.close();
      rmSync(cloudDataDir, { recursive: true, force: true });
    }
  });

  it('lichess token CRUD encrypts token and explorer/ratings cache + stale fallback work', async () => {
    // Token initially not configured
    const t0 = await (await fetch(`${app.baseUrl}/api/lichess/token`)).json();
    assert.deepEqual(t0, { configured: false });

    // Store token
    const tPost = await fetch(`${app.baseUrl}/api/lichess/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: 'lip_secret_token_123' }),
    });
    assert.equal(tPost.status, 200);
    assert.deepEqual(await tPost.json(), { ok: true, configured: true });

    // Verify encrypted at rest in SQLite kv (plaintext must not appear)
    const rawStored = app.db.getKv('secret:lichess_token');
    assert.ok(rawStored && rawStored.startsWith('v1:'));
    assert.equal(rawStored.includes('lip_secret_token_123'), false);
    assert.equal(app.db.getSecret('lichess_token'), 'lip_secret_token_123');

    // Explorer fetch + cache hit
    let exploreCalls = 0;
    mockFetchHandler = async (url, init) => {
      exploreCalls++;
      if (String(url).startsWith('https://explorer.lichess.org/lichess')) {
        assert.equal(init.headers.Authorization, 'Bearer lip_secret_token_123');
        return new Response(JSON.stringify({ white: 10, draws: 5, black: 8, moves: [{ san: 'e4' }] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (String(url).startsWith('https://lichess.org/api/user/DrNykterstein/rating-history')) {
        return new Response(JSON.stringify([{ name: 'Blitz', points: [[2025, 0, 1, 2900]] }]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      throw new Error(`Unexpected URL: ${url}`);
    };

    const fen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
    const e1 = await (await fetch(`${app.baseUrl}/api/lichess/explore?fen=${encodeURIComponent(fen)}&db=lichess`)).json();
    assert.equal(e1.ok, true);
    assert.equal(e1.cached, false);
    assert.equal(e1.data.white, 10);
    assert.equal(exploreCalls, 1);

    // Second call uses SQLite cache (no network call)
    const e2 = await (await fetch(`${app.baseUrl}/api/lichess/explore?fen=${encodeURIComponent(fen)}&db=lichess`)).json();
    assert.equal(e2.cached, true);
    assert.equal(e2.stale, false);
    assert.equal(exploreCalls, 1);

    // Ratings fetch + cache hit
    const r1 = await (await fetch(`${app.baseUrl}/api/lichess/ratings?username=DrNykterstein`)).json();
    assert.equal(r1.ok, true);
    assert.equal(r1.cached, false);
    assert.equal(r1.data[0].name, 'Blitz');

    const r2 = await (await fetch(`${app.baseUrl}/api/lichess/ratings?username=DrNykterstein`)).json();
    assert.equal(r2.cached, true);

    // Delete token
    const tDel = await fetch(`${app.baseUrl}/api/lichess/token`, { method: 'DELETE' });
    assert.equal(tDel.status, 200);
    assert.deepEqual(await (await fetch(`${app.baseUrl}/api/lichess/token`)).json(), { configured: false });
  });

  it('GET /api/backup/download returns a valid SQLite database file', async () => {
    const res = await fetch(`${app.baseUrl}/api/backup/download`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type'), 'application/x-sqlite3');
    assert.equal(res.headers.get('content-disposition'), 'attachment; filename="selfchess-backup.sqlite"');
    const buf = Buffer.from(await res.arrayBuffer());
    assert.ok(buf.length > 100);
    assert.equal(buf.subarray(0, 16).toString('utf8'), 'SQLite format 3\0');
  });

  it('serves static files with MIME types, cache headers, SPA fallback, and traversal protection', async () => {
    // Immutable /assets/
    const jsRes = await fetch(`${app.baseUrl}/assets/app-12345.js`);
    assert.equal(jsRes.status, 200);
    assert.match(jsRes.headers.get('content-type') || '', /text\/javascript/);
    assert.equal(jsRes.headers.get('cache-control'), 'public, max-age=31536000, immutable');

    // 7d /engine/
    const wasmRes = await fetch(`${app.baseUrl}/engine/stockfish.wasm`);
    assert.equal(wasmRes.status, 200);
    assert.equal(wasmRes.headers.get('content-type'), 'application/wasm');
    assert.equal(wasmRes.headers.get('cache-control'), 'public, max-age=604800');

    // no-cache sw.js and manifest.webmanifest
    const swRes = await fetch(`${app.baseUrl}/sw.js`);
    assert.equal(swRes.status, 200);
    assert.equal(swRes.headers.get('cache-control'), 'no-cache');

    const manifestRes = await fetch(`${app.baseUrl}/manifest.webmanifest`);
    assert.equal(manifestRes.status, 200);
    assert.match(manifestRes.headers.get('content-type') || '', /application\/manifest\+json/);
    assert.equal(manifestRes.headers.get('cache-control'), 'no-cache');

    // SPA fallback for client-side route
    const spaRes = await fetch(`${app.baseUrl}/puzzles/daily`);
    assert.equal(spaRes.status, 200);
    assert.match(spaRes.headers.get('content-type') || '', /text\/html/);
    assert.equal(spaRes.headers.get('cache-control'), 'no-cache');
    assert.match(await spaRes.text(), /SelfChess/);

    // Missing static asset returns 404 (not SPA index.html)
    const missingAsset = await fetch(`${app.baseUrl}/assets/does-not-exist.js`);
    assert.equal(missingAsset.status, 404);

    // Raw & encoded path traversal rejected with 403
    const travRes1 = await rawHttpGet(app.baseUrl, '/%2e%2e/package.json');
    assert.equal(travRes1.status, 403);
    const travRes2 = await rawHttpGet(app.baseUrl, '/../package.json');
    assert.equal(travRes2.status, 403);
  });
});

describe('Umstieg von SelfChess', () => {
  it('übernimmt state.json und Backups aus dem Datenordner einmalig, ohne Vorhandenes zu überschreiben', async () => {
    const dataDir = makeTempDir('selfchess-legacy-');
    const distDir = makeTempDir('selfchess-dist-');
    writeFileSync(path.join(distDir, 'index.html'), '<!doctype html>');
    const state = JSON.stringify({ updatedAt: 5, device: 'pc', state: { profile: { name: 'Alt' } } });
    writeFileSync(path.join(dataDir, 'state.json'), state);
    writeFileSync(path.join(dataDir, 'backup-3.json'), '{"updatedAt":4,"device":"pc","state":{}}');
    writeFileSync(path.join(dataDir, 'backup-1.json'), '{kaputt');
    writeFileSync(path.join(dataDir, 'notes.json'), '{}');
    const logs = [];

    let app = await startEphemeralServer({ dataDir, distDir, env: {}, log: (m) => logs.push(m) });
    try {
      assert.equal(await (await fetch(`${app.baseUrl}/sync/state.json`)).text(), state);
      assert.equal((await fetch(`${app.baseUrl}/sync/backup-3.json`)).status, 200);
      assert.equal((await fetch(`${app.baseUrl}/sync/backup-1.json`)).status, 404);
      assert.ok(logs.some((m) => m.includes('state.json')));
      assert.ok(existsSync(path.join(dataDir, 'state.json')), 'Originaldatei bleibt als Sicherung liegen');

      // Neuer Stand vom Gerät …
      const newer = JSON.stringify({ updatedAt: 9, device: 'handy', state: {} });
      await fetch(`${app.baseUrl}/sync/state.json`, { method: 'PUT', body: newer });
      await app.close();

      // … wird beim nächsten Start nicht von der alten Datei überschrieben
      app = await startEphemeralServer({ dataDir, distDir, env: {} });
      assert.equal(await (await fetch(`${app.baseUrl}/sync/state.json`)).text(), newer);
    } finally {
      await app.close();
      rmSync(dataDir, { recursive: true, force: true });
      rmSync(distDir, { recursive: true, force: true });
    }
  });

  it('öffnet bestehende schachatelier.sqlite abwärtskompatibel, wenn selfchess.sqlite noch fehlt', async () => {
    const dataDir = makeTempDir('selfchess-compat-');
    const distDir = makeTempDir('selfchess-dist-');
    writeFileSync(path.join(distDir, 'index.html'), '<!doctype html>');
    const legacyPath = path.join(dataDir, 'schachatelier.sqlite');
    writeFileSync(legacyPath, '');

    let app = await startEphemeralServer({ dataDir, distDir, env: {} });
    try {
      assert.equal(path.basename(app.db.dbPath), 'schachatelier.sqlite');
    } finally {
      await app.close();
      rmSync(dataDir, { recursive: true, force: true });
      rmSync(distDir, { recursive: true, force: true });
    }
  });
});
