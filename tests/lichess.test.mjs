// Tests der Lichess-Live-Integration gegen ein nachgebautes lichess.org (kein echtes Netz).
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, beforeEach, describe, it } from 'node:test';
import { createAppServer } from '../server/index.mjs';
import { validateTimeControl } from '../server/lichessLive.mjs';

const TOKEN = 'lip_test_token_abc';

function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
}

/** ndjson-Stream, den der Test selbst befüllt */
function controlledStream(signal) {
  let ctrl;
  const enc = new TextEncoder();
  const stream = new ReadableStream({
    start(c) {
      ctrl = c;
    },
  });
  signal?.addEventListener('abort', () => {
    try {
      ctrl.error(new DOMException('aborted', 'AbortError'));
    } catch {
      // schon zu
    }
  });
  return {
    response: new Response(stream, { status: 200, headers: { 'Content-Type': 'application/x-ndjson' } }),
    push: (obj) => ctrl.enqueue(enc.encode(`${JSON.stringify(obj)}\n`)),
    close: () => {
      try {
        ctrl.close();
      } catch {
        // schon zu
      }
    },
  };
}

async function waitFor(fn, ms = 3000) {
  const start = Date.now();
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() - start > ms) throw new Error('Zeitüberschreitung beim Warten');
    await new Promise((r) => setTimeout(r, 20));
  }
}

