import { create } from 'zustand';
import { persist, type PersistStorage, type StorageValue } from 'zustand/middleware';
import { glicko2, expected, type Rating } from './glicko';
import { newCard, review, type Card } from './srs';
import {
  ACCENT_IDS,
  DENSITIES,
  RADIUS_IDS,
  UI_APPEARANCE_DEFAULTS,
  UI_FONT_IDS,
  UI_SCALES,
  UI_THEME_IDS,
  type ActiveGame,
  type DayStats,
  type GameRecord,
  type LineProgress,
  type MistakeCard,
  type Puzzle,
  type Course,
  type UiAppearance,
} from './types';
import type { Notation } from './chess';

/**
 * App-Einstellungen (synchronisiert).
 * Hinweis: Die geerbten Felder aus `UiAppearance` sind veraltet und bleiben nur für
 * Server-Sync- und Test-Kompatibilität erhalten; Darstellung steuert `src/app/appearance.ts`.
 */
export interface Settings extends UiAppearance {
  boardTheme: string;
  pieceSet: string;
  sound: boolean;
  volume: number;
  coords: boolean;
  notation: Notation;
  animation: number;
  showDests: boolean;
  dailyGoal: number;
  puzzleDifficulty: -1 | 0 | 1;
  autoNext: boolean;
  /** Benutzernamen für den Partie-Import */
  lichessUser: string;
  chesscomUser: string;
  /** Aufgaben-Ergebnisse gewertet an Lichess melden (nur wenn verbunden; fehlt = an) */
  lichessPuzzles?: boolean;
}

export interface PuzzleLog {
  id: string;
  rating: number;
  win: boolean;
  t: number;
  after: number;
  themes: string[];
}

export interface Profile {
  name: string;
  onboarded: boolean;
  createdAt: number;
  selfLevel: number;
}

interface State {
  profile: Profile;
  settings: Settings;
  puzzleRating: Rating;
  ratingHistory: { t: number; r: number }[];
  puzzleLog: PuzzleLog[];
  themeStats: Record<string, { att: number; win: number }>;
  seen: string[];
  retry: Puzzle[];
  days: Record<string, DayStats>;
  lines: Record<string, LineProgress>; // key: courseId/lineId
  customCourses: Course[];
  games: GameRecord[];
  mistakes: MistakeCard[];
  playElo: { r: number; games: number };
  botResults: Record<string, { w: number; d: number; l: number }>;
  endgames: Record<string, { solved: boolean; tries: number }>;
  storm: { best: number; runs: number; last: number };
  coordBest: number;
  achievements: Record<string, number>;
  lastPlaced?: number;
  activeGame: ActiveGame | null;
  /** Abgebrochene/ausgeblendete Bot-Partien, die unter „Meine Partien“ noch fortgesetzt oder gelöscht werden können */
  pausedGames: ActiveGame[];
  /** IDs von Partien, die per × aus dem Fortsetzen-Banner ausgeblendet wurden */
  dismissedActiveIds: string[];
  /** Eröffnungskurse im Schnellzugriff „Aktuell im Training“ */
  learningCourseIds: string[];
  lichessFriends: string[];
  /** Kurse, die der Nutzer per × aus dem Schnellzugriff entfernt hat */
  dismissedLearningCourseIds: string[];
  /** Zeitpunkt des letzten Zurücksetzens/Backup-Imports – dieser Stand gewinnt beim Sync komplett */
  resetAt: number;
  /** Gelöschte Partien/Repertoires, damit der Sync sie nicht von anderen Geräten zurückholt */
  deletedIds: string[];
}

export type StoreData = State;

