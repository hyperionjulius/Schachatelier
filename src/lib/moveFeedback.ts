import { Chess, type Move, type Square } from 'chess.js';
import { formatSan, isHanging, parseUci, pieceValue, uciLineToSan } from './chess';
import { lineToCp, type EngineLine } from './engine';

export type MoveQuality = 'good' | 'inaccuracy' | 'mistake' | 'blunder';

export interface MoveFeedbackData {
  playedSan: string;
  playedUci: string;
  bestSan: string;
  bestUci: string;
  lossCp: number;
  quality: MoveQuality;
  label: string;
  consequence: string;
  betterIdea: string;
  playedLineSan: string[];
  bestLineSan: string[];
  playedLineUci?: string[];
  bestLineUci?: string[];
  beforeFen: string;
  afterFen: string;
}

export interface ClassifyMoveFeedbackInput {
  beforeFen: string;
  afterFen: string;
  playedUci: string;
  playedSan: string;
  beforeLines: EngineLine[];
  afterLines: EngineLine[];
  playerColor: 'white' | 'black' | 'w' | 'b';
}

const PIECE_NAME_DE: Record<string, string> = {
  p: 'Bauer',
  n: 'Springer',
  b: 'Läufer',
  r: 'Turm',
  q: 'Dame',
  k: 'König',
};

const PIECE_ACC_DE: Record<string, string> = {
  p: 'den Bauern',
  n: 'den Springer',
  b: 'den Läufer',
  r: 'den Turm',
  q: 'die Dame',
  k: 'den König',
};

const CENTER_SQUARES = new Set(['d4', 'd5', 'e4', 'e5', 'c4', 'c5', 'f4', 'f5']);

function isWhiteColor(c: 'white' | 'black' | 'w' | 'b'): boolean {
  return c === 'white' || c === 'w';
}

function qualityFromLoss(lossCp: number): { quality: MoveQuality; label: string } {
  if (lossCp < 35) return { quality: 'good', label: 'Guter Zug' };
  if (lossCp < 90) return { quality: 'inaccuracy', label: 'Ungenau' };
  if (lossCp < 170) return { quality: 'mistake', label: 'Fehler' };
  return { quality: 'blunder', label: 'Klarer Fehler' };
}

function detectConsequence(
  afterFen: string,
  beforeLine: EngineLine | undefined,
  afterLine: EngineLine | undefined,
  playerIsWhite: boolean,
  quality: MoveQuality,
): string {
  const playerSign = playerIsWhite ? 1 : -1;

  // 1. Opponent has forced mate after our move
  if (afterLine?.mate !== undefined && afterLine.mate * playerSign < 0) {
    const n = Math.abs(afterLine.mate);
    return n === 1
      ? 'Erlaubt dem Gegner sofortiges Schachmatt im nächsten Zug.'
      : `Ermöglicht dem Gegner ein zwingendes Matt in ${n} Zügen.`;
  }

  // 2. Missed our own forced mate
  if (
    beforeLine?.mate !== undefined &&
    beforeLine.mate * playerSign > 0 &&
    (afterLine?.mate === undefined || afterLine.mate * playerSign <= 0)
  ) {
    return 'Vergibt eine zwingende Mattkombination.';
  }

  if (quality === 'good') {
    return 'Hält die Stellung stabil und lässt keine direkten taktischen Probleme zu.';
  }

  try {
    const afterChess = new Chess(afterFen);
    const myColor = playerIsWhite ? 'w' : 'b';
    const replyUci = afterLine?.pv?.[0];

    // 3. Check if opponent's best reply is a painful capture or check
    if (replyUci && replyUci.length >= 4) {
      const targetSq = replyUci.slice(2, 4) as Square;
      const targetPiece = afterChess.get(targetSq);
      const replyCopy = new Chess(afterFen);
      let replyMove: Move | null = null;
      try {
        replyMove = replyCopy.move(parseUci(replyUci));
      } catch {
        replyMove = null;
      }

      if (replyMove) {
        const replyDe = formatSan(replyMove.san, 'de');
        if (replyMove.san.includes('#')) {
          return `Der Gegner setzt direkt mit ${replyDe} Matt.`;
        }
        if (targetPiece && targetPiece.color === myColor && pieceValue(targetPiece.type) >= 3) {
          return `Lässt ${PIECE_ACC_DE[targetPiece.type]} auf ${targetSq} ungeschützt (${replyDe}).`;
        }
        if (replyMove.san.includes('+')) {
          return `Lässt ein unangenehmes Schach (${replyDe}) mit Tempoverlust zu.`;
        }

        // Check if opponent's reply attacks our queen or rook
        const enemy = playerIsWhite ? 'b' : 'w';
        const board = replyCopy.board();
        for (const row of board) {
          for (const sq of row) {
            if (!sq || sq.color !== myColor) continue;
            if ((sq.type === 'q' || sq.type === 'r') && replyCopy.attackers(sq.square, enemy).length > 0 && isHanging(replyCopy, sq.square)) {
              return `Nach ${replyDe} gerät ${sq.type === 'q' ? 'deine Dame' : 'dein Turm'} auf ${sq.square} unter Druck.`;
            }
          }
        }

        if (targetPiece && targetPiece.color === myColor && targetPiece.type === 'p') {
          return `Verliert einen wichtigen Bauern auf ${targetSq} nach ${replyDe}.`;
        }
      }
    }

    // 4. Scan for any hanging piece of player's color on afterFen
    let worstPiece: { type: string; sq: Square; val: number } | null = null;
    for (const row of afterChess.board()) {
      for (const cell of row) {
        if (!cell || cell.color !== myColor || cell.type === 'k') continue;
        if (isHanging(afterChess, cell.square)) {
          const val = pieceValue(cell.type);
          if (!worstPiece || val > worstPiece.val) {
            worstPiece = { type: cell.type, sq: cell.square, val };
          }
        }
      }
    }
    if (worstPiece && worstPiece.val >= 3) {
      return `Dein ${PIECE_NAME_DE[worstPiece.type]} auf ${worstPiece.sq} steht nun ungedeckt oder schlecht verteidigt.`;
    }
  } catch {
    // Fallback below
  }

  return quality === 'blunder'
    ? 'Kostet entscheidendes Material oder zerstört die eigene Königsstellung.'
    : 'Gibt dem Gegner spürbares Gegenspiel und verschlechtert die Stellung.';
}

