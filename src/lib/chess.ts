import { Chess, type Move, type Square } from 'chess.js';
import type { Key } from '@lichess-org/chessground/types';

export type Color = 'white' | 'black';
export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

export function toDests(chess: Chess): Map<Key, Key[]> {
  const dests = new Map<Key, Key[]>();
  for (const m of chess.moves({ verbose: true })) {
    const list = dests.get(m.from as Key);
    if (list) list.push(m.to as Key);
    else dests.set(m.from as Key, [m.to as Key]);
  }
  return dests;
}

export function turnColor(fenOrChess: string | Chess): Color {
  const t = typeof fenOrChess === 'string' ? fenOrChess.split(' ')[1] : fenOrChess.turn();
  return t === 'b' ? 'black' : 'white';
}

export const opposite = (c: Color): Color => (c === 'white' ? 'black' : 'white');

export function epd(fen: string): string {
  return fen.split(' ').slice(0, 4).join(' ');
}

export function moveToUci(m: { from: string; to: string; promotion?: string }): string {
  return m.from + m.to + (m.promotion ?? '');
}

export function parseUci(uci: string): { from: Square; to: Square; promotion?: string } {
  return { from: uci.slice(0, 2) as Square, to: uci.slice(2, 4) as Square, promotion: uci[4] };
}

/** Spielt einen UCI-Zug; liefert den chess.js-Zug oder null, wenn illegal. */
export function playUci(chess: Chess, uci: string): Move | null {
  try {
    return chess.move(parseUci(uci));
  } catch {
    return null;
  }
}

export function playSan(chess: Chess, san: string): Move | null {
  try {
    return chess.move(san);
  } catch {
    return null;
  }
}

export function uciLineToSan(fen: string, ucis: string[], max = 99): string[] {
  const chess = new Chess(fen);
  const out: string[] = [];
  for (const u of ucis.slice(0, max)) {
    const m = playUci(chess, u);
    if (!m) break;
    out.push(m.san);
  }
  return out;
}

export function sanLineToUci(fen: string, sans: string[]): string[] {
  const chess = new Chess(fen);
  const out: string[] = [];
  for (const s of sans) {
    const m = playSan(chess, s);
    if (!m) break;
    out.push(moveToUci(m));
  }
  return out;
}

export function fenAfterSans(sans: string[], startFen = START_FEN): string {
  const chess = new Chess(startFen);
  for (const s of sans) playSan(chess, s);
  return chess.fen();
}

export function isPromotion(chess: Chess, from: string, to: string): boolean {
  const p = chess.get(from as Square);
  return !!p && p.type === 'p' && (to[1] === '8' || to[1] === '1');
}

export type Notation = 'figurine' | 'san' | 'de';
const FIG: Record<string, string> = { K: '♔', Q: '♕', R: '♖', B: '♗', N: '♘' };
const DE: Record<string, string> = { K: 'K', Q: 'D', R: 'T', B: 'L', N: 'S' };

export function formatSan(san: string, notation: Notation): string {
  if (notation === 'san') return san;
  const map = notation === 'figurine' ? FIG : DE;
  // auch Umwandlungen wie "e8=Q" werden übersetzt
  return san.replace(/[KQRBN]/g, (c) => map[c]);
}

export function moveNumberLabel(ply: number): string {
  // ply: 0-basiert ab Startstellung
  const n = Math.floor(ply / 2) + 1;
  return ply % 2 === 0 ? `${n}.` : `${n}…`;
}

const VALUES: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

export function materialInfo(fen: string) {
  const board = fen.split(' ')[0];
  const count: Record<string, number> = {};
  for (const ch of board) if (/[a-zA-Z]/.test(ch)) count[ch] = (count[ch] || 0) + 1;
  const start: Record<string, number> = { p: 8, n: 2, b: 2, r: 2, q: 1 };
  const capturedByWhite: string[] = [];
  const capturedByBlack: string[] = [];
  let white = 0;
  let black = 0;
  for (const t of ['q', 'r', 'b', 'n', 'p']) {
    const w = count[t.toUpperCase()] || 0;
    const b = count[t] || 0;
    white += w * VALUES[t];
    black += b * VALUES[t];
    for (let i = 0; i < Math.max(0, start[t] - b); i++) capturedByWhite.push(t);
    for (let i = 0; i < Math.max(0, start[t] - w); i++) capturedByBlack.push(t);
  }
  return { capturedByWhite, capturedByBlack, diff: white - black };
}

export const PIECE_GLYPH: Record<string, string> = { p: '♟', n: '♞', b: '♝', r: '♜', q: '♛', k: '♚' };

export function pieceValue(t: string): number {
  return VALUES[t] ?? 0;
}

export function gameOverReason(chess: Chess): { result: string; reason: string } | null {
  if (chess.isCheckmate()) return { result: chess.turn() === 'w' ? '0-1' : '1-0', reason: 'Schachmatt' };
  if (chess.isStalemate()) return { result: '1/2-1/2', reason: 'Patt' };
  if (chess.isInsufficientMaterial()) return { result: '1/2-1/2', reason: 'Ungenügendes Material' };
  if (chess.isThreefoldRepetition()) return { result: '1/2-1/2', reason: 'Dreifache Stellungswiederholung' };
  if (chess.isDrawByFiftyMoves()) return { result: '1/2-1/2', reason: '50-Züge-Regel' };
  return null;
}

/** Ist eine Figur auf `sq` angegriffen und schlechter verteidigt (grobe Hängende-Figur-Prüfung)? */
export function isHanging(chess: Chess, sq: Square): boolean {
  const piece = chess.get(sq);
  if (!piece) return false;
  const enemy = piece.color === 'w' ? 'b' : 'w';
  const attackers = chess.attackers(sq, enemy);
  if (!attackers.length) return false;
  const defenders = chess.attackers(sq, piece.color);
  const myVal = VALUES[piece.type];
  const cheapest = Math.min(...attackers.map((a) => VALUES[chess.get(a)?.type ?? 'k'] || 99));
  return defenders.length === 0 || cheapest < myVal;
}

export function squareColor(sq: string): 'light' | 'dark' {
  const f = sq.charCodeAt(0) - 97;
  const r = +sq[1] - 1;
  return (f + r) % 2 === 1 ? 'light' : 'dark';
}

export const ALL_SQUARES: string[] = (() => {
  const out: string[] = [];
  for (let r = 8; r >= 1; r--) for (let f = 0; f < 8; f++) out.push(String.fromCharCode(97 + f) + r);
  return out;
})();

/** PGN aus SAN-Liste bauen */
export function buildPgn(sans: string[], headers: Record<string, string> = {}, startFen?: string): string {
  const h: Record<string, string> = { Event: 'Schachatelier', Site: 'Schachatelier', Date: new Date().toISOString().slice(0, 10).replace(/-/g, '.'), ...headers };
  if (startFen && startFen !== START_FEN) Object.assign(h, { SetUp: '1', FEN: startFen });
  const head = Object.entries(h).map(([k, v]) => `[${k} "${v}"]`).join('\n');
  const blackFirst = startFen ? startFen.split(' ')[1] === 'b' : false;
  const startNo = startFen ? +startFen.split(' ')[5] || 1 : 1;
  const parts: string[] = [];
  sans.forEach((s, i) => {
    const ply = i + (blackFirst ? 1 : 0);
    const no = startNo + Math.floor(ply / 2);
    if (ply % 2 === 0) parts.push(`${no}. ${s}`);
    else if (i === 0) parts.push(`${no}... ${s}`);
    else parts.push(s);
  });
  return `${head}\n\n${parts.join(' ')} ${h.Result ?? '*'}`;
}