interface Actions {
  setSettings: (s: Partial<Settings>) => void;
  setProfile: (p: Partial<Profile>) => void;
  placement: (rating: number, selfLevel: number) => void;
  recordPuzzle: (p: Puzzle, win: boolean, rated: boolean) => { before: number; after: number };
  addXp: (xp: number, kind?: keyof Omit<DayStats, 'xp'>) => void;
  lineLearned: (courseId: string, lineId: string, mistakes: number[]) => void;
  lineReviewed: (courseId: string, lineId: string, mistakes: number[]) => void;
  saveCourse: (c: Course) => void;
  deleteCourse: (id: string) => void;
  saveGame: (g: GameRecord) => void;
  updateGame: (id: string, g: Partial<GameRecord>) => void;
  addMistakes: (m: MistakeCard[]) => void;
  reviewMistake: (id: string, ok: boolean) => void;
  /** Mit Stockfish berechnete Zugfolge an der Karte merken, damit sie beim nächsten Mal sofort da ist */
  setMistakeLine: (id: string, line: string[]) => void;
  removeRetry: (id: string) => void;
  endgameResult: (id: string, solved: boolean) => void;
  stormResult: (score: number) => void;
  coordResult: (score: number) => void;
  unlock: (id: string) => boolean;
  setActiveGame: (g: ActiveGame | null) => void;
  dismissActiveGame: () => void;
  deletePausedGame: (id: string) => void;
  addLichessFriend: (username: string) => 'added' | 'duplicate' | 'invalid';
  removeLichessFriend: (username: string) => void;
  markCourseLearning: (courseId: string) => void;
  dismissLearningCourse: (courseId: string) => void;
  addGames: (g: GameRecord[]) => number;
  deleteGame: (id: string) => void;
  /** Backup einspielen: ersetzt den Stand auf allen Geräten */
  importData: (data: Partial<State>) => void;
  /** Stand vom Sync übernehmen (ohne Reset-Markierung) */
  replaceState: (data: Partial<State>) => void;
  reset: () => void;
}

