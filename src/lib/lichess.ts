// Lichess-Integration im Browser: Verbindungsstatus, Live-Ereignisse (über den eigenen Server) und API-Aufrufe.
// Der Lichess-Token bleibt auf dem Homeserver – der Browser spricht nur mit /api/lichess/…
import { create } from 'zustand';
import { setEngineLock } from './engine';
import { PlayingGames } from './playingGames';

export type Speed = 'ultraBullet' | 'bullet' | 'blitz' | 'rapid' | 'classical' | 'correspondence';

export interface LichessPerf {
  games: number;
  rating: number;
  rd: number;
  prog: number;
  prov?: boolean;
}

export interface LichessAccount {
  id: string;
  username: string;
  title: string | null;
  url: string;
  perfs: Record<string, LichessPerf & { runs?: number; score?: number }>;
  count: { all?: number; rated?: number; win?: number; loss?: number; draw?: number } | null;
  createdAt: number | null;
  seenAt: number | null;
}

export interface LiveGameInfo {
  gameId: string;
  fullId?: string;
  color?: 'white' | 'black';
  fen?: string;
  lastMove?: string;
  isMyTurn?: boolean;
  secondsLeft?: number;
  speed?: Speed;
  perf?: string;
  rated?: boolean;
  source?: string;
  opponent?: { id?: string; username?: string; rating?: number; ai?: number };
  winner?: 'white' | 'black';
  ratingDiff?: number;
  status?: { id?: number; name?: string } | string;
}

export interface ChallengeInfo {
  id: string;
  url: string;
  status: string;
  direction?: 'in' | 'out';
  challenger: { id: string; name: string; rating?: number; title?: string; online?: boolean };
  destUser: { id: string; name: string; rating?: number; title?: string } | null;
  rated: boolean;
  speed: Speed;
  timeControl: { type: 'clock'; limit: number; increment: number; show?: string } | { type: 'correspondence'; daysPerTurn: number } | { type: 'unlimited' };
  color: 'white' | 'black' | 'random';
  variant?: { key: string; name: string };
}

export interface SeekInfo {
  time: number | null;
  increment: number | null;
  days: number | null;
  rated: boolean;
  speed: Speed;
  startedAt: number;
}

export interface LiveSnapshot {
  connected: boolean;
  error: string | null;
  lock: boolean;
  games: LiveGameInfo[];
  challenges: ChallengeInfo[];
  seek: SeekInfo | null;
}

interface StatusResponse {
  ok: boolean;
  configured: boolean;
  valid?: boolean | null;
  error?: string;
  account?: LichessAccount;
  scopes?: string[] | null;
  missingScopes?: string[];
  meta?: { via: 'oauth' | 'token'; at: number; expiresAt: number | null } | null;
  live?: LiveSnapshot;
}

export interface LichessState {
  /** unknown = noch nicht geprüft, offline = kein eigener Server erreichbar */
  phase: 'unknown' | 'offline' | 'off' | 'on';
  account: LichessAccount | null;
  valid: boolean | null;
  error: string | null;
  missingScopes: string[];
  meta: StatusResponse['meta'];
  live: LiveSnapshot;
}

const EMPTY_LIVE: LiveSnapshot = { connected: false, error: null, lock: false, games: [], challenges: [], seek: null };

export const useLichess = create<LichessState>(() => ({
  phase: 'unknown',
  account: null,
  valid: null,
  error: null,
  missingScopes: [],
  meta: null,
  live: EMPTY_LIVE,
}));

/** Verbunden und Konto geladen? */
export const useLichessReady = () => useLichess((s) => s.phase === 'on' && s.valid !== false && !!s.account);

/** Fair-Play-Sperre aktiv? (laufende Echtzeit-Partie auf Lichess) */
export const useFairPlayLock = () => useLichess((s) => s.live.lock);

useLichess.subscribe((s, prev) => {
  if (s.live.lock !== prev.live.lock) setEngineLock(s.live.lock);
});

// ---------- API ----------
async function api<T = Record<string, unknown>>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const r = await fetch(path, {
    method: init.method ?? (init.body !== undefined ? 'POST' : 'GET'),
    headers: init.body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
  });
  let data: unknown = null;
  try {
    data = await r.json();
  } catch {
    data = null;
  }
  if (!r.ok) {
    const msg = (data as { error?: string } | null)?.error;
    throw new Error(msg || (r.status === 404 ? 'Der Schachatelier-Server ist nicht erreichbar.' : `Fehler ${r.status}`));
  }
  return data as T;
}

