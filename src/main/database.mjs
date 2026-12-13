import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { schedule, STARTER_PUZZLES } from '../training/library.mjs';
import { makeTree, addMove } from '../chess/model.mjs';

const PLAYABLE = "(json_type(payload,'$.input')='object' OR json_type(payload,'$.puzzle')='object')";

export function identity(value) {
  return createHash('sha256').update(value).digest('hex');
}

export function preparePuzzle(row) {
  const sequence = String(row.moves).trim().split(/\s+/);
  if (sequence.length < 2) throw new Error('Das Rätsel hat keine Lösung.');
  let tree = makeTree(row.originalFen), cursor = 0;
  ({ tree, cursor } = addMove(tree, cursor, sequence[0]));
  return { ...row, tree, cursor, solution: sequence.slice(1) };
}

export class Store {
  constructor(file) {
    this.db = new DatabaseSync(file);
    this.db.exec('PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
    this.db.exec([
      'CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)',
      'CREATE TABLE IF NOT EXISTS cache (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated INTEGER NOT NULL)',
      'CREATE TABLE IF NOT EXISTS games (id TEXT PRIMARY KEY, value TEXT NOT NULL, updated INTEGER NOT NULL)',
      'CREATE TABLE IF NOT EXISTS attempts (id INTEGER PRIMARY KEY, card TEXT, kind TEXT, topic TEXT, outcome TEXT, detail TEXT, at INTEGER)',
      'CREATE TABLE IF NOT EXISTS reviews (id TEXT PRIMARY KEY, payload TEXT, box INTEGER, due INTEGER)',
      'CREATE TABLE IF NOT EXISTS puzzles (id TEXT PRIMARY KEY, rating INTEGER, themes TEXT, openings TEXT, value TEXT NOT NULL)',
      'CREATE INDEX IF NOT EXISTS idx_puzzle_rating ON puzzles(rating)',
      'CREATE INDEX IF NOT EXISTS idx_review_due ON reviews(due)',
    ].join(';'));
    this.visualMigration = true;
    if (!this.read('puzzles-seeded')) {
      this.putPuzzles(STARTER_PUZZLES);
      this.write('puzzles-seeded', true);
    }
  }

  restoreVisualReviews() {
    if (!this.visualMigration) return;
    this.visualMigration = false;
    // Older builds stored the FEN only in the ID. Preserve original attempts.
    const rows = this.db.prepare("SELECT id,payload FROM reviews WHERE (id LIKE 'blind:%' OR id LIKE 'rekonstruktion:%') AND json_extract(payload,'$.input') IS NULL").all();
    const update = this.db.prepare('UPDATE reviews SET payload=? WHERE id=?');
    for (const row of rows) {
      const match = /^(?:blind:([wb])([kqrbnp]):|rekonstruktion:)(.+)$/i.exec(row.id);
      if (!match) continue;
      try {
        const input = { fen: makeTree(match[3]).origin, moves: [] };
        update.run(JSON.stringify({ ...JSON.parse(row.payload), input, visual: match[1]
          ? { color: match[1], piece: match[2].toLowerCase() } : { full: true } }), row.id);
      } catch { /* Leave unrecognised historical rows untouched. */ }
    }
  }

  read(key, fallback = null) {
    const record = this.db.prepare('SELECT value FROM meta WHERE key = ?').get(key);
    return record ? JSON.parse(record.value) : fallback;
  }

  write(key, value) {
    this.db.prepare('INSERT INTO meta VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value')
      .run(key, JSON.stringify(value));
  }

  cached(key) {
    const record = this.db.prepare('SELECT value, updated FROM cache WHERE key = ?').get(key);
    return record && { value: JSON.parse(record.value), updated: record.updated };
  }

  cache(key, value) {
    this.db.prepare('INSERT INTO cache VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated=excluded.updated')
      .run(key, JSON.stringify(value), Date.now());
  }

  saveGame(game) {
    const id = game.id || identity(game.pgn);
    const previous = this.game(id);
    if (!game.annotations && previous?.annotations && previous.pgn === game.pgn) {
      game = { ...game, analyzed: previous.analyzed, annotations: previous.annotations };
    }
    this.db.prepare('INSERT INTO games VALUES (?,?,?) ON CONFLICT(id) DO UPDATE SET value=excluded.value,updated=excluded.updated')
      .run(id, JSON.stringify({ ...game, id }), Date.now());
    return id;
  }

  listGames(query = '') {
    // Headers alone are enough for the library. Don't parse entire annotated games.
    const rows = this.db.prepare([
      "SELECT id, json_extract(value,'$.headers') AS headers, json_extract(value,'$.source') AS source,",
      "json_extract(value,'$.cursor') AS cursor, json_extract(value,'$.analyzed') AS analyzed FROM games",
      "ORDER BY COALESCE(NULLIF(json_extract(value, '$.playedAt'), 0), updated) DESC, updated DESC",
      query ? '' : 'LIMIT 200',
    ].join(' ')).iterate();
    const matches = [];
    const key = query.trim().toLowerCase();
    for (const row of rows) {
      const headers = JSON.parse(row.headers || '{}');
      if (key && ![row.source,...Object.values(headers)].join(' ').toLowerCase().includes(key)) continue;
      matches.push({ ...row, headers, analyzed:Boolean(row.analyzed) });
      if (matches.length >= 200) break;
    }
    return matches;
  }

  game(id) {
    const row = this.db.prepare('SELECT value FROM games WHERE id = ?').get(id);
    return row && JSON.parse(row.value);
  }

  putPuzzles(rows) {
    const insert = this.db.prepare('INSERT OR REPLACE INTO puzzles VALUES (?,?,?,?,?)');
    this.db.exec('BEGIN');
    try {
      for (const row of rows) {
        insert.run(row.id, row.rating, ' ' + row.themes.join(' ') + ' ', ' ' + row.openings.join(' ') + ' ', JSON.stringify(row));
      }
      this.db.exec('COMMIT');
      this.puzzleCount = undefined;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  puzzle(filter) {
    for (const match of this.puzzlePages(filter)) if (match) return match;
  }

  async findPuzzle(filter, signal) {
    for (const match of this.puzzlePages(filter)) {
      if (signal?.aborted) return;
      if (match) return match;
      // Let Electron handle input, cancellation and engine messages between scans.
      await new Promise(resolve => setImmediate(resolve));
    }
  }

  *puzzlePages({ min = 0, max = 3500, theme = '', opening = '', exclude = '' } = {}) {
    if (Number(min) > Number(max)) return null;
    const filterValues = [Number(min), Number(max), opening, '% ' + opening + '%', theme, '% ' + theme + ' %', exclude];
    const predicate = "rating BETWEEN ? AND ? AND (? = '' OR openings LIKE ?) AND (? = '' OR themes LIKE ?) AND id != ?";
    const high = this.db.prepare('SELECT COALESCE(MAX(rowid),0) AS id FROM puzzles').get().id;
    const pivot = 1 + Math.floor(Math.random() * Math.max(1, high));
    // Seek by rowid instead of sorting every rating match in a full catalog.
    const query = this.db.prepare('SELECT value FROM puzzles NOT INDEXED WHERE rowid >= ? AND rowid < ? AND ' + predicate + ' ORDER BY rowid LIMIT 1');
    for (const [low,end] of [[pivot,high+1],[1,pivot]]) {
      for (let from = low; from < end; from += 8192) {
        const row = query.get(from, Math.min(end,from+8192), ...filterValues);
        yield row && preparePuzzle(JSON.parse(row.value));
      }
    }
  }

  attempt({ id, kind, topic, outcome, payload = {}, frequency }) {
    const now = Date.now();
    if (kind === 'visualisierung' && !payload.input) this.visualMigration = true;
    const previous = this.db.prepare('SELECT box FROM reviews WHERE id = ?').get(id);
    const next = schedule(previous, outcome, frequency, now);
    this.db.exec('BEGIN');
    try {
      this.db.prepare('INSERT INTO attempts(card,kind,topic,outcome,detail,at) VALUES (?,?,?,?,?,?)')
        .run(id, kind, topic, outcome, JSON.stringify(payload), now);
      this.db.prepare('INSERT INTO reviews VALUES (?,?,?,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload,box=excluded.box,due=excluded.due')
        .run(id, JSON.stringify({ ...payload, kind, topic }), next.box, next.due);
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
    return next;
  }

  reviewList(onlyDue = false) {
    this.restoreVisualReviews();
    const query = 'SELECT * FROM reviews WHERE ' + PLAYABLE + (onlyDue ? ' AND due <= ?' : '') + ' ORDER BY due LIMIT 150';
    return this.db.prepare(query).all(...(onlyDue ? [Date.now()] : []))
      .map(row => ({ ...row, payload: JSON.parse(row.payload) }));
  }

  statistics(deferLargeCatalog = false) {
    this.restoreVisualReviews();
    return {
      breakdown: this.db.prepare([
        'SELECT kind, topic, COUNT(*) AS attempts,',
        "SUM(CASE WHEN outcome='independent' THEN 1 ELSE 0 END) AS independent,",
        "SUM(CASE WHEN outcome='assisted' THEN 1 ELSE 0 END) AS assisted",
        'FROM attempts GROUP BY kind, topic ORDER BY attempts DESC',
      ].join(' ')).all(),
      due: this.db.prepare('SELECT COUNT(*) AS count FROM reviews WHERE due <= ? AND ' + PLAYABLE).get(Date.now()).count,
      daily: this.db.prepare("SELECT date(at / 1000,'unixepoch','localtime') AS day, COUNT(*) AS attempts, SUM(outcome='independent') AS independent, SUM(outcome='assisted') AS assisted FROM attempts WHERE at>=? GROUP BY day ORDER BY day").all(Date.now()-32*86400000),
      puzzleCount: this.puzzleCount ?? (deferLargeCatalog && this.db.prepare('SELECT max(rowid) AS last FROM puzzles').get().last > 50000 ? null : this.puzzleCount = this.db.prepare('SELECT COUNT(*) AS count FROM puzzles').get().count),
      puzzleCatalog: this.read('puzzle-catalog'),
      gameCount: this.db.prepare('SELECT COUNT(*) AS count FROM games').get().count,
      lichessGames: this.db.prepare("SELECT COUNT(*) AS count FROM games WHERE id LIKE 'lichess:%'").get().count,
      explorerPositions: this.db.prepare("SELECT COUNT(*) AS count FROM cache WHERE key LIKE 'explorer:%'").get().count,
      lichessSync: this.read('lichess-last-sync'),
      ratings: this.read('lichess-ratings', []),
    };
  }

  close() { this.db.close(); }
}