function detectBetterIdea(
  beforeFen: string,
  bestUci: string,
  bestSan: string,
  playedUci: string,
  quality: MoveQuality,
): string {
  if (!bestUci || bestUci === playedUci || quality === 'good') {
    return 'Das entspricht bereits dem stärksten Plan in dieser Stellung.';
  }

  const bestDe = formatSan(bestSan, 'de');

  if (bestSan.startsWith('O-O-O')) {
    return `${bestDe} bringt den König in Sicherheit und aktiviert den Turm im Zentrum.`;
  }
  if (bestSan.startsWith('O-O')) {
    return `${bestDe} sichert den König frühzeitig und verbindet die Türme.`;
  }
  if (bestSan.includes('#')) {
    return `${bestDe} setzt sofort Schachmatt.`;
  }

  try {
    const chess = new Chess(beforeFen);
    const parsed = parseUci(bestUci);
    const moving = chess.get(parsed.from);
    const target = chess.get(parsed.to);
    const move = chess.move(parsed);

    if (move) {
      if (move.san.includes('+')) {
        return `${bestDe} gewinnt Tempo mit Schach und zwingt den Gegner in die Defensive.`;
      }
      if (target) {
        return `${bestDe} schlägt ${PIECE_ACC_DE[target.type]} auf ${parsed.to} und nutzt die Taktik aus.`;
      }
      if (moving && (moving.type === 'n' || moving.type === 'b')) {
        const backRank = moving.color === 'w' ? '1' : '8';
        if (parsed.from[1] === backRank) {
          return `${bestDe} entwickelt den ${PIECE_NAME_DE[moving.type]} aktiv ins Spiel.`;
        }
      }
      if (CENTER_SQUARES.has(parsed.to)) {
        return `${bestDe} übernimmt wichtige Kontrolle über das Zentrum (${parsed.to}).`;
      }
      if (moving?.type === 'r') {
        return `${bestDe} aktiviert den Turm auf einer starken Linie.`;
      }
      if (moving?.type === 'q') {
        return `${bestDe} positioniert die Dame aktiver und erhöht den Druck.`;
      }
    }
  } catch {
    // Fallback below
  }

  return `${bestDe} hält die bessere Figurenkoordination und mehr Kontrolle über die Stellung.`;
}

