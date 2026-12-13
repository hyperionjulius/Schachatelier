const EXPLORER_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const RATINGS_TTL_MS = 60 * 60 * 1000; // 1 hour
const REQUEST_TIMEOUT_MS = 10_000;
const LICHESS_TOKEN_SECRET = 'lichess_token';

async function fetchJsonWithTimeout(fetchImpl, url, headers = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await fetchImpl(url, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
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

      const url = `https://explorer.lichess.ovh/${targetDb}?${params.toString()}`;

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
  };
}
