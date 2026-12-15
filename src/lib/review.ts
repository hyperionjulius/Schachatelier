import { Chess, type Square } from 'chess.js';
import { getEngine, lineToCp, winPercent, type EngineLine } from './engine';
import { isHanging, moveToUci, pieceValue, uciLineToSan } from './chess';
import { loadOpenings } from './openings';
import type { Classification, ReviewData, ReviewMove } from './types';

export const CLS: Record<Classification, { label: string; sym: string; color: string; order: number }> = {
  brilliant: { label: 'Brillant', sym: '!!', color: 'var(--sa-brilliant)', order: 0 },
  great: { label: 'Großartig', sym: '!', color: 'var(--sa-great)', order: 1 },
  best: { label: 'Bester Zug', sym: '★', color: 'var(--sa-best)', order: 2 },
  excellent: { label: 'Exzellent', sym: '👍', color: 'var(--sa-excellent)', order: 3 },
  good: { label: 'Gut', sym: '✓', color: 'var(--sa-good)', order: 4 },
  book: { label: 'Theorie', sym: '📖', color: 'var(--sa-book)', order: 5 },
  inaccuracy: { label: 'Ungenauigkeit', sym: '?!', color: 'var(--sa-inaccuracy)', order: 6 },
  mistake: { label: 'Fehler', sym: '?', color: 'var(--sa-mistake)', order: 7 },
  miss: { label: 'Verpasst', sym: '✗', color: 'var(--sa-miss)', order: 8 },
  blunder: { label: 'Patzer', sym: '??', color: 'var(--sa-blunder)', order: 9 },
};

/** Hex-Farben für SVG auf dem Brett (CSS-Variablen funktionieren dort nicht zuverlässig) */
export const CLS_HEX: Record<Classification, string> = {
  brilliant: '#1bada6',
  great: '#5c8bb0',
  best: '#81b64c',
  excellent: '#96bc4b',
  good: '#95af8a',
  book: '#a88865',
  inaccuracy: '#f7c631',
  mistake: '#ffa459',
  miss: '#ff7769',
  blunder: '#fa412d',
};

export function accuracyFromLoss(loss: number): number {
  return Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * loss) - 3.1669));
}

function terminal(chess: Chess): number | null {
  if (chess.isCheckmate()) return chess.turn() === 'w' ? -10000 : 10000;
  if (chess.isDraw() || chess.isStalemate()) return 0;
  return null;
}

/** Wurde mit dem Zug Material geopfert? (Figur steht danach hängend, oder Qualität verloren) */
function isSacrifice(fenBefore: string, uci: string): boolean {
  const c = new Chess(fenBefore);
  const m = c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  if (!m || m.piece === 'p' || m.piece === 'k') return false;
  if (c.isCheckmate()) return false;
  const capturedVal = m.captured ? pieceValue(m.captured) : 0;
  if (pieceValue(m.piece) - capturedVal < 2) return false;
  return isHanging(c, m.to as Square);
}

