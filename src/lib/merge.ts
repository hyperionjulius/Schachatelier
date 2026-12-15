// Führt zwei Spielstände (z. B. Handy und PC) zusammen, ohne Fortschritt zu verlieren.
// Listen werden vereinigt, Zähler wachsen nur, Wertungen kommen vom Gerät mit der jüngsten Aktivität.
import { normalizeState, type StoreData } from './store';
import type { ActiveGame, GameRecord, LineProgress, MistakeCard } from './types';

type S = StoreData;

const lastPuzzleActivity = (s: S) => Math.max(s.puzzleLog[0]?.t ?? 0, s.lastPlaced ?? 0);
const lastGameActivity = (s: S) => Math.max(0, ...s.games.filter((g) => !g.source || g.source === 'bot').map((g) => g.date));

function unionBy<T>(a: T[], b: T[], key: (x: T) => string, pick: (x: T, y: T) => T): T[] {
  const map = new Map<string, T>();
  for (const x of a) map.set(key(x), x);
  for (const y of b) {
    const k = key(y);
    const x = map.get(k);
    map.set(k, x ? pick(x, y) : y);
  }
  return [...map.values()];
}

function mergeRecord<T>(a: Record<string, T>, b: Record<string, T>, pick: (x: T, y: T) => T): Record<string, T> {
  const out: Record<string, T> = { ...a };
  for (const [k, v] of Object.entries(b)) out[k] = k in out ? pick(out[k], v) : v;
  return out;
}

/** Hat dieser Stand überhaupt Fortschritt? (frisches Gerät = nein) */
export function hasProgress(s: S): boolean {
  return (
    s.profile.onboarded ||
    s.puzzleLog.length > 0 ||
    s.games.length > 0 ||
    Object.keys(s.lines).length > 0 ||
    Boolean(s.activeGame) ||
    s.pausedGames.length > 0 ||
    s.learningCourseIds.length > 0
  );
}

/**
 * @param aAt Zeitpunkt der letzten Änderung von a
 * @param bAt Zeitpunkt der letzten Änderung von b
 */
