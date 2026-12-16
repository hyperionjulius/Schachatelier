import type { Card } from './srs';

export interface Puzzle {
  id: string;
  fen: string;
  moves: string[]; // erster Zug = Gegnerzug, danach Lösung
  rating: number;
  themes: string[];
  openings: string[];
}

export type Classification =
  | 'brilliant'
  | 'great'
  | 'best'
  | 'excellent'
  | 'good'
  | 'book'
  | 'inaccuracy'
  | 'mistake'
  | 'miss'
  | 'blunder';

export interface ReviewMove {
  ply: number;
  san: string;
  uci: string;
  color: 'w' | 'b';
  fenBefore: string;
  fenAfter: string;
  evalBefore: number; // Weiß-Sicht, cp (Matt gemappt)
  evalAfter: number;
  mateAfter?: number;
  winLoss: number; // Verlust an Gewinnchance (0–100) aus Sicht des Ziehenden
  best: string; // uci
  bestSan: string;
  bestLine: string[]; // SAN
  cls: Classification;
  accuracy: number;
}

export interface ReviewData {
  moves: ReviewMove[];
  evals: number[]; // cp pro Halbzug inkl. Startstellung
  accuracy: { w: number; b: number };
  depth: number;
  opening?: string;
}

export interface GameRecord {
  id: string;
  date: number;
  botId: string;
  botName: string;
  botElo: number;
  userColor: 'white' | 'black';
  result: '1-0' | '0-1' | '1/2-1/2';
  reason: string;
  startFen: string;
  sans: string[];
  opening?: string;
  timeControl: string;
  review?: ReviewData;
  /** Genauigkeit bleibt erhalten, auch wenn die ausführliche Analyse älterer Partien entfernt wird */
  acc?: { w: number; b: number };
  courseId?: string;
  /** Herkunft: Bot-Partie (Standard), zu zweit am Gerät oder importiert */
  source?: GameSource;
  white?: string;
  black?: string;
  url?: string;
}

export type GameSource = 'bot' | 'local' | 'lichess' | 'chesscom' | 'pgn';

/** Laufende Bot-Partie, damit sie nach dem Verlassen der Seite fortgesetzt werden kann */
export interface ActiveGame {
  id: string;
  botId: string;
  botElo: number;
  userColor: 'white' | 'black';
  tc: string;
  assist: boolean;
  courseId?: string;
  startFen: string;
  sans: string[];
  clocks?: { white: number; black: number };
  updatedAt: number;
}

export interface MistakeCard {
  id: string;
  fen: string;
  played: string; // SAN
  best: string; // uci
  bestSan: string;
  gameId: string;
  cls: Classification;
  date: number;
  card: Card;
  /** Beste Zugfolge ab `fen` (UCI, erster Zug = `best`) – für das Training als Zugfolge */
  line?: string[];
  /** Beste Antwort des Gegners auf den Partiezug (UCI ab der Stellung nach `played`) */
  refute?: string[];
  /** Bewertung aus Sicht von Weiß (cp) vor bzw. nach dem Partiezug */
  evalBefore?: number;
  evalAfter?: number;
}

export interface CourseLine {
  id: string;
  name: string;
  pgn: string; // SAN-Züge mit {Kommentaren}
}

export interface Course {
  id: string;
  name: string;
  side: 'white' | 'black';
  level: 1 | 2 | 3 | 4; // Einsteiger … Experte
  eco: string;
  emoji: string;
  color: string;
  tagline: string;
  description: string;
  ideas: string[];
  puzzleTag?: string;
  lines: CourseLine[];
  custom?: boolean;
}

export interface LineProgress {
  learned: boolean;
  card?: Card;
  mistakes: Record<string, number>; // ply -> Anzahl Fehler
  reps: number;
}

export interface DayStats {
  xp: number;
  puzzles: number;
  lines: number;
  games: number;
}

// ---------- Veraltete Darstellungsfelder (nur noch für Sync-Abwärtskompatibilität erhalten; Darstellung steuert jetzt Museion unter src/app/appearance.ts) ----------
/** @deprecated Wird nicht mehr von der Oberfläche genutzt; verbleibt für Server-Sync-Kompatibilität. */
export const UI_THEME_IDS = ['atelier', 'system', 'slate', 'midnight', 'forest', 'paper', 'sand'] as const;
/** @deprecated */
export type UiThemeId = (typeof UI_THEME_IDS)[number];

/** @deprecated */
export const ACCENT_IDS = ['sage', 'emerald', 'ocean', 'amber', 'violet', 'coral'] as const;
/** @deprecated */
export type AccentId = (typeof ACCENT_IDS)[number];

/** @deprecated */
export const UI_FONT_IDS = ['dm-sans', 'manrope', 'system', 'serif'] as const;
/** @deprecated */
export type UiFontId = (typeof UI_FONT_IDS)[number];

/** @deprecated */
export const UI_SCALES = [92, 100, 108, 115] as const;
/** @deprecated */
export type UiScale = (typeof UI_SCALES)[number];

/** @deprecated */
export const DENSITIES = ['compact', 'comfortable', 'spacious'] as const;
/** @deprecated */
export type Density = (typeof DENSITIES)[number];

/** @deprecated */
export const RADIUS_IDS = ['sharp', 'atelier', 'soft'] as const;
/** @deprecated */
export type RadiusId = (typeof RADIUS_IDS)[number];

/**
 * @deprecated Veraltete Oberflächenfelder im Sync-Format. Darstellung wird pro Gerät in `schachatelier.appearance` (Museion) gespeichert.
 */
export interface UiAppearance {
  uiTheme: UiThemeId;
  accent: AccentId;
  uiFont: UiFontId;
  uiScale: UiScale;
  density: Density;
  radius: RadiusId;
  reducedMotion: boolean;
}

/** @deprecated */
export const UI_APPEARANCE_DEFAULTS: UiAppearance = {
  uiTheme: 'atelier',
  accent: 'sage',
  uiFont: 'dm-sans',
  uiScale: 100,
  density: 'comfortable',
  radius: 'atelier',
  reducedMotion: false,
};