export function classifyMoveFeedback(input: ClassifyMoveFeedbackInput): MoveFeedbackData {
  const { beforeFen, afterFen, playedUci, playedSan, beforeLines, afterLines, playerColor } = input;
  const white = isWhiteColor(playerColor);
  const sign = white ? 1 : -1;

  const beforeTop = beforeLines[0];
  const afterTop = afterLines[0];

  const bestUci = beforeTop?.pv?.[0] ?? playedUci;
  const bestSanRaw = beforeTop?.pv?.length ? (uciLineToSan(beforeFen, [bestUci], 1)[0] ?? playedSan) : playedSan;

  let lossCp = 0;
  if (bestUci !== playedUci && beforeTop && afterTop) {
    const beforePlayerCp = lineToCp(beforeTop) * sign;
    const afterPlayerCp = lineToCp(afterTop) * sign;
    lossCp = Math.max(0, Math.round(beforePlayerCp - afterPlayerCp));
  }

  const { quality, label } = qualityFromLoss(lossCp);

  const bestLineUci = beforeTop?.pv?.slice(0, 6) ?? (bestUci ? [bestUci] : []);
  const bestLineSan = uciLineToSan(beforeFen, bestLineUci, 6).map((s) => formatSan(s, 'de'));

  const replyUcis = afterTop?.pv?.slice(0, 5) ?? [];
  const playedLineUci = [playedUci, ...replyUcis];
  const playedLineSan = [
    formatSan(playedSan, 'de'),
    ...uciLineToSan(afterFen, replyUcis, 5).map((s) => formatSan(s, 'de')),
  ];

  const consequence = detectConsequence(afterFen, beforeTop, afterTop, white, quality);
  const betterIdea = detectBetterIdea(beforeFen, bestUci, bestSanRaw, playedUci, quality);

  return {
    playedSan: formatSan(playedSan, 'de'),
    playedUci,
    bestSan: formatSan(bestSanRaw, 'de'),
    bestUci,
    lossCp,
    quality,
    label,
    consequence,
    betterIdea,
    playedLineSan,
    bestLineSan,
    playedLineUci,
    bestLineUci,
    beforeFen,
    afterFen,
  };
}

const SPOKEN_PIECE: Record<string, string> = {
  K: 'König',
  D: 'Dame',
  Q: 'Dame',
  T: 'Turm',
  R: 'Turm',
  L: 'Läufer',
  B: 'Läufer',
  S: 'Springer',
  N: 'Springer',
};