export function mergeStates(aIn: Partial<S>, bIn: Partial<S>, aAt: number, bAt: number): S {
  const a = normalizeState(aIn);
  const b = normalizeState(bIn);
  // Zurücksetzen oder Backup-Import nach der letzten Änderung des anderen Geräts: dieser Stand gilt komplett
  if (a.resetAt > bAt && a.resetAt >= b.resetAt) return a;
  if (b.resetAt > aAt && b.resetAt >= a.resetAt) return b;

  const newer = aAt >= bAt ? a : b;
  const older = newer === a ? b : a;

  // Profil & Einstellungen: vom eingestuften Gerät, sonst vom neueren
  const prefA = a.profile.onboarded && !b.profile.onboarded ? a : b.profile.onboarded && !a.profile.onboarded ? b : newer;
  const puzzleSide = lastPuzzleActivity(a) === lastPuzzleActivity(b) ? newer : lastPuzzleActivity(a) > lastPuzzleActivity(b) ? a : b;
  const gameSide =
    lastGameActivity(a) === lastGameActivity(b) ? (a.playElo.games === b.playElo.games ? newer : a.playElo.games > b.playElo.games ? a : b) : lastGameActivity(a) > lastGameActivity(b) ? a : b;
  const deleted = new Set([...a.deletedIds, ...b.deletedIds]);

  const games = unionBy<GameRecord>(a.games, b.games, (g) => g.id, (x, y) => (x.review ? x : y.review ? y : x.acc ? x : y))
    .filter((g) => !deleted.has(g.id))
    .sort((x, y) => y.date - x.date)
    .slice(0, 120);

  const mistakes = unionBy<MistakeCard>(a.mistakes, b.mistakes, (m) => m.id, (x, y) => (y.card.reps + y.card.lapses > x.card.reps + x.card.lapses || (y.card.reps === x.card.reps && y.card.due > x.card.due) ? y : x))
    .filter((m) => !deleted.has(m.gameId))
    .sort((x, y) => y.date - x.date)
    .slice(0, 300);

  const pickLine = (x: LineProgress, y: LineProgress) => (y.reps > x.reps || (y.reps === x.reps && (y.card?.due ?? 0) > (x.card?.due ?? 0)) ? y : x);

  const dismissedActive = new Set([...a.dismissedActiveIds, ...b.dismissedActiveIds]);
  const finishedIds = new Set(games.map((g) => g.id));
  const rawActive = !a.activeGame ? b.activeGame : !b.activeGame ? a.activeGame : a.activeGame.updatedAt >= b.activeGame.updatedAt ? a.activeGame : b.activeGame;
  const activeDismissedOrGone = !rawActive || finishedIds.has(rawActive.id) || deleted.has(rawActive.id) || dismissedActive.has(rawActive.id);
  const activeGame = activeDismissedOrGone ? null : rawActive;

  const extraPaused: ActiveGame[] =
    rawActive && dismissedActive.has(rawActive.id) && !deleted.has(rawActive.id) && !finishedIds.has(rawActive.id)
      ? [rawActive]
      : [];
  const mergedPaused = unionBy<ActiveGame>(a.pausedGames, b.pausedGames, (g) => g.id, (x, y) => (y.updatedAt > x.updatedAt ? y : x));
  const pausedGames = unionBy<ActiveGame>(mergedPaused, extraPaused, (g) => g.id, (x, y) => (y.updatedAt > x.updatedAt ? y : x))
    .filter((g) => !deleted.has(g.id) && !finishedIds.has(g.id) && g.id !== activeGame?.id)
    .sort((x, y) => y.updatedAt - x.updatedAt)
    .slice(0, 15);

  const dismissedLearning = new Set(newer.dismissedLearningCourseIds);
  for (const id of older.dismissedLearningCourseIds) {
    if (!newer.learningCourseIds.includes(id)) dismissedLearning.add(id);
  }
  const learningCourseIds = [...new Set([...newer.learningCourseIds, ...older.learningCourseIds])].filter((id) => !dismissedLearning.has(id)).slice(0, 30);

  return {
    ...older,
    ...newer,
    profile: { ...prefA.profile, onboarded: a.profile.onboarded || b.profile.onboarded, createdAt: Math.min(a.profile.createdAt, b.profile.createdAt) },
    settings: prefA.settings,
    puzzleRating: puzzleSide.puzzleRating,
    ratingHistory: puzzleSide.ratingHistory,
    retry: puzzleSide.retry,
    puzzleLog: unionBy(a.puzzleLog, b.puzzleLog, (p) => `${p.id}@${p.t}`, (x) => x)
      .sort((x, y) => y.t - x.t)
      .slice(0, 3000),
    themeStats: mergeRecord(a.themeStats, b.themeStats, (x, y) => (y.att > x.att ? y : x)),
    seen: [...new Set([...older.seen, ...newer.seen])].slice(-12000),
    days: mergeRecord(a.days, b.days, (x, y) => ({ xp: Math.max(x.xp, y.xp), puzzles: Math.max(x.puzzles, y.puzzles), lines: Math.max(x.lines, y.lines), games: Math.max(x.games, y.games) })),
    lines: mergeRecord(a.lines, b.lines, pickLine),
    customCourses: unionBy(older.customCourses, newer.customCourses, (c) => c.id, (_x, y) => y).filter((c) => !deleted.has(c.id)),
    games,
    mistakes,
    playElo: gameSide.playElo,
    botResults: gameSide.botResults,
    endgames: mergeRecord(a.endgames, b.endgames, (x, y) => ({ solved: x.solved || y.solved, tries: Math.max(x.tries, y.tries) })),
    storm: { best: Math.max(a.storm.best, b.storm.best), runs: Math.max(a.storm.runs, b.storm.runs), last: newer.storm.last },
    coordBest: Math.max(a.coordBest, b.coordBest),
    achievements: mergeRecord(a.achievements, b.achievements, (x, y) => Math.min(x, y)),
    lastPlaced: Math.max(a.lastPlaced ?? 0, b.lastPlaced ?? 0) || undefined,
    activeGame,
    pausedGames,
    dismissedActiveIds: [...dismissedActive].slice(-120),
    learningCourseIds,
    dismissedLearningCourseIds: [...dismissedLearning].slice(-100),
    resetAt: Math.max(a.resetAt, b.resetAt),
    deletedIds: [...deleted].slice(-500),
  };
}