export const todayKey = (t = Date.now()) => {
  const d = new Date(t - 4 * 3600_000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const initial: State = {
  profile: { name: '', onboarded: false, createdAt: Date.now(), selfLevel: 1 },
  settings: {
    boardTheme: 'brown',
    pieceSet: 'cburnett',
    sound: true,
    volume: 0.7,
    coords: true,
    notation: 'figurine',
    animation: 60,
    showDests: true,
    dailyGoal: 100,
    puzzleDifficulty: 0,
    autoNext: false,
    lichessUser: '',
    chesscomUser: '',
    ...UI_APPEARANCE_DEFAULTS,
  },
  puzzleRating: { r: 1000, rd: 300, vol: 0.06 },
  ratingHistory: [],
  puzzleLog: [],
  themeStats: {},
  seen: [],
  retry: [],
  days: {},
  lines: {},
  customCourses: [],
  games: [],
  mistakes: [],
  playElo: { r: 900, games: 0 },
  botResults: {},
  endgames: {},
  storm: { best: 0, runs: 0, last: 0 },
  coordBest: 0,
  achievements: {},
  activeGame: null,
  pausedGames: [],
  dismissedActiveIds: [],
  learningCourseIds: [],
  lichessFriends: [],
  dismissedLearningCourseIds: [],
  resetAt: 0,
  deletedIds: [],
};

export const LICHESS_USERNAME = /^[A-Za-z0-9_-]{2,30}$/;

function normalizeFriends(value: unknown): string[] {
  const friends = new Map<string, string>();
  if (Array.isArray(value)) {
    for (const item of value) {
      const name = typeof item === 'string' ? item.trim() : '';
      if (LICHESS_USERNAME.test(name) && !friends.has(name.toLowerCase())) friends.set(name.toLowerCase(), name);
    }
  }
  return [...friends.values()];
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

const oneOf = <T extends string | number>(allowed: readonly T[], v: unknown, fallback: T): T =>
  allowed.includes(v as T) ? (v as T) : fallback;

/** Darstellungswerte aus fremden/älteren Ständen prüfen: Unbekanntes fällt auf den Standard zurück */
function normalizeAppearance(s: Settings): Settings {
  const d = UI_APPEARANCE_DEFAULTS;
  return {
    ...s,
    uiTheme: oneOf(UI_THEME_IDS, s.uiTheme, d.uiTheme),
    accent: oneOf(ACCENT_IDS, s.accent, d.accent),
    uiFont: oneOf(UI_FONT_IDS, s.uiFont, d.uiFont),
    uiScale: oneOf(UI_SCALES, s.uiScale, d.uiScale),
    density: oneOf(DENSITIES, s.density, d.density),
    radius: oneOf(RADIUS_IDS, s.radius, d.radius),
    reducedMotion: typeof s.reducedMotion === 'boolean' ? s.reducedMotion : d.reducedMotion,
  };
}

/**
 * Ergänzt einen gespeicherten (evtl. älteren) Stand um alle Felder, die neue Versionen mitbringen.
 * Verschachtelte Objekte wie die Einstellungen werden feldweise ergänzt – so geht bei Updates nichts verloren.
 */
export function normalizeState(data: Partial<State> | null | undefined): State {
  const out = { ...initial } as Record<string, unknown>;
  if (!isObj(data)) return out as unknown as State;
  for (const [k, v] of Object.entries(data)) {
    if (v === undefined || typeof v === 'function') continue;
    const base = (initial as unknown as Record<string, unknown>)[k];
    out[k] = isObj(base) && isObj(v) && !['days', 'lines', 'themeStats', 'botResults', 'endgames', 'achievements'].includes(k) ? { ...base, ...v } : v;
  }
  out.lichessFriends = normalizeFriends(out.lichessFriends);
  if (isObj(out.settings)) out.settings = normalizeAppearance(out.settings as unknown as Settings);
  return out as unknown as State;
}

/** Nur die Daten (ohne Funktionen) – für Sync und Backups */
export function snapshot(): State {
  const s = useStore.getState() as unknown as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(s)) if (typeof v !== 'function') out[k] = v;
  return out as unknown as State;
}

// ---------- Speicherung ----------
// localStorage wird gebündelt und verzögert geschrieben: JSON.stringify des ganzen Stands kostet auf dem
// Handy spürbar Zeit. Beim Verlassen/Verstecken der App wird sofort geschrieben.
const pending = new Map<string, StorageValue<unknown>>();
let flushTimer: ReturnType<typeof setTimeout> | undefined;

function writeItem(name: string, value: StorageValue<unknown>) {
  try {
    localStorage.setItem(name, JSON.stringify(value));
  } catch {
    // Speicher voll: ausführliche Analysen älterer Partien opfern, Fortschritt behalten
    const st = value.state as Partial<State>;
    const games = (st.games ?? []).map((g, i) => (i >= 8 && g.review ? { ...g, review: undefined, acc: g.acc ?? g.review.accuracy } : g));
    try {
      localStorage.setItem(name, JSON.stringify({ ...value, state: { ...st, games, puzzleLog: (st.puzzleLog ?? []).slice(0, 1500) } }));
    } catch (e) {
      console.warn('Schachatelier: Speichern fehlgeschlagen', e);
    }
  }
}

export function flushStorage() {
  clearTimeout(flushTimer);
  for (const [k, v] of pending) writeItem(k, v);
  pending.clear();
}

const storage: PersistStorage<unknown> = {
  getItem: (name) => {
    const p = pending.get(name);
    if (p) return p;
    try {
      const raw = localStorage.getItem(name);
      return raw ? (JSON.parse(raw) as StorageValue<unknown>) : null;
    } catch {
      return null;
    }
  },
  setItem: (name, value) => {
    pending.set(name, value);
    clearTimeout(flushTimer);
    flushTimer = setTimeout(flushStorage, 400);
  },
  removeItem: (name) => {
    pending.delete(name);
    localStorage.removeItem(name);
  },
};

if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', flushStorage);
  document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && flushStorage());
}

const IGNORE_THEMES = new Set(['short', 'long', 'veryLong', 'oneMove', 'master', 'masterVsMaster', 'superGM', 'crushing', 'advantage', 'equality', 'middlegame', 'opening', 'endgame', 'mate']);

