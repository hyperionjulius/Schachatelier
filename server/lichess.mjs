import { EXPLORER_URL, LICHESS_TOKEN_SECRET, REQUEST_TIMEOUT_MS, USER_AGENT, httpError, lichessFetch } from './lichessApi.mjs';

const EXPLORER_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const RATINGS_TTL_MS = 60 * 60 * 1000; // 1 hour
const ACCOUNT_TTL_MS = 60 * 1000; // 1 minute

async function fetchJsonWithTimeout(fetchImpl, url, headers = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await fetchImpl(url, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'User-Agent': USER_AGENT,
        ...headers,
      },
      signal: controller.signal,
    });
    if (!res.ok) {
      const err = new Error(`Lichess API error: HTTP ${res.status}`);
      err.status = res.status;
      throw err;
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

export function createLichessClient({ db, fetchImpl = globalThis.fetch }) {
  let accountCache = null;
  const requireToken = () => {
    const t = db.getSecret(LICHESS_TOKEN_SECRET);
    if (!t) throw httpError(401, 'Lichess ist nicht verbunden.');
    return t;
  };
  return {
    async explore({ fen, db: database = 'masters', speeds = '', ratings = '' } = {}) {
      const cleanFen = String(fen || '').trim();
      if (!cleanFen) {
        const err = new Error('Missing required parameter: fen');
        err.status = 400;
        throw err;
      }

      const targetDb = database === 'lichess' ? 'lichess' : 'masters';
      const cleanSpeeds = String(speeds || '').trim();
      const cleanRatings = String(ratings || '').trim();
      const cacheKey = `lichess:explore:${targetDb}:${cleanFen}:${cleanSpeeds}:${cleanRatings}`;

      const cached = db.getCache(cacheKey);
      const now = Date.now();
      if (cached && now - cached.updated < EXPLORER_TTL_MS) {
        try {
          return { data: JSON.parse(cached.value), cached: true, stale: false, notice: null };
        } catch {
          // ignore corrupted cache entry and refetch
        }
      }

      const params = new URLSearchParams({ fen: cleanFen });
      const headers = {};
      if (targetDb === 'lichess') {
        if (cleanSpeeds) params.set('speeds', cleanSpeeds);
        if (cleanRatings) params.set('ratings', cleanRatings);
        const token = db.getSecret(LICHESS_TOKEN_SECRET);
        if (token) {
          headers.Authorization = `Bearer ${token}`;
        }
      }

      const url = `${EXPLORER_URL}/${targetDb}?${params.toString()}`;

      try {
        const data = await fetchJsonWithTimeout(fetchImpl, url, headers);
        db.setCache(cacheKey, data);
        return { data, cached: false, stale: false, notice: null };
      } catch (err) {
        if (cached) {
          try {
            return {
              data: JSON.parse(cached.value),
              cached: true,
              stale: true,
              notice: 'Lichess Explorer nicht erreichbar – zwischengespeicherte Daten verwendet.',
            };
          } catch {
            // fall through
          }
        }
        throw err;
      }
    },

    async ratingHistory(username) {
      const cleanUser = String(username || '').trim();
      if (!cleanUser || !/^[a-zA-Z0-9_-]{1,40}$/.test(cleanUser)) {
        const err = new Error('Invalid or missing Lichess username');
        err.status = 400;
        throw err;
      }

      const cacheKey = `lichess:ratings:${cleanUser.toLowerCase()}`;
      const cached = db.getCache(cacheKey);
      const now = Date.now();
      if (cached && now - cached.updated < RATINGS_TTL_MS) {
        try {
          return { data: JSON.parse(cached.value), cached: true, stale: false, notice: null };
        } catch {
          // refetch
        }
      }

      const headers = {};
      const token = db.getSecret(LICHESS_TOKEN_SECRET);
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }

      const url = `https://lichess.org/api/user/${encodeURIComponent(cleanUser)}/rating-history`;

      try {
        const data = await fetchJsonWithTimeout(fetchImpl, url, headers);
        db.setCache(cacheKey, data);
        return { data, cached: false, stale: false, notice: null };
      } catch (err) {
        if (cached) {
          try {
            return {
              data: JSON.parse(cached.value),
              cached: true,
              stale: true,
              notice: 'Lichess nicht erreichbar – zwischengespeicherte Wertungsdaten verwendet.',
            };
          } catch {
            // fall through
          }
        }
        throw err;
      }
    },
    // ---------- Konto ----------
    /** Konto, Wertungen und Berechtigungen des verbundenen Tokens (1 Minute zwischengespeichert) */
    async account({ fresh = false } = {}) {
      const token = db.getSecret(LICHESS_TOKEN_SECRET);
      if (!token) return { configured: false };
      const cached = accountCache;
      if (!fresh && cached && cached.token === token && Date.now() - cached.at < ACCOUNT_TTL_MS) return cached.value;
      let scopes = null;
      try {
        const test = await lichessFetch(fetchImpl, '/api/token/test', { method: 'POST', text: token });
        const entry = test?.[token];
        if (entry === null) {
          const value = { configured: true, valid: false, error: 'Lichess kennt diesen Token nicht (abgelaufen oder widerrufen).' };
          accountCache = { token, at: Date.now(), value };
          return value;
        }
        scopes = typeof entry?.scopes === 'string' ? entry.scopes.split(',').filter(Boolean) : null;
      } catch {
        scopes = null;
      }
      const acc = await lichessFetch(fetchImpl, '/api/account', { token });
      const missing = scopes ? WANTED_SCOPES.filter((s) => !scopes.includes(s)) : [];
      const value = {
        configured: true,
        valid: true,
        account: {
          id: acc.id,
          username: acc.username,
          title: acc.title ?? null,
          url: acc.url ?? `https://lichess.org/@/${acc.username}`,
          perfs: acc.perfs ?? {},
          count: acc.count ?? null,
          createdAt: acc.createdAt ?? null,
          seenAt: acc.seenAt ?? null,
          playTime: acc.playTime ?? null,
        },
        scopes,
        missingScopes: missing,
        meta: db.getKv(TOKEN_META_KEY) ? safeJson(db.getKv(TOKEN_META_KEY)) : null,
      };
      accountCache = { token, at: Date.now(), value };
      return value;
    },

    clearAccountCache() {
      accountCache = null;
    },

    async playing() {
      const token = requireToken();
      return lichessFetch(fetchImpl, '/api/account/playing?nb=20', { token });
    },

    /** Eine Partie als JSON (für die Auswertung nach dem Spiel) */
    async exportGame(id) {
      if (!/^[a-zA-Z0-9]{8}$/.test(String(id || ''))) throw httpError(400, 'Ungültige Partie-ID');
      const token = db.getSecret(LICHESS_TOKEN_SECRET);
      return lichessFetch(fetchImpl, `/game/export/${id}?moves=true&opening=true&clocks=false&evals=false&pgnInJson=false`, { token: token || undefined });
    },

    // ---------- Aufgaben ----------
    async puzzleBatch({ angle = 'mix', difficulty = 'normal', nb = 10 } = {}) {
      const token = requireToken();
      const a = cleanAngle(angle);
      const d = ['easiest', 'easier', 'normal', 'harder', 'hardest'].includes(difficulty) ? difficulty : 'normal';
      const n = Math.max(1, Math.min(30, Math.round(Number(nb)) || 10));
      return lichessFetch(fetchImpl, `/api/puzzle/batch/${a}?nb=${n}&difficulty=${d}`, { token });
    },

    async puzzleSolve({ angle = 'mix', solutions = [], nb = 0 } = {}) {
      const token = requireToken();
      const a = cleanAngle(angle);
      const list = (Array.isArray(solutions) ? solutions : [])
        .filter((s) => s && /^[a-zA-Z0-9]{3,10}$/.test(String(s.id)))
        .slice(0, 50)
        .map((s) => ({ id: String(s.id), win: !!s.win, rated: s.rated !== false }));
      if (!list.length) throw httpError(400, 'Keine Lösungen übergeben.');
      const n = Math.max(0, Math.min(30, Math.round(Number(nb)) || 0));
      return lichessFetch(fetchImpl, `/api/puzzle/batch/${a}?nb=${n}`, { method: 'POST', token, json: { solutions: list } });
    },

    async puzzleDaily() {
      return lichessFetch(fetchImpl, '/api/puzzle/daily');
    },

    async puzzleDashboard(days = 30) {
      const token = requireToken();
      const d = Math.max(1, Math.min(90, Math.round(Number(days)) || 30));
      return lichessFetch(fetchImpl, `/api/puzzle/dashboard/${d}`, { token });
    },

    // ---------- Studien ----------
    /** Legt eine private Studie an und importiert jede Linie als eigenes Kapitel */
    async exportStudy({ name, chapters, visibility = 'private' } = {}) {
      const token = requireToken();
      const studyName = String(name || '').trim().slice(0, 100);
      if (studyName.length < 2) throw httpError(400, 'Die Studie braucht einen Namen.');
      const list = (Array.isArray(chapters) ? chapters : []).filter((c) => c && typeof c.pgn === 'string' && c.pgn.trim()).slice(0, 63);
      if (!list.length) throw httpError(400, 'Keine Kapitel zum Exportieren.');
      const vis = ['public', 'unlisted', 'private'].includes(visibility) ? visibility : 'private';
      const created = await lichessFetch(fetchImpl, '/api/study', {
        method: 'POST',
        token,
        form: { name: studyName, visibility: vis, computer: 'everyone', explorer: 'everyone', cloneable: 'everyone', shareable: 'everyone', chat: 'member', sticky: false },
      });
      const id = created?.id;
      if (!id) throw httpError(502, 'Lichess hat keine Studie angelegt.');
      let imported = 0;
      const failed = [];
      for (const c of list) {
        try {
          await lichessFetch(fetchImpl, `/api/study/${id}/import-pgn`, {
            method: 'POST',
            token,
            form: { pgn: c.pgn, name: String(c.name || 'Kapitel').slice(0, 100), orientation: c.orientation === 'black' ? 'black' : 'white', variant: 'standard' },
            timeout: 20_000,
          });
          imported++;
        } catch (err) {
          failed.push({ name: c.name, error: err.message });
          if (err.status === 429) break;
        }
      }
      return { id, url: `https://lichess.org/study/${id}`, imported, failed };
    },

    // ---------- TV ----------
    async tvChannels() {
      return lichessFetch(fetchImpl, '/api/tv/channels');
    },
  };
}

const TOKEN_META_KEY = 'lichess:token-meta';
export const WANTED_SCOPES = ['board:play', 'challenge:read', 'challenge:write', 'puzzle:read', 'puzzle:write', 'study:read', 'study:write'];

function safeJson(raw) {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function cleanAngle(angle) {
  const a = String(angle || 'mix').trim();
  if (!/^[a-zA-Z0-9_]{2,40}$/.test(a)) throw httpError(400, 'Ungültiges Aufgabenthema.');
  return a;
}

export function setTokenMeta(db, meta) {
  if (meta) db.setKv(TOKEN_META_KEY, JSON.stringify(meta));
  else db.deleteKv?.(TOKEN_META_KEY);
}