function speakSingleSanToken(token: string): string {
  const clean = token.trim();
  if (!clean) return token;

  const castlingMatch = clean.match(/^(O-O-O|0-0-0|O-O|0-0)([+#!?]*)$/);
  if (castlingMatch) {
    const base = castlingMatch[1].length === 5 ? 'lange Rochade' : 'kurze Rochade';
    const suffix = castlingMatch[2];
    if (suffix.includes('#')) return `${base} Matt`;
    if (suffix.includes('+')) return `${base} Schach`;
    return base;
  }

  const sanMatch = clean.match(/^([KDQTLRSNB]?)([a-h]?[1-8]?)(x?)([a-h][1-8])(=?[KDQTLRSNB]?)([+#]?)([!?]*)$/);
  if (!sanMatch) return token;

  const [, piece, disamb, cap, dest, promo, check] = sanMatch;
  const parts: string[] = [];
  if (piece && SPOKEN_PIECE[piece]) parts.push(SPOKEN_PIECE[piece]);
  if (disamb) parts.push(disamb.split('').join(' '));
  if (cap) parts.push('schlägt');
  parts.push(`${dest[0]} ${dest[1]}`);
  if (promo) {
    const pLetter = promo.replace('=', '');
    if (SPOKEN_PIECE[pLetter]) parts.push(`Umwandlung in ${SPOKEN_PIECE[pLetter]}`);
  }
  if (check === '#') parts.push('Matt');
  else if (check === '+') parts.push('Schach');

  return parts.join(' ');
}

/** Übersetzt deutsche/englische Schachnotation in gut verständliches gesprochenes Deutsch. */
export function spokenChess(text: string): string {
  return text
    .replace(/\b(?:O-O-O|0-0-0|O-O|0-0)[+#!?]*\b/g, (m) => speakSingleSanToken(m))
    .replace(/\b[KDQTLRSNB]?[a-h]?[1-8]?x?[a-h][1-8](?:=?[KDQTLRSNB])?[+#]?[!?]*\b/g, (m) => {
      // Nur reine Züge übersetzen (keine normalen Wörter wie "da" oder "a")
      if (!/[a-h][1-8]/.test(m)) return m;
      return speakSingleSanToken(m);
    })
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/** Bereinigt typische deutsche Spracherkennungs-Fehler für Schachfragen. */
export function spokenQuestion(text: string): string {
  return text
    .replace(/\bbeste\s+zog\b/gi, 'beste Zug')
    .replace(/\bschach\s+matt\b/gi, 'Schachmatt')
    .replace(/\broch\s+ade\b/gi, 'Rochade')
    .replace(/\bfeld\s+([a-h])\s+([1-8])\b/gi, (_, f: string, r: string) => `Feld ${f.toLowerCase()}${r}`)
    .replace(/\b([a-h])\s+([1-8])\b/gi, (_, f: string, r: string) => `${f.toLowerCase()}${r}`)
    .replace(/\s{2,}/g, ' ')
    .trim();
}

const DE_TO_EN_PIECE: Record<string, string> = {
  S: 'N',
  L: 'B',
  T: 'R',
  D: 'Q',
  K: 'K',
};

function germanSanToEnglish(san: string): string {
  // Replace leading German piece letter and promotion piece letter
  let out = san;
  if (/^[SLTDK]/.test(out)) {
    out = DE_TO_EN_PIECE[out[0]] + out.slice(1);
  }
  out = out.replace(/=([SLTDK])$/, (_, p: string) => `=${DE_TO_EN_PIECE[p]}`);
  return out;
}

/**
 * Akzeptiert deutsche SAN (Sf3, Lc4, Td1, Dh5, O-O), englische SAN (Nf3, Bc4, Rd1, Qh5)
 * sowie UCI-Notation (e2e4, e7e8q). Mutiert `chess` nur bei legalem Zug.
 */
export function parseFlexibleSan(chess: Chess, input: string): Move | null {
  const raw = input
    .trim()
    .replace(/^\d+\.+\s*/, '')
    .replace(/[!?]+$/g, '')
    .replace(/0-0-0/g, 'O-O-O')
    .replace(/0-0/g, 'O-O')
    .replace(/×|:/g, 'x')
    .replace(/\s+/g, '');

  if (!raw) return null;

  // 1. UCI format (e.g. e2e4, e7e8q)
  if (/^[a-h][1-8][a-h][1-8][qrbnQRBN]?$/.test(raw)) {
    try {
      return chess.move({
        from: raw.slice(0, 2).toLowerCase() as Square,
        to: raw.slice(2, 4).toLowerCase() as Square,
        promotion: raw[4] ? raw[4].toLowerCase() : undefined,
      });
    } catch {
      // fall through
    }
  }

  // 2. Build candidate SAN strings (exact, German->English, normalized case)
  const candidates = new Set<string>();
  candidates.add(raw);
  candidates.add(germanSanToEnglish(raw));

  // Handle lowercase pawn moves or piece letters typed lazily (e.g. "E4", "sf3", "nf3")
  if (/^[a-h][1-8]$/.test(raw.toLowerCase())) {
    candidates.add(raw.toLowerCase());
  }
  if (/^[sltdknbrq]/i.test(raw) && raw.length >= 3) {
    const upperFirst = raw[0].toUpperCase() + raw.slice(1).toLowerCase().replace(/=([a-z])$/, (_, p: string) => `=${p.toUpperCase()}`);
    candidates.add(upperFirst);
    candidates.add(germanSanToEnglish(upperFirst));
  }

  for (const cand of candidates) {
    try {
      const m = chess.move(cand);
      if (m) return m;
    } catch {
      // try next candidate
    }
  }

  // 3. Fallback: match against legal verbose moves ignoring check/mate symbols
  const stripped = raw.replace(/[+#]/g, '');
  const strippedEn = germanSanToEnglish(stripped);
  const legal = chess.moves({ verbose: true });
  for (const m of legal) {
    const cleanSan = m.san.replace(/[+#]/g, '');
    if (cleanSan === stripped || cleanSan === strippedEn) {
      try {
        return chess.move(m.san);
      } catch {
        return null;
      }
    }
  }

  return null;
}