export const useStore = create<State & Actions>()(
  persist(
    (set, get) => ({
      ...initial,

      setSettings: (s) => set({ settings: { ...get().settings, ...s } }),
      setProfile: (p) => set({ profile: { ...get().profile, ...p } }),

      placement: (rating, selfLevel) =>
        set({
          puzzleRating: { r: rating, rd: 140, vol: 0.06 },
          ratingHistory: [...get().ratingHistory, { t: Date.now(), r: rating }],
          playElo: { r: Math.max(300, Math.round(rating - 150)), games: 0 },
          profile: { ...get().profile, onboarded: true, selfLevel },
          lastPlaced: Date.now(),
        }),

      recordPuzzle: (p, win, rated) => {
        const s = get();
        const before = s.puzzleRating.r;
        const next = rated ? glicko2(s.puzzleRating, p.rating, 80, win ? 1 : 0) : s.puzzleRating;
        const themeStats = { ...s.themeStats };
        for (const t of p.themes) {
          const cur = themeStats[t] ?? { att: 0, win: 0 };
          themeStats[t] = { att: cur.att + 1, win: cur.win + (win ? 1 : 0) };
        }
        let retry = s.retry.filter((r) => r.id !== p.id);
        if (!win) retry = [p, ...retry].slice(0, 120);
        const hist = s.ratingHistory;
        const last = hist[hist.length - 1];
        const ratingHistory =
          last && todayKey(last.t) === todayKey() ? [...hist.slice(0, -1), { t: Date.now(), r: Math.round(next.r) }] : [...hist, { t: Date.now(), r: Math.round(next.r) }];
        set({
          puzzleRating: next,
          puzzleLog: [{ id: p.id, rating: p.rating, win, t: Date.now(), after: Math.round(next.r), themes: p.themes }, ...s.puzzleLog].slice(0, 3000),
          themeStats,
          seen: s.seen.includes(p.id) ? s.seen : [...s.seen, p.id].slice(-12000),
          retry,
          ratingHistory: ratingHistory.slice(-730),
        });
        get().addXp(win ? 10 : 3, 'puzzles');
        return { before: Math.round(before), after: Math.round(next.r) };
      },

      addXp: (xp, kind) => {
        const key = todayKey();
        const d = get().days[key] ?? { xp: 0, puzzles: 0, lines: 0, games: 0 };
        const nd = { ...d, xp: d.xp + xp };
        if (kind) nd[kind] = d[kind] + 1;
        set({ days: { ...get().days, [key]: nd } });
      },

      lineLearned: (courseId, lineId, mistakes) => {
        const key = `${courseId}/${lineId}`;
        const s = get();
        const cur = s.lines[key] ?? { learned: false, mistakes: {}, reps: 0 };
        const m = { ...cur.mistakes };
        for (const ply of mistakes) m[ply] = (m[ply] || 0) + 1;
        const card = cur.card ?? review(newCard(), mistakes.length ? 1 : 2);
        const learningCourseIds = [courseId, ...s.learningCourseIds.filter((id) => id !== courseId)].slice(0, 30);
        const dismissedLearningCourseIds = s.dismissedLearningCourseIds.filter((id) => id !== courseId);
        set({
          lines: { ...s.lines, [key]: { ...cur, learned: true, card, mistakes: m, reps: cur.reps + 1 } },
          learningCourseIds,
          dismissedLearningCourseIds,
        });
        get().addXp(15, 'lines');
      },

      lineReviewed: (courseId, lineId, mistakes) => {
        const key = `${courseId}/${lineId}`;
        const cur = get().lines[key] ?? { learned: true, mistakes: {}, reps: 0 };
        const m = { ...cur.mistakes };
        for (const ply of mistakes) m[ply] = (m[ply] || 0) + 1;
        const grade = mistakes.length === 0 ? 3 : mistakes.length === 1 ? 1 : 0;
        const card = review(cur.card ?? newCard(), grade as 0 | 1 | 3);
        set({ lines: { ...get().lines, [key]: { ...cur, learned: true, card, mistakes: m, reps: cur.reps + 1 } } });
        get().addXp(8, 'lines');
      },

      saveCourse: (c) => {
        const list = get().customCourses.filter((x) => x.id !== c.id);
        set({ customCourses: [...list, c] });
      },
      deleteCourse: (id) => set({ customCourses: get().customCourses.filter((c) => c.id !== id), deletedIds: [...get().deletedIds, id].slice(-500) }),

      saveGame: (g) => {
        const s = get();
        if (g.source && g.source !== 'bot') {
          set({ games: [g, ...s.games.filter((x) => x.id !== g.id)].slice(0, 120) });
          get().addXp(10, 'games');
          return;
        }
        const userScore = g.result === '1/2-1/2' ? 0.5 : (g.result === '1-0') === (g.userColor === 'white') ? 1 : 0;
        const k = s.playElo.games < 8 ? 60 : s.playElo.games < 20 ? 36 : 24;
        const r = Math.round(s.playElo.r + k * (userScore - expected(s.playElo.r, g.botElo)));
        const br = s.botResults[g.botId] ?? { w: 0, d: 0, l: 0 };
        const nbr = { ...br };
        if (userScore === 1) nbr.w++;
        else if (userScore === 0.5) nbr.d++;
        else nbr.l++;
        // Ausführliche Analysen nur für die letzten 25 Partien behalten (Speicherlimit des Browsers)
        const games = [g, ...s.games].slice(0, 120).map((x, i) => (i >= 25 && x.review ? { ...x, review: undefined, acc: x.acc ?? x.review.accuracy } : x));
        set({
          games,
          playElo: { r: Math.max(100, r), games: s.playElo.games + 1 },
          botResults: { ...s.botResults, [g.botId]: nbr },
          activeGame: s.activeGame?.id === g.id ? null : s.activeGame,
          pausedGames: s.pausedGames.filter((p) => p.id !== g.id),
        });
        get().addXp(25, 'games');
      },
      updateGame: (id, g) => set({ games: get().games.map((x) => (x.id === id ? { ...x, ...g, acc: g.review?.accuracy ?? x.acc } : x)) }),

      addMistakes: (m) => {
        const existing = new Set(get().mistakes.map((x) => x.fen));
        const fresh = m.filter((x) => !existing.has(x.fen));
        set({ mistakes: [...fresh, ...get().mistakes].slice(0, 300) });
      },
      reviewMistake: (id, ok) =>
        set({
          mistakes: get().mistakes.map((m) => (m.id === id ? { ...m, card: review(m.card, ok ? 2 : 0) } : m)),
        }),
      setMistakeLine: (id, line) =>
        set({
          mistakes: get().mistakes.map((m) => (m.id === id ? { ...m, line } : m)),
        }),
      removeRetry: (id) => set({ retry: get().retry.filter((r) => r.id !== id) }),

      endgameResult: (id, solved) => {
        const cur = get().endgames[id] ?? { solved: false, tries: 0 };
        set({ endgames: { ...get().endgames, [id]: { solved: cur.solved || solved, tries: cur.tries + 1 } } });
        if (solved && !cur.solved) get().addXp(20);
      },
      stormResult: (score) => {
        const s = get().storm;
        set({ storm: { best: Math.max(s.best, score), runs: s.runs + 1, last: score } });
        get().addXp(Math.min(60, score * 2));
      },
      coordResult: (score) => {
        set({ coordBest: Math.max(get().coordBest, score) });
        get().addXp(Math.min(30, score));
      },
      unlock: (id) => {
        if (get().achievements[id]) return false;
        set({ achievements: { ...get().achievements, [id]: Date.now() } });
        return true;
      },
      setActiveGame: (g) => {
        const s = get();
        if (!g) {
          set({ activeGame: null });
          return;
        }
        if (s.deletedIds.includes(g.id)) return;
        set({
          activeGame: g,
          pausedGames: s.pausedGames.filter((p) => p.id !== g.id),
          dismissedActiveIds: s.dismissedActiveIds.filter((id) => id !== g.id),
        });
      },
      dismissActiveGame: () => {
        const s = get();
        const cur = s.activeGame;
        if (!cur) return;
        const pausedGames = [cur, ...s.pausedGames.filter((p) => p.id !== cur.id)].slice(0, 15);
        const dismissedActiveIds = [cur.id, ...s.dismissedActiveIds.filter((id) => id !== cur.id)].slice(0, 120);
        set({ activeGame: null, pausedGames, dismissedActiveIds });
        flushStorage();
      },
      deletePausedGame: (id) => {
        const s = get();
        set({
          activeGame: s.activeGame?.id === id ? null : s.activeGame,
          pausedGames: s.pausedGames.filter((p) => p.id !== id),
          dismissedActiveIds: [id, ...s.dismissedActiveIds.filter((x) => x !== id)].slice(0, 120),
          deletedIds: [id, ...s.deletedIds.filter((x) => x !== id)].slice(0, 500),
        });
        flushStorage();
      },
      addLichessFriend: (username) => {
        const name = username.trim();
        if (!LICHESS_USERNAME.test(name)) return 'invalid';
        const friends = get().lichessFriends;
        if (friends.some((friend) => friend.toLowerCase() === name.toLowerCase())) return 'duplicate';
        set({ lichessFriends: [...friends, name] });
        return 'added';
      },
      removeLichessFriend: (username) => {
        const key = username.trim().toLowerCase();
        set({ lichessFriends: get().lichessFriends.filter((friend) => friend.toLowerCase() !== key) });
      },
      markCourseLearning: (courseId) => {
        const s = get();
        set({
          learningCourseIds: [courseId, ...s.learningCourseIds.filter((id) => id !== courseId)].slice(0, 30),
          dismissedLearningCourseIds: s.dismissedLearningCourseIds.filter((id) => id !== courseId),
        });
      },
      dismissLearningCourse: (courseId) => {
        const s = get();
        set({
          learningCourseIds: s.learningCourseIds.filter((id) => id !== courseId),
          dismissedLearningCourseIds: [courseId, ...s.dismissedLearningCourseIds.filter((id) => id !== courseId)].slice(0, 100),
        });
        flushStorage();
      },
      addGames: (list) => {
        const s = get();
        const have = new Set(s.games.map((g) => g.id));
        const fresh = list.filter((g) => !have.has(g.id));
        if (!fresh.length) return 0;
        const games = [...fresh, ...s.games].sort((a, b) => b.date - a.date).slice(0, 120);
        set({ games, deletedIds: s.deletedIds.filter((id) => !fresh.some((g) => g.id === id)) });
        return fresh.length;
      },
      deleteGame: (id) => set({ games: get().games.filter((g) => g.id !== id), mistakes: get().mistakes.filter((m) => m.gameId !== id), deletedIds: [...get().deletedIds, id].slice(-500) }),
      importData: (data) => set({ ...normalizeState(data), resetAt: Date.now() }),
      replaceState: (data) => set({ ...normalizeState(data) }),
      reset: () => set({ ...initial, profile: { ...initial.profile, createdAt: Date.now() }, resetAt: Date.now() }),
    }),
    {
      name: 'selfchess-v1',
      version: 2,
      storage: storage as PersistStorage<State & Actions>,
      // Ältere Stände werden nie verworfen, sondern nur um neue Felder ergänzt
      migrate: (persisted) => normalizeState(persisted as Partial<State>) as State & Actions,
      merge: (persisted, current) => ({ ...current, ...normalizeState(persisted as Partial<State>) }),
    },
  ),
);

export function isTrackedTheme(t: string) {
  return !IGNORE_THEMES.has(t);
}

export function streak(days: Record<string, DayStats>): number {
  let n = 0;
  const t = Date.now();
  for (let i = 0; i < 3650; i++) {
    const key = todayKey(t - i * 86_400_000);
    if (days[key]?.xp) n++;
    else if (i > 0) break;
  }
  return n;
}

export function dueCount(cards: (Card | undefined)[]): number {
  const now = Date.now();
  return cards.filter((c) => c && c.due <= now).length;
}

/** Genauigkeit des Nutzers in einer Partie (falls analysiert) */
export function userAccuracy(g: GameRecord): number | undefined {
  const a = g.review?.accuracy ?? g.acc;
  return a ? a[g.userColor === 'white' ? 'w' : 'b'] : undefined;
}

export const lineKey = (courseId: string, lineId: string) => `${courseId}/${lineId}`;
