// Eigene Partien von Lichess, Chess.com oder als PGN übernehmen – danach lassen sie sich wie Bot-Partien analysieren.
import { Chess } from 'chess.js';
import { START_FEN } from './chess';
import type { GameRecord, GameSource } from './types';

export interface ImportCandidate {
  game: GameRecord;
  speed: string;
}

type Result = GameRecord['result'];

function userWins(result: Result, color: 'white' | 'black') {
  return result !== '1/2-1/2' && (result === '1-0') === (color === 'white');
}

export function outcomeFor(g: GameRecord): 'win' | 'draw' | 'loss' {
  if (g.result === '1/2-1/2') return 'draw';
  return userWins(g.result, g.userColor) ? 'win' : 'loss';
}

/** SAN-Züge aus PGN lesen (mit Startstellung, falls angegeben) */
function parsePgn(pgn: string): { sans: string[]; startFen: string; headers: Record<string, string> } | null {
  try {
    const c = new Chess();
    c.loadPgn(pgn);
    const hist = c.history({ verbose: true });
    const headers = c.getHeaders() as Record<string, string>;
    const startFen = hist.length ? hist[0].before : (headers.FEN ?? START_FEN);
    return { sans: hist.map((m) => m.san), startFen, headers };
  } catch {
    return null;
  }
}

function makeRecord(o: {
  id: string;
  source: GameSource;
  date: number;
  white: string;
  black: string;
  whiteElo?: number;
  blackElo?: number;
  userColor: 'white' | 'black';
  result: Result;
  reason: string;
  startFen: string;
  sans: string[];
  opening?: string;
  timeControl: string;
  url?: string;
}): GameRecord {
  const opp = o.userColor === 'white' ? 'black' : 'white';
  return {
    id: o.id,
    date: o.date,
    botId: 'import',
    botName: o[opp],
    botElo: (opp === 'white' ? o.whiteElo : o.blackElo) ?? 0,
    userColor: o.userColor,
    result: o.result,
    reason: o.reason,
    startFen: o.startFen,
    sans: o.sans,
    opening: o.opening,
    timeControl: o.timeControl,
    source: o.source,
    white: o.white,
    black: o.black,
    url: o.url,
  };
}

// ---------- Lichess ----------
const LICHESS_STATUS: Record<string, string> = {
  mate: 'Schachmatt',
  resign: 'Aufgabe',
  outoftime: 'Zeit abgelaufen',
  timeout: 'Verbindung verloren',
  draw: 'Remis',
  stalemate: 'Patt',
  insufficientMaterialClaim: 'Ungenügendes Material',
  cheat: 'Regelverstoß',
  variantEnd: 'Partieende',
};

export interface LichessGame {
  id: string;
  variant: string;
  speed: string;
  createdAt: number;
  status: string;
  players: { white: { user?: { name: string; id?: string }; rating?: number; aiLevel?: number }; black: { user?: { name: string; id?: string }; rating?: number; aiLevel?: number } };
  winner?: 'white' | 'black';
  moves?: string;
  opening?: { name: string };
  initialFen?: string;
  clock?: { initial: number; increment: number };
}