describe('Lichess-Integration', () => {
  let dataDir;
  let distDir;
  let app;
  let baseUrl;
  let calls;
  let routes;
  let eventStream;

  before(async () => {
    dataDir = mkdtempSync(path.join(os.tmpdir(), 'atelier-lichess-'));
    distDir = mkdtempSync(path.join(os.tmpdir(), 'atelier-dist-'));
    writeFileSync(path.join(distDir, 'index.html'), '<!doctype html>');
    app = createAppServer({
      dataDir,
      distDir,
      env: {},
      fetchImpl: async (url, init = {}) => {
        const u = new URL(String(url));
        const method = init.method || 'GET';
        calls.push({ method, url: u, init });
        const key = `${method} ${u.pathname}`;
        const handler = routes[key];
        if (!handler) throw new Error(`Unerwarteter Aufruf: ${key}`);
        return handler(u, init);
      },
    });
    await new Promise((r) => app.server.listen(0, '127.0.0.1', r));
    baseUrl = `http://127.0.0.1:${app.server.address().port}`;
  });

  after(async () => {
    await app.close();
    rmSync(dataDir, { recursive: true, force: true });
    rmSync(distDir, { recursive: true, force: true });
  });

  beforeEach(() => {
    calls = [];
    routes = {
      'GET /api/stream/event': (_u, init) => {
        eventStream = controlledStream(init.signal);
        return eventStream.response;
      },
    };
  });

  it('prüft Bedenkzeiten nach den Regeln der Board-API', () => {
    assert.throws(() => validateTimeControl({ time: 3, increment: 2 }, 'seek'), /Schnellschach/);
    assert.throws(() => validateTimeControl({ time: 1, increment: 0 }, 'challenge'), /Bullet/);
    assert.equal(validateTimeControl({ time: 3, increment: 2 }, 'challenge').speed, 'blitz');
    assert.equal(validateTimeControl({ time: 10, increment: 5 }, 'seek').speed, 'rapid');
    assert.equal(validateTimeControl({ days: 3 }, 'seek').speed, 'correspondence');
    assert.throws(() => validateTimeControl({ days: 4 }, 'seek'), /Fernschach/);
  });

  it('meldet ohne Token „nicht verbunden“ und lehnt Live-Aktionen ab', async () => {
    const s = await (await fetch(`${baseUrl}/api/lichess/status`)).json();
    assert.equal(s.configured, false);
    assert.equal(s.live.lock, false);
    const r = await fetch(`${baseUrl}/api/lichess/seek`, { method: 'POST', body: JSON.stringify({ time: 10, increment: 5 }) });
    assert.equal(r.status, 401);
  });

  it('OAuth: Weiterleitung mit PKCE und Token-Tausch', async () => {
    const start = await fetch(`${baseUrl}/api/lichess/oauth/start`, { redirect: 'manual' });
    assert.equal(start.status, 302);
    const loc = new URL(start.headers.get('location'));
    assert.equal(loc.origin + loc.pathname, 'https://lichess.org/oauth');
    assert.equal(loc.searchParams.get('code_challenge_method'), 'S256');
    assert.equal(loc.searchParams.get('client_id'), 'schachatelier');
    assert.equal(loc.searchParams.get('redirect_uri'), `${baseUrl}/api/lichess/oauth/callback`);
    assert.match(loc.searchParams.get('scope'), /board:play/);
    const state = loc.searchParams.get('state');

    routes['POST /api/token'] = (_u, init) => {
      const body = new URLSearchParams(init.body);
      assert.equal(body.get('grant_type'), 'authorization_code');
      assert.equal(body.get('code'), 'abc123');
      assert.ok(body.get('code_verifier').length >= 43);
      return json({ token_type: 'Bearer', access_token: TOKEN, expires_in: 31536000 });
    };
    const cb = await fetch(`${baseUrl}/api/lichess/oauth/callback?code=abc123&state=${state}`, { redirect: 'manual' });
    assert.equal(cb.status, 302);
    assert.equal(cb.headers.get('location'), '/lichess?oauth=ok');
    assert.equal(app.db.getSecret('lichess_token'), TOKEN);

    // Ein zweites Mal mit demselben state geht nicht
    const again = await fetch(`${baseUrl}/api/lichess/oauth/callback?code=abc123&state=${state}`, { redirect: 'manual' });
    assert.match(again.headers.get('location'), /oauth=error/);
  });

  it('liefert Konto, Wertungen und fehlende Berechtigungen', async () => {
    app.db.setSecret('lichess_token', TOKEN);
    routes['POST /api/token/test'] = () => json({ [TOKEN]: { userId: 'tester', scopes: 'board:play,challenge:read,challenge:write,puzzle:read', expires: null } });
    routes['GET /api/account'] = (_u, init) => {
      assert.equal(init.headers.Authorization, `Bearer ${TOKEN}`);
      assert.match(init.headers['User-Agent'], /Schachatelier/);
      return json({ id: 'tester', username: 'Tester', perfs: { blitz: { games: 10, rating: 1650, rd: 60, prog: 12 } } });
    };
    const s = await (await fetch(`${baseUrl}/api/lichess/status?fresh=1`)).json();
    assert.equal(s.configured, true);
    assert.equal(s.valid, true);
    assert.equal(s.account.username, 'Tester');
    assert.equal(s.account.perfs.blitz.rating, 1650);
    assert.deepEqual(s.missingScopes, ['puzzle:write', 'study:read', 'study:write']);
  });

  it('Live-Kanal: Status per SSE, Fair-Play-Sperre während einer Echtzeitpartie', async () => {
    app.db.setSecret('lichess_token', TOKEN);
    const ctrl = new AbortController();
    const sse = await fetch(`${baseUrl}/api/lichess/events`, { signal: ctrl.signal });
    assert.equal(sse.headers.get('content-type'), 'text/event-stream; charset=utf-8');
    const reader = sse.body.getReader();
    const first = new TextDecoder().decode((await reader.read()).value);
    assert.match(first, /verbunden|event: status/);

    await waitFor(() => eventStream);
    eventStream.push({ type: 'gameStart', game: { gameId: 'abcdefgh', fullId: 'abcdefghWXYZ', color: 'white', speed: 'rapid', isMyTurn: true } });
    await waitFor(async () => (await (await fetch(`${baseUrl}/api/lichess/status`)).json()).live.lock);

    const tutor = await fetch(`${baseUrl}/api/tutor/ask`, { method: 'POST', body: JSON.stringify({ fen: 'x', question: 'Was nun?' }) });
    assert.equal(tutor.status, 423);
    assert.match((await tutor.json()).error, /Fair-Play/);
    const explore = await fetch(`${baseUrl}/api/lichess/explore?fen=x`);
    assert.equal(explore.status, 423);

    eventStream.push({ type: 'gameFinish', game: { gameId: 'abcdefgh', color: 'white', speed: 'rapid' } });
    await waitFor(async () => !(await (await fetch(`${baseUrl}/api/lichess/status`)).json()).live.lock);

    // Fernschach sperrt nicht
    eventStream.push({ type: 'gameStart', game: { gameId: 'corresp1', color: 'black', speed: 'correspondence' } });
    await waitFor(async () => (await (await fetch(`${baseUrl}/api/lichess/status`)).json()).live.games.length === 1);
    assert.equal((await (await fetch(`${baseUrl}/api/lichess/status`)).json()).live.lock, false);

    ctrl.abort();
  });

  it('Gegnersuche: Blitz wird abgelehnt, Schnellschach startet und lässt sich abbrechen', async () => {
    app.db.setSecret('lichess_token', TOKEN);
    const bad = await fetch(`${baseUrl}/api/lichess/seek`, { method: 'POST', body: JSON.stringify({ time: 5, increment: 3 }) });
    assert.equal(bad.status, 400);

    let seekStream;
    routes['POST /api/board/seek'] = (_u, init) => {
      const body = new URLSearchParams(init.body);
      assert.equal(body.get('time'), '10');
      assert.equal(body.get('increment'), '5');
      assert.equal(body.get('rated'), 'true');
      seekStream = controlledStream(init.signal);
      return seekStream.response;
    };
    const ok = await fetch(`${baseUrl}/api/lichess/seek`, { method: 'POST', body: JSON.stringify({ time: 10, increment: 5, rated: true }) });
    assert.equal(ok.status, 200);
    const st = await (await fetch(`${baseUrl}/api/lichess/status`)).json();
    assert.equal(st.live.seek.time, 10);
    const dup = await fetch(`${baseUrl}/api/lichess/seek`, { method: 'POST', body: JSON.stringify({ time: 10, increment: 5 }) });
    assert.equal(dup.status, 409);
    await fetch(`${baseUrl}/api/lichess/seek`, { method: 'DELETE' });
    assert.equal((await (await fetch(`${baseUrl}/api/lichess/status`)).json()).live.seek, null);
  });

  it('Herausforderung an einen Freund und gegen die KI', async () => {
    app.db.setSecret('lichess_token', TOKEN);
    let chStream;
    routes['POST /api/challenge/freund_1'] = (_u, init) => {
      const body = new URLSearchParams(init.body);
      assert.equal(body.get('clock.limit'), '180');
      assert.equal(body.get('clock.increment'), '2');
      assert.equal(body.get('keepAliveStream'), 'true');
      chStream = controlledStream(init.signal);
      queueMicrotask(() => chStream.push({ id: 'chall001', url: 'https://lichess.org/chall001', status: 'created', direction: 'out' }));
      return chStream.response;
    };
    const r = await (await fetch(`${baseUrl}/api/lichess/challenge`, { method: 'POST', body: JSON.stringify({ username: 'freund_1', time: 3, increment: 2, rated: false, color: 'white' }) })).json();
    assert.equal(r.challenge.id, 'chall001');
    assert.equal((await (await fetch(`${baseUrl}/api/lichess/status`)).json()).live.challenges[0].id, 'chall001');
    chStream.push({ done: 'declined' });
    await waitFor(async () => (await (await fetch(`${baseUrl}/api/lichess/status`)).json()).live.challenges.length === 0);

    routes['POST /api/challenge/ai'] = (_u, init) => {
      const body = new URLSearchParams(init.body);
      assert.equal(body.get('level'), '4');
      return json({ id: 'aigame01', status: { name: 'started' } }, 201);
    };
    const ai = await (await fetch(`${baseUrl}/api/lichess/challenge/ai`, { method: 'POST', body: JSON.stringify({ level: 4, time: 5, increment: 3, color: 'black' }) })).json();
    assert.equal(ai.gameId, 'aigame01');
    const badAi = await fetch(`${baseUrl}/api/lichess/challenge/ai`, { method: 'POST', body: JSON.stringify({ level: 9, time: 5, increment: 3 }) });
    assert.equal(badAi.status, 400);
  });

  it('Partie: Stream wird weitergereicht, Züge gehen an die Board-API', async () => {
    app.db.setSecret('lichess_token', TOKEN);
    let gameStream;
    routes['GET /api/board/game/stream/abcdefgh'] = (_u, init) => {
      gameStream = controlledStream(init.signal);
      queueMicrotask(() =>
        gameStream.push({
          type: 'gameFull',
          id: 'abcdefgh',
          speed: 'rapid',
          rated: true,
          createdAt: 1,
          white: { id: 'tester', name: 'Tester', rating: 1500 },
          black: { id: 'gegner', name: 'Gegner', rating: 1510 },
          initialFen: 'startpos',
          clock: { initial: 600000, increment: 5000 },
          state: { type: 'gameState', moves: '', wtime: 600000, btime: 600000, winc: 5000, binc: 5000, status: 'started' },
        }),
      );
      return gameStream.response;
    };
    routes['POST /api/board/game/abcdefgh/move/e2e4'] = (_u, init) => {
      assert.equal(init.headers.Authorization, `Bearer ${TOKEN}`);
      return json({ ok: true });
    };
    const ctrl = new AbortController();
    const sse = await fetch(`${baseUrl}/api/lichess/game/abcdefgh/stream`, { signal: ctrl.signal });
    const reader = sse.body.getReader();
    let text = '';
    await waitFor(async () => {
      const { value } = await reader.read();
      text += new TextDecoder().decode(value);
      return text.includes('event: gameFull');
    });
    assert.match(text, /"initialFen":"startpos"/);

    const mv = await fetch(`${baseUrl}/api/lichess/game/abcdefgh/move`, { method: 'POST', body: JSON.stringify({ uci: 'e2e4' }) });
    assert.equal(mv.status, 200);
    const badMove = await fetch(`${baseUrl}/api/lichess/game/abcdefgh/move`, { method: 'POST', body: JSON.stringify({ uci: 'zz99' }) });
    assert.equal(badMove.status, 400);

    gameStream.push({ type: 'gameState', moves: 'e2e4', wtime: 599000, btime: 600000, winc: 5000, binc: 5000, status: 'started' });
    await waitFor(async () => {
      const { value } = await reader.read();
      text += new TextDecoder().decode(value);
      return text.includes('event: gameState');
    });
    ctrl.abort();
  });

  it('Aufgaben-Ergebnisse und Studien-Export gehen an Lichess', async () => {
    app.db.setSecret('lichess_token', TOKEN);
    routes['POST /api/puzzle/batch/mix'] = (_u, init) => {
      const body = JSON.parse(init.body);
      assert.deepEqual(body, { solutions: [{ id: 'abc12', win: true, rated: true }] });
      return json({ rounds: [{ id: 'abc12', win: true, ratingDiff: 9 }], glicko: { rating: 1820, deviation: 70 } });
    };
    const solved = await (await fetch(`${baseUrl}/api/lichess/puzzles/solve`, { method: 'POST', body: JSON.stringify({ angle: 'mix', solutions: [{ id: 'abc12', win: true, rated: true }] }) })).json();
    assert.equal(solved.rounds[0].ratingDiff, 9);

    const imported = [];
    routes['POST /api/study'] = (_u, init) => {
      const body = new URLSearchParams(init.body);
      assert.equal(body.get('visibility'), 'private');
      return json({ id: 'study001' });
    };
    routes['POST /api/study/study001/import-pgn'] = (_u, init) => {
      imported.push(new URLSearchParams(init.body).get('name'));
      return json({ chapters: [] });
    };
    const st = await (
      await fetch(`${baseUrl}/api/lichess/study`, {
        method: 'POST',
        body: JSON.stringify({ name: 'Italienisch', chapters: [{ name: 'Giuoco Piano', pgn: '1. e4 e5 *', orientation: 'white' }, { name: 'Evans', pgn: '1. e4 e5 2. Nf3 *', orientation: 'white' }] }),
      })
    ).json();
    assert.equal(st.url, 'https://lichess.org/study/study001');
    assert.equal(st.imported, 2);
    assert.deepEqual(imported, ['Giuoco Piano', 'Evans']);
  });
});
