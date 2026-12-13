// Der Lernpfad: Stufen mit konkreten Meilensteinen, abgeleitet aus dem Spielstand.
import { useStore } from './store';
import { COURSES } from '../data/courses';
import { themeName } from './themes';

type S = ReturnType<typeof useStore.getState>;

export interface Milestone {
  id: string;
  label: string;
  hint: string;
  link: string;
  progress: (s: S) => [number, number];
}

export interface Level {
  n: number;
  name: string;
  icon: string;
  range: [number, number];
  desc: string;
  milestones: Milestone[];
}

const themeWins = (t: string, n: number): Milestone => ({
  id: `theme-${t}-${n}`,
  label: `${n} Aufgaben „${themeName(t)}“ lösen`,
  hint: 'Taktikmotiv',
  link: `/puzzles/train?mode=theme&theme=${t}`,
  progress: (s) => [Math.min(n, s.themeStats[t]?.win ?? 0), n],
});

const courseLines = (ids: string[], n: number, label: string): Milestone => ({
  id: `course-${ids.join('+')}-${n}`,
  label,
  hint: 'Eröffnung',
  link: ids.length === 1 ? `/openings/${ids[0]}` : '/openings',
  progress: (s) => {
    const best = Math.max(...ids.map((id) => COURSES.find((c) => c.id === id)?.lines.filter((l) => s.lines[`${id}/${l.id}`]?.learned).length ?? 0));
    return [Math.min(n, best), n];
  },
});

const endgame = (id: string, name: string): Milestone => ({
  id: `eg-${id}`,
  label: `Endspiel meistern: ${name}`,
  hint: 'Endspiel',
  link: `/endgames/${id}`,
  progress: (s) => [s.endgames[id]?.solved ? 1 : 0, 1],
});

const beat = (botId: string, name: string, elo: number): Milestone => ({
  id: `beat-${botId}`,
  label: `Besiege ${name} (${elo})`,
  hint: 'Partie',
  link: '/play',
  progress: (s) => [s.botResults[botId]?.w ? 1 : 0, 1],
});

const rating = (r: number): Milestone => ({
  id: `rating-${r}`,
  label: `Taktikwertung ${r} erreichen`,
  hint: 'Wertung',
  link: '/puzzles/train',
  progress: (s) => [Math.min(r, Math.round(s.puzzleRating.r)), r],
});

const storm = (n: number): Milestone => ({
  id: `storm-${n}`,
  label: `${n} Punkte im Aufgaben-Sturm`,
  hint: 'Tempo',
  link: '/storm',
  progress: (s) => [Math.min(n, s.storm.best), n],
});

const reviews = (n: number): Milestone => ({
  id: `reviews-${n}`,
  label: `${n} eigene Partien analysieren`,
  hint: 'Selbstanalyse',
  link: '/games',
  progress: (s) => [Math.min(n, s.games.filter((g) => g.review || g.acc).length), n],
});

export const LEVELS: Level[] = [
  {
    n: 1, name: 'Grundlagen', icon: '🌱', range: [0, 800],
    desc: 'Mattbilder erkennen, keine Figuren mehr einstellen, sinnvoll eröffnen.',
    milestones: [themeWins('mateIn1', 15), themeWins('hangingPiece', 10), courseLines(['grundlagen'], 3, '3 Linien „Eröffnungs-Grundlagen“ lernen'), endgame('kq-k', 'Damenmatt'), beat('emma', 'Emma', 500)],
  },
  {
    n: 2, name: 'Taktik-Basis', icon: '⚔️', range: [800, 1200],
    desc: 'Die wichtigsten Taktikmotive sicher beherrschen und ein erstes Repertoire mit Weiß.',
    milestones: [themeWins('fork', 20), themeWins('pin', 15), themeWins('backRankMate', 10), courseLines(['italienisch', 'london'], 3, '3 Linien Italienisch oder Londoner lernen'), endgame('kr-k', 'Turmmatt'), beat('lina', 'Lina', 950), rating(1100)],
  },
  {
    n: 3, name: 'Vereinsspieler', icon: '🏰', range: [1200, 1600],
    desc: 'Kombinationen über mehrere Züge, ein solides Schwarz-Repertoire und Grundendspiele.',
    milestones: [themeWins('discoveredAttack', 20), themeWins('mateIn2', 20), themeWins('deflection', 15), courseLines(['caro-kann', 'franzoesisch', 'skandinavisch', 'e5-schwarz'], 4, '4 Linien eines Schwarz-Repertoires lernen'), endgame('opposition', 'König vor dem Bauern'), endgame('square', 'Quadratregel'), beat('mila', 'Mila', 1350), storm(15), reviews(3)],
  },
  {
    n: 4, name: 'Turnierspieler', icon: '🏆', range: [1600, 2000],
    desc: 'Tiefe Berechnung, anspruchsvolle Eröffnungen und die wichtigsten Turmendspiele.',
    milestones: [themeWins('intermezzo', 20), themeWins('quietMove', 15), themeWins('mateIn3', 20), courseLines(['damengambit', 'spanisch', 'slawisch-schwarz'], 4, '4 Linien Damengambit, Spanisch oder Slawisch'), endgame('lucena', 'Lucena'), endgame('philidor', 'Philidor'), beat('sofia', 'Sofia', 1750), rating(1800)],
  },
  {
    n: 5, name: 'Experte', icon: '👑', range: [2000, 4000],
    desc: 'Schärfste Theorie, schwierigste Endspiele und Gegner auf Meisterniveau.',
    milestones: [courseLines(['najdorf', 'koenigsindisch'], 4, '4 Linien Najdorf oder Königsindisch'), endgame('kbb-k', 'Läuferpaar-Matt'), endgame('kbn-k', 'Läufer & Springer'), beat('magda', 'Magda', 2150), beat('kaiser', 'Kaiser', 2400), rating(2100), storm(30)],
  },
];

export function startLevel(s: S): number {
  // Basis ist die Wertung bei der Einstufung – wer schon etwas kann, überspringt die Grundlagen
  const r = s.ratingHistory[0]?.r ?? s.puzzleRating.r;
  const idx = LEVELS.findIndex((l) => r >= l.range[0] && r < l.range[1]);
  return idx < 0 ? 0 : idx;
}

export function isDone(m: Milestone, s: S) {
  const [a, b] = m.progress(s);
  return a >= b;
}

export function currentLevel(s: S): { index: number; done: number; total: number } {
  const start = startLevel(s);
  for (let i = start; i < LEVELS.length; i++) {
    const done = LEVELS[i].milestones.filter((m) => isDone(m, s)).length;
    if (done < LEVELS[i].milestones.length) return { index: i, done, total: LEVELS[i].milestones.length };
  }
  const last = LEVELS.length - 1;
  return { index: last, done: LEVELS[last].milestones.length, total: LEVELS[last].milestones.length };
}
