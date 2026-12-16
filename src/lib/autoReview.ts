// Partie mit Stockfish auswerten, speichern und eigene Fehler als Trainingsaufgaben übernehmen.
// Wird von der Analyse-Seite und automatisch nach Lichess-Partien genutzt.
import { analyzeGame } from './review';
import { useStore } from './store';
import { newCard } from './srs';
import { checkAchievements } from './achievements';
import { sanLineToUci } from './chess';
import type { GameRecord, MistakeCard, ReviewData } from './types';

const running = new Map<string, Promise<ReviewData>>();

export function reviewAndStore(game: GameRecord, onProgress?: (done: number, total: number, partial: number[]) => void): Promise<ReviewData> {
  const existing = running.get(game.id);
  if (existing) return existing;
  const p = analyzeGame(game.startFen, game.sans, onProgress ?? (() => {})).then((r) => {
    const st = useStore.getState();
    st.updateGame(game.id, { review: r });
    st.addXp(10);
    // Eigene Fehler werden zu Trainingsaufgaben
    const myColor = game.userColor === 'white' ? 'w' : 'b';
    const cards: MistakeCard[] = r.moves
      .filter((m) => m.color === myColor && (m.cls === 'mistake' || m.cls === 'blunder' || m.cls === 'miss') && m.best)
      .map((m) => {
        // Zugfolge für das Training: beste Fortsetzung + was nach dem Partiezug gedroht hätte
        const idx = r.moves.indexOf(m);
        const line = m.bestLine?.length ? sanLineToUci(m.fenBefore, m.bestLine) : [];
        const next = r.moves[idx + 1];
        const refute = next?.bestLine?.length ? sanLineToUci(m.fenAfter, next.bestLine).slice(0, 6) : [];
        return {
          id: `${game.id}-${m.ply}`,
          fen: m.fenBefore,
          played: m.san,
          best: m.best,
          bestSan: m.bestSan,
          gameId: game.id,
          cls: m.cls,
          date: Date.now(),
          card: newCard(),
          line: line[0] === m.best ? line : undefined,
          refute: refute.length ? refute : undefined,
          evalBefore: m.evalBefore,
          evalAfter: m.evalAfter,
        };
      });
    // Partien zu zweit: beide Seiten sind „du“ – daraus keine persönlichen Aufgaben machen
    if (cards.length && game.source !== 'local') st.addMistakes(cards);
    checkAchievements();
    return r;
  });
  running.set(game.id, p);
  void p.finally(() => running.delete(game.id));
  return p;
}
