// Live-Verbindung zu Lichess: Ereignis-Stream, Gegnersuche, Herausforderungen und laufende Partien (Board-API).
// Der Server hält die Verbindungen und verteilt sie per Server-Sent-Events an alle offenen Geräte –
// der Lichess-Token verlässt den Server dabei nie.

import { LICHESS_TOKEN_SECRET, httpError, lichessFetch, ndjson, openStream, sleep, speedOf } from './lichessApi.mjs';

const GAME_ID_RE = /^[a-zA-Z0-9]{8}$/;
const CHALLENGE_ID_RE = /^[a-zA-Z0-9]{8}$/;
const USERNAME_RE = /^[a-zA-Z0-9_-]{2,30}$/;
const UCI_RE = /^[a-h][1-8][a-h][1-8][qrbn]?$/;
const CORRESPONDENCE_DAYS = [1, 2, 3, 5, 7, 10, 14];
const FINISHED = new Set(['aborted', 'mate', 'resign', 'stalemate', 'timeout', 'draw', 'outoftime', 'cheat', 'noStart', 'unknownFinish', 'insufficientMaterialClaim', 'variantEnd']);
const IDLE_STOP_MS = 60_000;

export function validateGameId(id) {
  if (!GAME_ID_RE.test(String(id || ''))) throw httpError(400, 'Ungültige Partie-ID');
  return id;
}

function bool(v) {
  return v === true || v === 'true' || v === 1 || v === '1';
}

function colorParam(c) {
  return c === 'white' || c === 'black' ? c : 'random';
}

/**
 * Prüft Bedenkzeiten gegen die Regeln der Board-API:
 * Gegnersuche nur Schnellschach, klassisch und Fernschach – Blitz nur bei direkten Herausforderungen und gegen die KI.
 */
export function validateTimeControl({ time, increment, days }, kind) {
  if (days !== undefined && days !== null && days !== '') {
    const d = Number(days);
    if (!CORRESPONDENCE_DAYS.includes(d)) throw httpError(400, 'Fernschach: erlaubt sind 1, 2, 3, 5, 7, 10 oder 14 Tage pro Zug.');
    return { days: d, speed: 'correspondence' };
  }
  const minutes = Number(time);
  const inc = Number(increment);
  if (!Number.isFinite(minutes) || !Number.isFinite(inc) || minutes < 0 || minutes > 180 || inc < 0 || inc > 180) {
    throw httpError(400, 'Ungültige Bedenkzeit.');
  }
  const limit = Math.round(minutes * 60);
  const speed = speedOf(limit, inc);
  if (kind === 'seek' && (speed === 'ultraBullet' || speed === 'bullet' || speed === 'blitz')) {
    throw httpError(400, 'Lichess erlaubt bei der Gegnersuche über die Board-API nur Schnellschach, klassisch oder Fernschach (mindestens z. B. 10+0 oder 8+2).');
  }
  if (kind !== 'seek' && (speed === 'ultraBullet' || speed === 'bullet')) {
    throw httpError(400, 'Bullet ist über die Board-API nicht erlaubt – mindestens Blitz (z. B. 3+2).');
  }
  if (kind !== 'seek') {
    const ok = [0, 15, 30, 45, 60, 90].includes(limit) || (limit % 60 === 0 && limit <= 10800);
    if (!ok) throw httpError(400, 'Ungültige Grundzeit für eine Herausforderung.');
    if (kind === 'ai' && inc > 60) throw httpError(400, 'Gegen die Lichess-KI sind höchstens 60 Sekunden Inkrement erlaubt.');
  }
  return { minutes, limit, increment: inc, speed };
}

