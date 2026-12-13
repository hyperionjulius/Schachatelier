import { fromPgn } from '../chess/model.mjs';

const API = 'https://lichess.org';
const EXPLORER = 'https://explorer.lichess.org';
const FINISHED = new Set(['mate', 'resign', 'stalemate', 'timeout', 'draw', 'outoftime', 'cheat', 'noStart', 'variantEnd']);

export class Lichess {
  constructor(store, token) {
    this.store = store;
    this.token = token;
    this.tail = Promise.resolve();
    this.blockedUntil = 0;
  }

  serial(fn) {
    const next = this.tail.then(fn);
    this.tail = next.catch(() => {});
    return next;
  }

  async request(url, { accept = 'application/json', authenticated = true } = {}) {
    if (Date.now() < this.blockedUntil) throw new Error('Lichess begrenzt gerade Anfragen. Bitte versuche es in einer Minute erneut.');
    const token = authenticated ? this.token() : '';
    if (authenticated && !token) throw new Error('Verbinde zuerst deinen Lichess-Account.');
    const response = await fetch(url, {
      headers: { Accept: accept, ...(token && { Authorization: 'Bearer ' + token }), 'User-Agent': 'Schachatelier/0.1' },
      redirect: 'error',
      signal: AbortSignal.timeout(90_000),
    });
    if (response.status === 429) {
      this.blockedUntil = Date.now() + Math.max(60, Number(response.headers.get('retry-after')) || 0) * 1000;
      throw new Error('Lichess begrenzt gerade Anfragen. Bitte versuche es in einer Minute erneut.');
    }
    if (response.status === 401 && !authenticated) throw new Error('Lichess verlangt für diese Datenquelle eine Anmeldung.');
    if (!response.ok) throw new Error('Lichess meldet HTTP ' + response.status + '. Prüfe die Account-Verbindung.');
    return response;
  }

  profile() {
    return this.serial(async () => {
      const account = await (await this.request(API + '/api/account')).json();
      const username = account.username || account.id;
      if (!/^[\w-]{2,30}$/.test(username)) throw new Error('Lichess lieferte keinen gültigen Benutzernamen.');
      this.store.write('lichess-account', { username, perfs: account.perfs });
      return { username, perfs: account.perfs };
    });
  }

  sync(count = 100) {
    return this.serial(async () => {
      const { username } = this.store.read('lichess-account') || {};
      if (!username) throw new Error('Verbinde zuerst deinen Lichess-Account.');
      const checkpointKey = 'lichess-import-' + username.toLowerCase();
      const since = this.store.read(checkpointKey, 0);
      const params = new URLSearchParams({
        max: String(Math.max(1, Math.min(Number(count) || 100, 1000))), perfType: 'ultraBullet,bullet,blitz,rapid,classical,correspondence',
        ongoing: 'false', finished: 'true', pgnInJson: 'true', sort: since ? 'dateAsc' : 'dateDesc',
      });
      if (since) params.set('since', String(since));
      const response = await this.request(API + '/api/games/user/' + encodeURIComponent(username) + '?' + params, { accept: 'application/x-ndjson' });
      let tail = '', imported = 0, latest = since;
      const decoder = new TextDecoder();
      const save = line => {
        if (!line.trim()) return;
        const game = JSON.parse(line);
        if (!FINISHED.has(game.status) || !game.pgn || game.variant !== 'standard') return;
        const [parsed] = fromPgn(game.pgn, 1);
        const playedAt = Number(game.createdAt) || 0;
        this.store.saveGame({ ...parsed, id: 'lichess:' + game.id, source: 'Lichess', playedAt });
        imported++;
        latest = Math.max(latest, playedAt);
      };
      for await (const chunk of response.body) {
        const lines = (tail + decoder.decode(chunk, { stream: true })).split('\n');
        tail = lines.pop();
        for (const line of lines) save(line);
      }
      save(tail + decoder.decode());
      if (latest) this.store.write(checkpointKey, latest + 1);
      this.store.write('lichess-last-sync', Date.now());
      let ratingError = '';
      try {
        this.store.write('lichess-ratings', await (await this.request(API + '/api/user/' + encodeURIComponent(username) + '/rating-history')).json());
      } catch (error) { ratingError = error.message; }
      return { imported, games: this.store.listGames(), ratingError };
    });
  }

  explorer({ fen, source = 'lichess', speed = '', rating = '' }) {
    return this.serial(async () => {
      const params = new URLSearchParams({ fen, moves: '12', topGames: '0', recentGames: '0' });
      if (speed && source !== 'masters') params.set('speeds', speed);
      if (rating && source !== 'masters') params.set('ratings', rating);
      const endpoint = EXPLORER + (source === 'masters' ? '/masters?' : '/lichess?') + params;
      const key = 'explorer:' + endpoint;
      const cached = this.store.cached(key);
      if (cached && Date.now() - cached.updated < 7 * 86400_000) return { ...cached.value, cached: true, updated: cached.updated };
      try {
        const value = await (await this.request(endpoint, { authenticated: source !== 'masters' })).json();
        this.store.cache(key, value);
        return { ...value, cached: false, updated: Date.now() };
      } catch (error) {
        if (cached) return { ...cached.value, cached: true, updated: cached.updated };
        throw error;
      }
    });
  }
}