export async function analyzeGame(
  startFen: string,
  sans: string[],
  onProgress: (done: number, total: number, partial: number[]) => void,
  depth = 12,
): Promise<ReviewData> {
  const chess = new Chess(startFen);
  const fens = [chess.fen()];
  const ucis: string[] = [];
  for (const s of sans) {
    const m = chess.move(s);
    ucis.push(moveToUci(m));
    fens.push(chess.fen());
  }
  const { byEpd } = await loadOpenings();
  const engine = getEngine('review');
  const lines: EngineLine[][] = [];
  const evals: number[] = [];
  for (let i = 0; i < fens.length; i++) {
    const c = new Chess(fens[i]);
    const t = terminal(c);
    if (t !== null) {
      lines.push([]);
      evals.push(t);
    } else {
      const r = await engine.search(fens[i], { depth, movetime: 900, multipv: 2 });
      lines.push(r.lines);
      evals.push(lineToCp(r.lines[0]));
    }
    onProgress(i + 1, fens.length, evals.slice());
  }

  const moves: ReviewMove[] = [];
  let lastOpening: string | undefined;
  let inBook = true;
  for (let i = 0; i < sans.length; i++) {
    const color = fens[i].split(' ')[1] as 'w' | 'b';
    const pov = (cp: number) => (color === 'w' ? winPercent(cp) : 100 - winPercent(cp));
    const winBefore = pov(evals[i]);
    const winAfter = pov(evals[i + 1]);
    const loss = Math.max(0, winBefore - winAfter);
    const bestLine = lines[i][0];
    const best = bestLine?.pv[0] ?? '';
    const uci = ucis[i];
    const epdAfter = fens[i + 1].split(' ').slice(0, 4).join(' ');
    const book = inBook && byEpd.get(epdAfter);
    if (book) lastOpening = book.name;
    else inBook = false;

    let cls: Classification;
    if (book && loss < 6) cls = 'book';
    else if (uci === best || loss < 0.6) {
      cls = 'best';
      const second = lines[i][1];
      const secondLoss = second ? Math.max(0, winBefore - pov(lineToCp(second))) : 0;
      const prev = i > 0 ? new Chess(fens[i - 1]).move(sans[i - 1]) : null;
      const recapture = prev?.captured && prev.to === uci.slice(2, 4);
      if (isSacrifice(fens[i], uci) && winAfter >= 50 && winBefore < 97) cls = 'brilliant';
      else if (second && secondLoss >= 15 && !recapture && winAfter > 35 && winBefore < 92) cls = 'great';
    } else if (loss < 2) cls = 'excellent';
    else if (loss < 5) cls = 'good';
    else if (loss < 10) cls = 'inaccuracy';
    else {
      cls = loss < 20 ? 'mistake' : 'blunder';
      // „Verpasst“: Der Gegner hatte gerade gepatzt und die Chance wurde nicht genutzt
      if (i > 0 && moves[i - 1]) {
        const prevLoss = moves[i - 1].winLoss;
        const winTwoAgo = pov(evals[i - 1]);
        if (prevLoss >= 10 && winAfter >= winTwoAgo - 5) cls = 'miss';
      }
    }
    const after = lines[i + 1]?.[0];
    moves.push({
      ply: i + 1,
      san: sans[i],
      uci,
      color,
      fenBefore: fens[i],
      fenAfter: fens[i + 1],
      evalBefore: evals[i],
      evalAfter: evals[i + 1],
      mateAfter: after?.mate,
      winLoss: loss,
      best,
      bestSan: best ? uciLineToSan(fens[i], [best])[0] ?? '' : '',
      bestLine: bestLine ? uciLineToSan(fens[i], bestLine.pv, 8) : [],
      cls,
      accuracy: book ? 100 : accuracyFromLoss(loss),
    });
  }

  const acc = (c: 'w' | 'b') => {
    const list = moves.filter((m) => m.color === c);
    if (!list.length) return 0;
    // harmonisches Mittel bestraft einzelne grobe Fehler stärker (ähnlich wie Lichess)
    const harmonic = list.length / list.reduce((s, m) => s + 1 / Math.max(5, m.accuracy), 0);
    const mean = list.reduce((s, m) => s + m.accuracy, 0) / list.length;
    return Math.round(((harmonic + mean) / 2) * 10) / 10;
  };
  return { moves, evals, accuracy: { w: acc('w'), b: acc('b') }, depth, opening: lastOpening };
}

/** Kurze, menschenlesbare Erklärung zu einem bewerteten Zug */
export function explainMove(m: ReviewMove, fmt: (s: string) => string): string {
  const name = CLS[m.cls].label;
  const better = m.bestSan && m.cls !== 'best' && m.cls !== 'brilliant' && m.cls !== 'great' && m.cls !== 'book';
  switch (m.cls) {
    case 'brilliant':
      return `${fmt(m.san)} ist brillant! Ein starkes Opfer, das der Gegner nicht annehmen sollte.`;
    case 'great':
      return `${fmt(m.san)} ist großartig – der einzige Zug, der den Vorteil hält.`;
    case 'best':
      return `${fmt(m.san)} ist der beste Zug.`;
    case 'book':
      return `${fmt(m.san)} ist ein bekannter Theoriezug.`;
    case 'excellent':
    case 'good':
      return `${fmt(m.san)} ist ${name.toLowerCase()}. ${better ? `Am genauesten war ${fmt(m.bestSan)}.` : ''}`;
    case 'miss':
      return `${fmt(m.san)} verpasst eine Chance – der Gegner hatte gerade einen Fehler gemacht. ${fmt(m.bestSan)} hätte ihn bestraft.`;
    default: {
      const mate = m.mateAfter !== undefined && Math.sign(m.mateAfter) === (m.color === 'w' ? -1 : 1);
      const extra = mate ? ` Jetzt droht Matt in ${Math.abs(m.mateAfter!)}.` : '';
      return `${fmt(m.san)} ist ${m.cls === 'inaccuracy' ? 'eine Ungenauigkeit' : m.cls === 'mistake' ? 'ein Fehler' : 'ein Patzer'}.${extra} Besser war ${fmt(m.bestSan)}.`;
    }
  }
}