let playing = new PlayingGames(EMPTY_LIVE);

export async function refreshLichessStatus(fresh = false): Promise<void> {
  const prior = useLichess.getState();
  try {
    const d = await api<StatusResponse>(`/api/lichess/status${fresh ? '?fresh=1' : ''}`);
    const current = useLichess.getState();
    if (prior.account?.id !== current.account?.id) return;
    if (!d.configured || d.valid === false || d.account?.id !== current.account?.id) {
      closeEvents();
    }
    // Ein während des Abrufs eingetroffenes Live-Ereignis hat Vorrang.
    const live = prior.live !== current.live ? current.live : playing.update(d.live ?? EMPTY_LIVE);
    useLichess.setState({
      phase: d.configured ? 'on' : 'off',
      account: d.account ?? null,
      valid: d.valid ?? null,
      error: d.error ?? null,
      missingScopes: d.missingScopes ?? [],
      meta: d.meta ?? null,
      live,
    });
  } catch {
    useLichess.setState({ phase: 'offline' });
  }
}

/**
 * Ergebnis einer Aufgabe gewertet an Lichess melden. Die Aufgaben des Schachateliers stammen aus der
 * Lichess-Datenbank und tragen deren IDs – Lichess wertet sie wie im eigenen Training.
 */
export async function reportPuzzleToLichess(id: string, win: boolean): Promise<{ diff: number | null; rating: number | null }> {
  const r = await lichessApi.solvePuzzles('mix', [{ id, win, rated: true }]);
  const round = r.rounds?.find((x) => x.id === id);
  const diff = typeof round?.ratingDiff === 'number' ? round.ratingDiff : null;
  const g = r.glicko;
  const rating = g?.rating ? Math.round(g.rating) : null;
  const acc = useLichess.getState().account;
  if (acc && g && rating !== null) {
    const old = acc.perfs.puzzle;
    useLichess.setState({
      account: { ...acc, perfs: { ...acc.perfs, puzzle: { games: (old?.games ?? 0) + 1, rating, rd: Math.round(g.deviation), prog: (old?.prog ?? 0) + (diff ?? 0), prov: g.provisional ?? old?.prov } } },
    });
  }
  return { diff, rating };
}

export const lichessApi = {
  saveToken: (token: string) => api('/api/lichess/token', { body: { token } }),
  disconnect: (revoke: boolean) => api(`/api/lichess/token${revoke ? '?revoke=1' : ''}`, { method: 'DELETE' }),
  seek: (o: { time?: number; increment?: number; days?: number; rated: boolean; color?: string; ratingRange?: string }) => api<{ ok: boolean; correspondence?: boolean }>('/api/lichess/seek', { body: o }),
  cancelSeek: () => api('/api/lichess/seek', { method: 'DELETE' }),
  challenge: (o: { username: string; time?: number; increment?: number; days?: number; rated: boolean; color: string }) => api<{ ok: boolean; challenge?: ChallengeInfo }>('/api/lichess/challenge', { body: o }),
  challengeAction: (id: string, action: 'accept' | 'decline' | 'cancel') => api<{ ok: boolean; gameId?: string }>(`/api/lichess/challenge/${id}/${action}`, { body: {} }),
  move: (gameId: string, uci: string) => api(`/api/lichess/game/${gameId}/move`, { body: { uci } }),
  action: (gameId: string, action: 'resign' | 'abort' | 'claim-victory' | 'claim-draw') => api(`/api/lichess/game/${gameId}/${action}`, { body: {} }),
  draw: (gameId: string, accept: boolean) => api(`/api/lichess/game/${gameId}/draw`, { body: { accept } }),
  takeback: (gameId: string, accept: boolean) => api(`/api/lichess/game/${gameId}/takeback`, { body: { accept } }),
  chat: (gameId: string, text: string) => api(`/api/lichess/game/${gameId}/chat`, { body: { text } }),
  exportGame: (gameId: string) => api<{ ok: boolean; game: LichessExportGame }>(`/api/lichess/export/${gameId}`),
  playing: () => api<{ ok: boolean; nowPlaying: LiveGameInfo[] }>('/api/lichess/playing'),
  solvePuzzles: (angle: string, solutions: { id: string; win: boolean; rated: boolean }[]) =>
    api<{ ok: boolean; rounds?: { id: string; win: boolean; ratingDiff: number }[]; glicko?: { rating: number; deviation: number; provisional?: boolean } }>('/api/lichess/puzzles/solve', {
      body: { angle, solutions },
    }),
  study: (o: { name: string; visibility?: string; chapters: { name: string; pgn: string; orientation: 'white' | 'black' }[] }) =>
    api<{ ok: boolean; id: string; url: string; imported: number; failed: { name: string; error: string }[] }>('/api/lichess/study', { body: o }),
  ratingHistory: (username: string) => api<{ ok: boolean; data: { name: string; points: [number, number, number, number][] }[] }>(`/api/lichess/ratings?username=${encodeURIComponent(username)}`),
  tvChannels: () => api<{ ok: boolean; channels: Record<string, { user: { name: string; title?: string }; rating: number; gameId: string; color: string }> }>('/api/lichess/tv/channels'),
};