export function createLichessLive({ db, fetchImpl, log = () => {} }) {
  const life = new AbortController();
  const subs = new Set(); // SSE-Sender für den globalen Status
  const state = {
    connected: false,
    error: null,
    games: new Map(), // gameId -> GameEventInfo
    challenges: new Map(), // challengeId -> ChallengeJson
    seek: null, // { time, increment, days, rated, startedAt }
  };
  let eventCtrl = null;
  let eventRunning = false;
  let connectedAt = 0;
  let idleTimer = null;
  let seekCtrl = null;
  const outgoing = new Map(); // challengeId -> AbortController (keepAliveStream)
  const hubs = new Map(); // gameId -> Partie-Verteiler

  const token = () => db.getSecret(LICHESS_TOKEN_SECRET);
  const requireToken = () => {
    const t = token();
    if (!t) throw httpError(401, 'Lichess ist nicht verbunden.');
    return t;
  };

  function snapshot() {
    return {
      connected: state.connected,
      error: state.error,
      lock: lock(),
      games: [...state.games.values()],
      challenges: [...state.challenges.values()],
      seek: state.seek,
    };
  }

  function broadcast(event, data) {
    for (const send of subs) send(event, data);
  }
  const pushStatus = () => broadcast('status', snapshot());

  /** Fair-Play-Sperre: eine laufende Echtzeit-Partie (kein Fernschach) */
  function lock() {
    for (const g of state.games.values()) {
      if (g.speed !== 'correspondence') return true;
    }
    return false;
  }

  function wanted() {
    if (life.signal.aborted || !token()) return false;
    return subs.size > 0 || !!state.seek || outgoing.size > 0 || [...hubs.values()].some((h) => h.subs.size > 0);
  }

  function scheduleIdleStop() {
    clearTimeout(idleTimer);
    if (life.signal.aborted) return;
    idleTimer = setTimeout(() => {
      if (!wanted()) eventCtrl?.abort();
    }, IDLE_STOP_MS);
    idleTimer.unref?.();
  }

  function onEvent(ev) {
    switch (ev?.type) {
      case 'gameStart': {
        const g = ev.game || {};
        const id = g.gameId || g.id;
        if (!id) return;
        const initial = Date.now() - connectedAt < 3000;
        state.games.set(id, { ...g, gameId: id });
        broadcast('gameStart', { game: { ...g, gameId: id }, initial });
        pushStatus();
        return;
      }
      case 'gameFinish': {
        const g = ev.game || {};
        const id = g.gameId || g.id;
        if (id) state.games.delete(id);
        broadcast('gameFinish', { game: { ...g, gameId: id } });
        pushStatus();
        return;
      }
      case 'challenge': {
        const c = ev.challenge;
        if (!c?.id) return;
        state.challenges.set(c.id, c);
        broadcast('challenge', { challenge: c });
        pushStatus();
        return;
      }
      case 'challengeCanceled':
      case 'challengeDeclined': {
        const c = ev.challenge;
        if (c?.id) state.challenges.delete(c.id);
        broadcast(ev.type, { challenge: c });
        pushStatus();
        return;
      }
      default:
    }
  }

  async function runEvents() {
    if (eventRunning) return;
    eventRunning = true;
    let retry = 0;
    try {
      while (wanted()) {
        eventCtrl = new AbortController();
        const ctrl = eventCtrl;
        try {
          const res = await openStream(fetchImpl, '/api/stream/event', { token: token(), signal: ctrl.signal });
          state.connected = true;
          state.error = null;
          connectedAt = Date.now();
          state.games.clear();
          state.challenges.clear();
          retry = 0;
          pushStatus();
          for await (const ev of ndjson(res)) onEvent(ev);
        } catch (err) {
          if (!ctrl.signal.aborted) {
            state.error = err?.status === 401 ? 'Lichess hat den Token abgelehnt – bitte neu verbinden.' : err?.message || 'Verbindung zu Lichess unterbrochen.';
            log(`Lichess-Ereignisstrom: ${state.error}`);
            if (err?.status === 401) {
              state.connected = false;
              pushStatus();
              break;
            }
            if (err?.status === 429) await sleep(60_000, life.signal);
          }
        }
        state.connected = false;
        pushStatus();
        if (!wanted()) break;
        await sleep(Math.min(30_000, 1500 * 2 ** retry++), life.signal);
      }
    } finally {
      eventRunning = false;
      eventCtrl = null;
    }
  }

  function ensureEvents() {
    clearTimeout(idleTimer);
    if (!eventRunning && wanted()) void runEvents();
  }

  // ---------- globale Statusabos ----------
  function subscribe(send) {
    subs.add(send);
    send('status', snapshot());
    ensureEvents();
    return () => {
      subs.delete(send);
      if (!wanted()) scheduleIdleStop();
    };
  }

  // ---------- Gegnersuche ----------
  async function startSeek(params = {}) {
    const t = requireToken();
    if (state.seek) throw httpError(409, 'Es läuft schon eine Gegnersuche.');
    const tc = validateTimeControl(params, 'seek');
    const rated = bool(params.rated);
    const form = { rated, variant: 'standard' };
    if (tc.days) form.days = tc.days;
    else {
      form.time = tc.minutes;
      form.increment = tc.increment;
      if (params.color === 'white' || params.color === 'black') form.color = params.color;
    }
    if (typeof params.ratingRange === 'string' && /^\d{3,4}-\d{3,4}$/.test(params.ratingRange)) form.ratingRange = params.ratingRange;

    state.seek = { time: tc.minutes ?? null, increment: tc.increment ?? null, days: tc.days ?? null, rated, speed: tc.speed, startedAt: Date.now() };
    // Zuerst den Ereignisstrom öffnen, damit der Partiestart nicht verpasst wird
    ensureEvents();
    const ctrl = new AbortController();
    seekCtrl = ctrl;
    let res;
    try {
      res = await openStream(fetchImpl, '/api/board/seek', { token: t, method: 'POST', form, signal: ctrl.signal });
    } catch (err) {
      if (seekCtrl === ctrl) {
        seekCtrl = null;
        state.seek = null;
        pushStatus();
      }
      if (ctrl.signal.aborted) throw httpError(499, 'Suche abgebrochen');
      throw err;
    }
    if (tc.days) {
      // Fernschach-Gesuche bleiben auf Lichess bestehen, bis jemand annimmt
      let id = null;
      try {
        const body = await res.json();
        id = body?.id ?? null;
      } catch {
        // egal
      }
      if (seekCtrl === ctrl) {
        seekCtrl = null;
        state.seek = null;
      }
      pushStatus();
      return { ok: true, correspondence: true, id };
    }
    pushStatus();
    void (async () => {
      try {
        for await (const _ of ndjson(res)) {
          // Lichess schickt nur leere Keep-alive-Zeilen
        }
      } catch {
        // abgebrochen
      } finally {
        if (seekCtrl === ctrl) {
          seekCtrl = null;
          state.seek = null;
          pushStatus();
        }
      }
    })();
    return { ok: true, seek: state.seek };
  }

  function cancelSeek() {
    seekCtrl?.abort();
    seekCtrl = null;
    state.seek = null;
    pushStatus();
    return { ok: true };
  }

  // ---------- Herausforderungen ----------
  async function challengeUser(params = {}) {
    const t = requireToken();
    const username = String(params.username || '').trim();
    if (!USERNAME_RE.test(username)) throw httpError(400, 'Ungültiger Lichess-Benutzername.');
    const tc = validateTimeControl(params, 'challenge');
    const form = { rated: bool(params.rated), color: colorParam(params.color), variant: 'standard', keepAliveStream: true };
    if (tc.days) form.days = tc.days;
    else {
      form['clock.limit'] = tc.limit;
      form['clock.increment'] = tc.increment;
    }
    ensureEvents();
    const ctrl = new AbortController();
    const res = await openStream(fetchImpl, `/api/challenge/${encodeURIComponent(username)}`, { token: t, method: 'POST', form, signal: ctrl.signal });
    const it = ndjson(res);
    let first = null;
    try {
      const r = await it.next();
      first = r.done ? null : r.value;
    } catch {
      first = null;
    }
    const challenge = first?.challenge ?? first;
    const id = challenge?.id;
    if (id) {
      outgoing.set(id, ctrl);
      if (!state.challenges.has(id)) state.challenges.set(id, { ...challenge, direction: 'out' });
      pushStatus();
    }
    void (async () => {
      try {
        for await (const msg of it) {
          if (msg?.done) break;
        }
      } catch {
        // abgebrochen
      } finally {
        if (id) {
          outgoing.delete(id);
          state.challenges.delete(id);
          pushStatus();
        }
        ctrl.abort();
        if (!wanted()) scheduleIdleStop();
      }
    })();
    return { ok: true, challenge };
  }

  async function challengeAi(params = {}) {
    const t = requireToken();
    const level = Math.round(Number(params.level));
    if (!(level >= 1 && level <= 8)) throw httpError(400, 'Die Lichess-KI hat die Stufen 1 bis 8.');
    const tc = validateTimeControl(params, 'ai');
    const form = { level, color: colorParam(params.color), variant: 'standard' };
    if (tc.days) form.days = tc.days;
    else {
      form['clock.limit'] = tc.limit;
      form['clock.increment'] = tc.increment;
    }
    ensureEvents();
    const game = await lichessFetch(fetchImpl, '/api/challenge/ai', { method: 'POST', token: t, form });
    return { ok: true, gameId: game?.id ?? null, game };
  }

  async function challengeAction(id, action) {
    const t = requireToken();
    if (!CHALLENGE_ID_RE.test(String(id || ''))) throw httpError(400, 'Ungültige Herausforderung.');
    if (!['accept', 'decline', 'cancel'].includes(action)) throw httpError(400, 'Unbekannte Aktion.');
    const form = action === 'decline' ? { reason: 'generic' } : undefined;
    await lichessFetch(fetchImpl, `/api/challenge/${id}/${action}`, { method: 'POST', token: t, form });
    if (action === 'cancel') {
      outgoing.get(id)?.abort();
      outgoing.delete(id);
    }
    state.challenges.delete(id);
    pushStatus();
    return { ok: true };
  }

  // ---------- laufende Partien (Board-API) ----------
  function hubView(hub) {
    return { full: hub.full, chat: hub.chat.slice(-60), gone: hub.gone };
  }

  async function runHub(gameId, hub) {
    if (hub.running) return;
    hub.running = true;
    let retry = 0;
    try {
      while (hub.subs.size > 0 && !hub.ended && !life.signal.aborted && token()) {
        hub.ctrl = new AbortController();
        const ctrl = hub.ctrl;
        try {
          const res = await openStream(fetchImpl, `/api/board/game/stream/${gameId}`, { token: token(), signal: ctrl.signal });
          retry = 0;
          for await (const ev of ndjson(res)) {
            if (ev?.type === 'gameFull') {
              hub.full = ev;
              hub.gone = null;
              for (const send of hub.subs) send('gameFull', hubView(hub));
              if (FINISHED.has(ev.state?.status)) hub.ended = true;
            } else if (ev?.type === 'gameState') {
              if (hub.full) hub.full = { ...hub.full, state: ev };
              for (const send of hub.subs) send('gameState', ev);
              if (FINISHED.has(ev.status)) hub.ended = true;
            } else if (ev?.type === 'chatLine') {
              hub.chat.push({ username: ev.username, text: ev.text, room: ev.room, at: Date.now() });
              if (hub.chat.length > 200) hub.chat.splice(0, hub.chat.length - 200);
              for (const send of hub.subs) send('chatLine', ev);
            } else if (ev?.type === 'opponentGone') {
              hub.gone = ev;
              for (const send of hub.subs) send('opponentGone', ev);
            }
          }
        } catch (err) {
          if (!ctrl.signal.aborted) {
            if (err?.status === 404 || err?.status === 400) {
              for (const send of hub.subs) send('error', { message: 'Diese Partie gibt es nicht oder du spielst nicht mit.' });
              hub.ended = true;
              break;
            }
            for (const send of hub.subs) send('error', { message: err?.message || 'Verbindung zur Partie unterbrochen – verbinde neu …', retry: true });
          }
        }
        if (hub.ended || hub.subs.size === 0) break;
        await sleep(Math.min(15_000, 1000 * 2 ** retry++), life.signal);
      }
    } finally {
      hub.running = false;
      hub.ctrl = null;
    }
  }

  function subscribeGame(gameId, send) {
    validateGameId(gameId);
    let hub = hubs.get(gameId);
    if (!hub) {
      hub = { subs: new Set(), full: null, chat: [], gone: null, ctrl: null, running: false, ended: false, dropTimer: null };
      hubs.set(gameId, hub);
    }
    clearTimeout(hub.dropTimer);
    hub.subs.add(send);
    if (hub.full) send('gameFull', hubView(hub));
    if (!token()) send('error', { message: 'Lichess ist nicht verbunden.' });
    else {
      // Bei beendeten Partien den Stand neu holen (z. B. nach einem Neustart)
      if (hub.ended && !hub.running) hub.ended = false;
      void runHub(gameId, hub);
    }
    ensureEvents();
    return () => {
      hub.subs.delete(send);
      if (hub.subs.size === 0) {
        hub.dropTimer = setTimeout(() => {
          if (hub.subs.size === 0) {
            hub.ctrl?.abort();
            hubs.delete(gameId);
          }
        }, 15_000);
        hub.dropTimer.unref?.();
      }
      if (!wanted()) scheduleIdleStop();
    };
  }

  async function gameAction(gameId, action, arg) {
    const t = requireToken();
    validateGameId(gameId);
    let path;
    let form;
    switch (action) {
      case 'move': {
        const uci = String(arg || '').toLowerCase();
        if (!UCI_RE.test(uci)) throw httpError(400, 'Ungültiger Zug.');
        path = `/api/board/game/${gameId}/move/${uci}`;
        break;
      }
      case 'resign':
      case 'abort':
      case 'claim-victory':
      case 'claim-draw':
        path = `/api/board/game/${gameId}/${action}`;
        break;
      case 'draw':
      case 'takeback': {
        const accept = arg === true || arg === 'yes' ? 'yes' : 'no';
        path = `/api/board/game/${gameId}/${action}/${accept}`;
        break;
      }
      case 'chat': {
        const text = String(arg || '').trim().slice(0, 140);
        if (!text) throw httpError(400, 'Leere Nachricht.');
        path = `/api/board/game/${gameId}/chat`;
        form = { room: 'player', text };
        break;
      }
      default:
        throw httpError(400, 'Unbekannte Aktion.');
    }
    await lichessFetch(fetchImpl, path, { method: 'POST', token: t, form });
    return { ok: true };
  }

  /** Nach Token-Wechsel alles neu aufbauen */
  function reset() {
    seekCtrl?.abort();
    seekCtrl = null;
    state.seek = null;
    for (const c of outgoing.values()) c.abort();
    outgoing.clear();
    for (const hub of hubs.values()) {
      hub.ctrl?.abort();
      hub.full = null;
      hub.ended = false;
    }
    eventCtrl?.abort();
    state.games.clear();
    state.challenges.clear();
    state.connected = false;
    state.error = null;
    pushStatus();
    setTimeout(() => {
      ensureEvents();
      for (const [id, hub] of hubs) if (hub.subs.size) void runHub(id, hub);
    }, 50);
  }

  function close() {
    life.abort();
    clearTimeout(idleTimer);
    seekCtrl?.abort();
    for (const c of outgoing.values()) c.abort();
    for (const hub of hubs.values()) {
      clearTimeout(hub.dropTimer);
      hub.ctrl?.abort();
    }
    eventCtrl?.abort();
  }

  return {
    snapshot,
    lock,
    subscribe,
    startSeek,
    cancelSeek,
    challengeUser,
    challengeAi,
    challengeAction,
    subscribeGame,
    gameAction,
    reset,
    close,
  };
}
