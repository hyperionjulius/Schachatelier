import { Chess } from 'chess.js';
import { moveToUci } from './chess';

export interface LineMove {
  san: string;
  uci: string;
  fen: string; // Stellung nach dem Zug
  fenBefore: string;
  comment?: string;
}

export interface ParsedLine {
  intro?: string;
  moves: LineMove[];
}

const cache = new Map<string, ParsedLine>();

/** Zerlegt "e4 {Kommentar} e5 Nf3 …" in Züge mit Kommentaren und Stellungen. */
export function parseCoursePgn(pgn: string): ParsedLine {
  const hit = cache.get(pgn);
  if (hit) return hit;
  const chess = new Chess();
  const out: ParsedLine = { moves: [] };
  const re = /\{([^}]*)\}|(\S+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(pgn))) {
    if (m[1] !== undefined) {
      const text = m[1].trim();
      const last = out.moves[out.moves.length - 1];
      if (last) last.comment = last.comment ? `${last.comment} ${text}` : text;
      else out.intro = text;
      continue;
    }
    const tok = m[2].replace(/^\d+\.+/, '');
    if (!tok) continue;
    const before = chess.fen();
    const mv = chess.move(tok);
    out.moves.push({ san: mv.san, uci: moveToUci(mv), fen: chess.fen(), fenBefore: before });
  }
  cache.set(pgn, out);
  return out;
}

/** SAN-Liste ohne Kommentare */
export function lineSans(pgn: string): string[] {
  return parseCoursePgn(pgn).moves.map((m) => m.san);
}