/** Eine Lichess-Partie (JSON aus der API) in einen Partie-Eintrag umwandeln. null bei Varianten oder unfertigen Partien. */
export function lichessGameToCandidate(g: LichessGame, me: string): ImportCandidate | null {
  if (g.variant !== 'standard' && g.variant !== 'fromPosition') return null;
  if (!g.moves || ['aborted', 'noStart', 'created', 'started'].includes(g.status)) return null;
  const name = (c: 'white' | 'black') => g.players[c].user?.name ?? (g.players[c].aiLevel ? `Lichess-KI Stufe ${g.players[c].aiLevel}` : 'Anonym');
  const user = me.toLowerCase();
  const userColor = g.players.black.user?.name.toLowerCase() === user || g.players.black.user?.id === user ? 'black' : 'white';
  const startFen = g.initialFen && g.initialFen !== 'startpos' ? g.initialFen : START_FEN;
  const sans = g.moves.split(' ').filter(Boolean);
  const result: Result = g.winner === 'white' ? '1-0' : g.winner === 'black' ? '0-1' : '1/2-1/2';
  return {
    speed: g.clock ? `${g.clock.initial / 60}+${g.clock.increment}` : g.speed,
    game: makeRecord({
      id: `li-${g.id}`,
      source: 'lichess',
      date: g.createdAt,
      white: name('white'),
      black: name('black'),
      whiteElo: g.players.white.rating,
      blackElo: g.players.black.rating,
      userColor,
      result,
      reason: LICHESS_STATUS[g.status] ?? g.status,
      startFen,
      sans,
      opening: g.opening?.name,
      timeControl: g.clock ? `${g.clock.initial / 60}+${g.clock.increment}` : 'none',
      url: `https://lichess.org/${g.id}${userColor === 'black' ? '/black' : ''}`,
    }),
  };
}

export async function fetchLichess(user: string, max = 30): Promise<ImportCandidate[]> {
  const r = await fetch(`https://lichess.org/api/games/user/${encodeURIComponent(user)}?max=${max}&moves=true&opening=true&finished=true`, {
    headers: { Accept: 'application/x-ndjson' },
  });
  if (r.status === 404) throw new Error('Benutzer nicht gefunden');
  if (r.status === 429) throw new Error('Lichess bittet um eine kurze Pause – in einer Minute nochmal versuchen');
  if (!r.ok) throw new Error(`Lichess antwortet mit Fehler ${r.status}`);
  const text = await r.text();
  const out: ImportCandidate[] = [];
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    const c = lichessGameToCandidate(JSON.parse(line) as LichessGame, user);
    if (c) out.push(c);
  }
  return out;
}

// ---------- Chess.com ----------
const CC_REASON: Record<string, string> = {
  checkmated: 'Schachmatt',
  resigned: 'Aufgabe',
  timeout: 'Zeit abgelaufen',
  abandoned: 'Partie verlassen',
  agreed: 'Remis vereinbart',
  repetition: 'Stellungswiederholung',
  stalemate: 'Patt',
  insufficient: 'Ungenügendes Material',
  '50move': '50-Züge-Regel',
  timevsinsufficient: 'Zeit gegen ungenügendes Material',
};

interface CcGame {
  url: string;
  pgn?: string;
  time_control: string;
  end_time: number;
  rules: string;
  white: { username: string; rating: number; result: string };
  black: { username: string; rating: number; result: string };
}

export async function fetchChessCom(user: string, max = 30): Promise<ImportCandidate[]> {
  const base = `https://api.chess.com/pub/player/${encodeURIComponent(user.toLowerCase())}`;
  const ar = await fetch(`${base}/games/archives`);
  if (ar.status === 404) throw new Error('Benutzer nicht gefunden');
  if (!ar.ok) throw new Error(`Chess.com antwortet mit Fehler ${ar.status}`);
  const archives = ((await ar.json()) as { archives: string[] }).archives ?? [];
  const games: CcGame[] = [];
  for (const url of archives.slice(-3).reverse()) {
    const r = await fetch(url);
    if (!r.ok) continue;
    const list = ((await r.json()) as { games: CcGame[] }).games ?? [];
    games.push(...list.filter((g) => g.rules === 'chess' && g.pgn).reverse());
    if (games.length >= max) break;
  }
  const me = user.toLowerCase();
  const out: ImportCandidate[] = [];
  for (const g of games.slice(0, max)) {
    const parsed = parsePgn(g.pgn!);
    if (!parsed || !parsed.sans.length) continue;
    const userColor = g.black.username.toLowerCase() === me ? 'black' : 'white';
    const result: Result = g.white.result === 'win' ? '1-0' : g.black.result === 'win' ? '0-1' : '1/2-1/2';
    const loserRes = g.white.result === 'win' ? g.black.result : g.black.result === 'win' ? g.white.result : g.white.result;
    const [baseSec, inc] = g.time_control.split('+').map(Number);
    const tc = g.time_control.includes('/') ? 'none' : `${Math.round((baseSec / 60) * 10) / 10}+${inc || 0}`;
    const eco = parsed.headers.ECOUrl?.split('/').pop()?.replace(/-/g, ' ');
    out.push({
      speed: tc === 'none' ? 'Fernschach' : tc,
      game: makeRecord({
        id: `cc-${g.url.split('/').pop()}`,
        source: 'chesscom',
        date: g.end_time * 1000,
        white: g.white.username,
        black: g.black.username,
        whiteElo: g.white.rating,
        blackElo: g.black.rating,
        userColor,
        result,
        reason: CC_REASON[loserRes] ?? (result === '1/2-1/2' ? 'Remis' : 'Partieende'),
        startFen: parsed.startFen,
        sans: parsed.sans,
        opening: eco,
        timeControl: tc,
        url: g.url,
      }),
    });
  }
  return out;
}