export interface LichessExportGame {
  id: string;
  variant: string;
  speed: string;
  createdAt: number;
  status: string;
  rated?: boolean;
  players: {
    white: { user?: { name: string; id?: string }; rating?: number; ratingDiff?: number; aiLevel?: number };
    black: { user?: { name: string; id?: string }; rating?: number; ratingDiff?: number; aiLevel?: number };
  };
  winner?: 'white' | 'black';
  moves?: string;
  opening?: { name: string };
  initialFen?: string;
  clock?: { initial: number; increment: number };
}

// ---------- Live-Ereignisse ----------
export async function acceptChallenge(challenge: ChallengeInfo) {
  const session = playing;
  session.accepting.add(challenge.id);
  try {
    const result = await lichessApi.challengeAction(challenge.id, 'accept');
    if (session !== playing) throw new Error('Das Lichess-Konto hat sich geändert.');
    const gameId = result.gameId || challenge.id;
    if (!useLichess.getState().live.games.some((game) => game.gameId === gameId)) {
      rememberGame({
        gameId,
        speed: challenge.speed,
        rated: challenge.rated,
        opponent: { ...challenge.challenger, username: challenge.challenger.name },
      });
    }
    return gameId;
  } finally {
    session.accepting.delete(challenge.id);
  }
}

export function rememberGame(game: LiveGameInfo) {
  playing.remember(game);
  useLichess.setState({ live: playing.snapshot() });
}

export function finishGame(id: string) {
  playing.finish(id);
  useLichess.setState({ live: playing.snapshot() });
}

async function recoverGames() {
  const session = playing;
  try {
    await session.recover(async () => (await lichessApi.playing()).nowPlaying);
    if (session === playing) useLichess.setState({ live: session.snapshot() });
  } catch {
    // Der Kontostream und bereits geöffnete Partien bleiben nutzbar.
  }
}

type Listener = (event: string, data: unknown) => void;
const listeners = new Set<Listener>();
let source: EventSource | null = null;
let started = false;
let retryTimer: number | undefined;

/** Weitere Ereignisse (gameStart, gameFinish, challenge …) abonnieren */
export function onLichessEvent(l: Listener): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

function emit(event: string, data: unknown) {
  for (const l of listeners) l(event, data);
}

function openEvents() {
  if (typeof EventSource === 'undefined' || source) return;
  const es = new EventSource('/api/lichess/events');
  source = es;
  const handle = (name: string) => (e: MessageEvent) => {
    if (source !== es) return;
    let data: unknown = null;
    try {
      data = JSON.parse(e.data);
    } catch {
      return;
    }
    if (name === 'status') {
      const status = data as LiveSnapshot;
      const connected = useLichess.getState().live.connected;
      useLichess.setState({ live: playing.update(status) });
      if (!connected && status.connected) void recoverGames();
    } else if (name === 'gameStart' || name === 'gameFinish') {
      const { game } = data as { game: LiveGameInfo };
      if (!game?.gameId) return;
      if (name === 'gameFinish') finishGame(game.gameId);
      else {
        const known = playing.accepting.has(game.gameId) || useLichess.getState().live.games.some((g) => g.gameId === game.gameId);
        rememberGame(game);
        if (known) return; // Das Brett wurde bereits geöffnet, keinen Tabwechsel erzwingen.
      }
    }
    emit(name, data);
  };
  for (const n of ['status', 'gameStart', 'gameFinish', 'challenge', 'challengeCanceled', 'challengeDeclined']) es.addEventListener(n, handle(n) as EventListener);
  es.onopen = () => {
    if (source === es && useLichess.getState().live.connected) void recoverGames();
  };
  es.onerror = () => {
    // Der Browser verbindet selbst neu; ist der Server ganz weg, Status neu prüfen
    if (es.readyState === EventSource.CLOSED) {
      source = null;
      clearTimeout(retryTimer);
      retryTimer = window.setTimeout(() => void syncLichess(), 15_000);
    }
  };
}

