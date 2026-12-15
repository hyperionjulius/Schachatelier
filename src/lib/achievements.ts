import { streak, useStore } from './store';
import { toast, type IconName } from '../design/react/index.ts';
import { playSound } from './sound';

type S = ReturnType<typeof useStore.getState>;

export interface Achievement {
  id: string;
  icon: IconName;
  name: string;
  desc: string;
  test: (s: S) => boolean;
}

const solved = (s: S) => s.puzzleLog.filter((p) => p.win).length;
const botGames = (s: S) => s.games.filter((g) => !g.source || g.source === 'bot');
const wins = (s: S) => botGames(s).filter((g) => (g.result === '1-0' && g.userColor === 'white') || (g.result === '0-1' && g.userColor === 'black'));
const learnedLines = (s: S) => Object.values(s.lines).filter((l) => l.learned).length;

export const ACHIEVEMENTS: Achievement[] = [
  { id: 'p1', icon: 'puzzle', name: 'Erster Schritt', desc: 'Löse deine erste Aufgabe.', test: (s) => solved(s) >= 1 },
  { id: 'p50', icon: 'target', name: 'Scharfer Blick', desc: 'Löse 50 Aufgaben.', test: (s) => solved(s) >= 50 },
  { id: 'p250', icon: 'brain', name: 'Taktik-Maschine', desc: 'Löse 250 Aufgaben.', test: (s) => solved(s) >= 250 },
  { id: 'p1000', icon: 'trophy', name: 'Taktik-Legende', desc: 'Löse 1000 Aufgaben.', test: (s) => solved(s) >= 1000 },
  { id: 'r1200', icon: 'star', name: 'Wertung 1200', desc: 'Erreiche eine Taktikwertung von 1200.', test: (s) => s.puzzleRating.r >= 1200 && s.puzzleLog.length >= 10 },
  { id: 'r1600', icon: 'star', name: 'Wertung 1600', desc: 'Erreiche eine Taktikwertung von 1600.', test: (s) => s.puzzleRating.r >= 1600 && s.puzzleLog.length >= 10 },
  { id: 'r2000', icon: 'trophy', name: 'Wertung 2000', desc: 'Erreiche eine Taktikwertung von 2000.', test: (s) => s.puzzleRating.r >= 2000 && s.puzzleLog.length >= 10 },
  { id: 's3', icon: 'flame', name: 'Dranbleiben', desc: '3 Tage in Folge trainiert.', test: (s) => streak(s.days) >= 3 },
  { id: 's7', icon: 'flame', name: 'Eine Woche Schach', desc: '7 Tage in Folge trainiert.', test: (s) => streak(s.days) >= 7 },
  { id: 's30', icon: 'flame', name: 'Eiserne Disziplin', desc: '30 Tage in Folge trainiert.', test: (s) => streak(s.days) >= 30 },
  { id: 'g1', icon: 'bot', name: 'Erste Partie', desc: 'Spiele eine Partie gegen einen Bot.', test: (s) => botGames(s).length >= 1 },
  { id: 'w1', icon: 'trophy', name: 'Erster Sieg', desc: 'Gewinne eine Partie gegen einen Bot.', test: (s) => wins(s).length >= 1 },
  { id: 'w1400', icon: 'sword', name: 'Clubspieler-Niveau', desc: 'Besiege einen Bot mit 1400+ Elo.', test: (s) => wins(s).some((g) => g.botElo >= 1400) },
  { id: 'w1800', icon: 'crown', name: 'Meisterschüler', desc: 'Besiege einen Bot mit 1800+ Elo.', test: (s) => wins(s).some((g) => g.botElo >= 1800) },
  { id: 'l1', icon: 'book', name: 'Theoretiker', desc: 'Lerne deine erste Eröffnungslinie.', test: (s) => learnedLines(s) >= 1 },
  { id: 'l15', icon: 'book', name: 'Eröffnungskenner', desc: 'Lerne 15 Eröffnungslinien.', test: (s) => learnedLines(s) >= 15 },
  { id: 'l40', icon: 'cap', name: 'Wandelndes Lexikon', desc: 'Lerne 40 Eröffnungslinien.', test: (s) => learnedLines(s) >= 40 },
  { id: 'rv3', icon: 'search', name: 'Selbstkritisch', desc: 'Analysiere 3 deiner Partien.', test: (s) => s.games.filter((g) => g.review || g.acc).length >= 3 },
  { id: 'st15', icon: 'zap', name: 'Sturmläufer', desc: 'Erreiche 15 Punkte im Aufgaben-Sturm.', test: (s) => s.storm.best >= 15 },
  { id: 'st30', icon: 'zap', name: 'Orkan', desc: 'Erreiche 30 Punkte im Aufgaben-Sturm.', test: (s) => s.storm.best >= 30 },
  { id: 'e3', icon: 'flag', name: 'Endspielprofi', desc: 'Meistere 3 Endspiellektionen.', test: (s) => Object.values(s.endgames).filter((e) => e.solved).length >= 3 },
  { id: 'c20', icon: 'target', name: 'Orientierungssinn', desc: 'Finde 20 Felder im Koordinatentraining.', test: (s) => s.coordBest >= 20 },
];

export function checkAchievements() {
  const s = useStore.getState();
  for (const a of ACHIEVEMENTS) {
    if (!s.achievements[a.id] && a.test(s)) {
      if (s.unlock(a.id)) {
        toast({ icon: a.icon, title: `Erfolg: ${a.name}`, text: a.desc });
        playSound('confirm');
      }
    }
  }
}
