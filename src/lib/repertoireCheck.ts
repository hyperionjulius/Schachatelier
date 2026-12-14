// Nach einer Partie: Wo bin ich von meinem eigenen Repertoire abgewichen?
// Repertoire = eigene Repertoires (Editor) + alle Kurslinien, die schon gelernt wurden.
import { Chess } from 'chess.js';
import { epd } from './chess';
import { parseCoursePgn } from './coursePgn';
import { allCourses } from './openings';
import { lineKey, useStore } from './store';

export interface RepertoireDeviation {
  /** Halbzug (1-basiert), an dem abgewichen wurde */
  ply: number;
  moveNo: number;
  played: string;
  expected: string[];
  source: string;
  /** true: du selbst bist abgewichen, false: der Gegner hat das Repertoire verlassen */
  byUser: boolean;
}

export interface RepertoireReport {
  /** Wie viele Halbzüge im Repertoire gespielt wurden */
  inBook: number;
  deviation: RepertoireDeviation | null;
  /** Kein passendes Repertoire für diese Farbe vorhanden */
  empty: boolean;
}

interface Node {
  moves: Map<string, string>; // SAN -> Quelle
}

function buildTree(color: 'white' | 'black'): Map<string, Node> {
  const s = useStore.getState();
  const tree = new Map<string, Node>();
  for (const course of allCourses()) {
    if (course.side !== color) continue;
    for (const line of course.lines) {
      if (!course.custom && !s.lines[lineKey(course.id, line.id)]?.learned) continue;
      let parsed;
      try {
        parsed = parseCoursePgn(line.pgn);
      } catch {
        continue;
      }
      for (const m of parsed.moves) {
        const key = epd(m.fenBefore);
        let node = tree.get(key);
        if (!node) tree.set(key, (node = { moves: new Map() }));
        if (!node.moves.has(m.san)) node.moves.set(m.san, `${course.name} – ${line.name}`);
      }
    }
  }
  return tree;
}

/** Vergleicht eine Partie mit dem Repertoire der eigenen Farbe */
export function checkRepertoire(startFen: string, sans: string[], userColor: 'white' | 'black'): RepertoireReport {
  const tree = buildTree(userColor);
  if (!tree.size) return { inBook: 0, deviation: null, empty: true };
  const chess = new Chess(startFen);
  let inBook = 0;
  for (let i = 0; i < sans.length; i++) {
    const node = tree.get(epd(chess.fen()));
    if (!node) break;
    const san = sans[i];
    const turn = chess.turn() === 'w' ? 'white' : 'black';
    if (!node.moves.has(san)) {
      const expected = [...node.moves.keys()];
      return {
        inBook,
        empty: false,
        deviation: {
          ply: i + 1,
          moveNo: Math.floor(i / 2) + 1,
          played: san,
          expected,
          source: node.moves.get(expected[0]) ?? '',
          byUser: turn === userColor,
        },
      };
    }
    try {
      chess.move(san);
    } catch {
      break;
    }
    inBook++;
  }
  return { inBook, deviation: null, empty: false };
}
