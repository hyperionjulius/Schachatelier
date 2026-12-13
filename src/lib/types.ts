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