function closeEvents() {
  source?.close();
  source = null;
  playing = new PlayingGames(EMPTY_LIVE);
  useLichess.setState({ live: EMPTY_LIVE });
}

/** Status prüfen und – wenn verbunden – den Live-Kanal öffnen. Mehrfaches Aufrufen ist harmlos. */
export async function syncLichess(fresh = false) {
  await refreshLichessStatus(fresh);
  const s = useLichess.getState();
  if (s.phase === 'on' && s.valid !== false) openEvents();
  else if (s.phase !== 'offline') closeEvents();
}

/** Einmalig beim App-Start */
export function startLichess() {
  if (started || typeof window === 'undefined') return;
  started = true;
  void syncLichess();
}

// ---------- Hilfen ----------
export const PERF_LABEL: Record<string, string> = {
  ultraBullet: 'UltraBullet',
  bullet: 'Bullet',
  blitz: 'Blitz',
  rapid: 'Schnellschach',
  classical: 'Klassisch',
  correspondence: 'Fernschach',
  puzzle: 'Aufgaben',
  storm: 'Puzzle Storm',
  racer: 'Puzzle Racer',
  streak: 'Puzzle Streak',
};

export function speedOf(limitSeconds: number, incrementSeconds: number): Speed {
  const total = limitSeconds + 40 * incrementSeconds;
  if (total < 30) return 'ultraBullet';
  if (total < 180) return 'bullet';
  if (total < 480) return 'blitz';
  if (total < 1500) return 'rapid';
  return 'classical';
}

export function tcLabel(c: ChallengeInfo['timeControl'] | undefined): string {
  if (!c) return '';
  if (c.type === 'clock') return c.show ?? `${c.limit / 60}+${c.increment}`;
  if (c.type === 'correspondence') return `${c.daysPerTurn} ${c.daysPerTurn === 1 ? 'Tag' : 'Tage'}/Zug`;
  return 'unbegrenzt';
}

/**
 * UCI-Züge von Lichess in chess.js-Züge übersetzen. Lichess schreibt die Rochade teils als „König schlägt Turm“
 * (e1h1) – das wird hier in e1g1 umgewandelt.
 */
export function normalizeCastling(uci: string, pieceOnFrom: string | null): string {
  if (pieceOnFrom !== 'k' && pieceOnFrom !== 'K') return uci;
  const map: Record<string, string> = { e1h1: 'e1g1', e1a1: 'e1c1', e8h8: 'e8g8', e8a8: 'e8c8' };
  return map[uci] ?? uci;
}

export const STATUS_LABEL: Record<string, string> = {
  created: 'Erstellt',
  started: 'Läuft',
  aborted: 'Abgebrochen',
  mate: 'Schachmatt',
  resign: 'Aufgabe',
  stalemate: 'Patt',
  timeout: 'Gegner hat die Partie verlassen',
  draw: 'Remis',
  outoftime: 'Zeit abgelaufen',
  cheat: 'Regelverstoß',
  noStart: 'Nicht begonnen',
  unknownFinish: 'Beendet',
  insufficientMaterialClaim: 'Ungenügendes Material',
  variantEnd: 'Partieende',
};

export const FINISHED_STATUS = new Set(Object.keys(STATUS_LABEL).filter((k) => k !== 'created' && k !== 'started'));

/** Link zum Anlegen eines persönlichen Tokens mit allen nötigen Rechten */
export const TOKEN_CREATE_URL =
  'https://lichess.org/account/oauth/token/create?' +
  ['board:play', 'challenge:read', 'challenge:write', 'puzzle:read', 'puzzle:write', 'study:read', 'study:write'].map((s) => `scopes[]=${encodeURIComponent(s)}`).join('&') +
  `&description=${encodeURIComponent('Schachatelier')}`;