// ---------- PGN ----------
/** Liest eine oder mehrere Partien aus PGN-Text. myName: eigener Name zur Farberkennung */
export function parsePgnGames(text: string, colorPref: 'auto' | 'white' | 'black', myName: string): ImportCandidate[] {
  const chunks = text
    .replace(/\r/g, '')
    .split(/\n\s*\n(?=\[Event )/)
    .map((t) => t.trim())
    .filter(Boolean);
  const out: ImportCandidate[] = [];
  const now = Date.now();
  chunks.forEach((chunk, i) => {
    const p = parsePgn(chunk);
    if (!p || !p.sans.length) return;
    const h = p.headers;
    const white = h.White && h.White !== '?' ? h.White : 'Weiß';
    const black = h.Black && h.Black !== '?' ? h.Black : 'Schwarz';
    const me = myName.trim().toLowerCase();
    const userColor = colorPref !== 'auto' ? colorPref : me && black.toLowerCase().includes(me) ? 'black' : 'white';
    const res = h.Result === '1-0' || h.Result === '0-1' || h.Result === '1/2-1/2' ? h.Result : null;
    const end = new Chess(p.startFen);
    for (const s of p.sans) end.move(s);
    const result: Result = res ?? (end.isCheckmate() ? (end.turn() === 'w' ? '0-1' : '1-0') : '1/2-1/2');
    const dateStr = (h.UTCDate ?? h.Date ?? '').replace(/\./g, '-');
    const date = /^\d{4}-\d{2}-\d{2}$/.test(dateStr) ? new Date(`${dateStr}T12:00:00`).getTime() : now - i;
    const hash = Array.from(chunk).reduce((n, ch) => (n * 31 + ch.charCodeAt(0)) | 0, 7);
    out.push({
      speed: h.TimeControl ?? '',
      game: makeRecord({
        id: `pgn-${(hash >>> 0).toString(36)}`,
        source: 'pgn',
        date,
        white,
        black,
        whiteElo: +h.WhiteElo || undefined,
        blackElo: +h.BlackElo || undefined,
        userColor,
        result,
        reason: h.Termination ?? (end.isCheckmate() ? 'Schachmatt' : res ? 'Partieende' : 'Unbeendet'),
        startFen: p.startFen,
        sans: p.sans,
        opening: h.Opening,
        timeControl: 'none',
        url: h.Site?.startsWith('http') ? h.Site : undefined,
      }),
    });
  });
  return out;
}

/** Nur Partien übernehmen, deren Züge sich wirklich nachspielen lassen */
export function playable(g: GameRecord): boolean {
  try {
    const c = new Chess(g.startFen);
    for (const s of g.sans) c.move(s);
    return g.sans.length > 0;
  } catch {
    return false;
  }
}
