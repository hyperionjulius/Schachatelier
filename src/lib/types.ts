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

// ---------- Darstellung der App-Oberfläche ----------
/** Erscheinungsbild (Achse 1): System folgt dem Gerät, Hell und Dunkel sind fest */
export const COLOR_SCHEMES = ['system', 'light', 'dark'] as const;
export type ColorSchemePref = (typeof COLOR_SCHEMES)[number];

/** Design-Preset (Achse 2): jedes Preset hat eine helle und eine dunkle Saat */
export const UI_THEME_IDS = ['atelier', 'klangraum', 'nacht', 'papier', 'ozean', 'glut'] as const;
export type UiThemeId = (typeof UI_THEME_IDS)[number];

/** Ältere Theme-IDs aus gespeicherten Ständen vor der Zwei-Achsen-Darstellung */
export const LEGACY_UI_THEMES: Record<string, { uiTheme: UiThemeId; colorScheme: ColorSchemePref }> = {
  system: { uiTheme: 'atelier', colorScheme: 'system' },
  paper: { uiTheme: 'papier', colorScheme: 'light' },
  sand: { uiTheme: 'papier', colorScheme: 'light' },
  slate: { uiTheme: 'nacht', colorScheme: 'dark' },
  midnight: { uiTheme: 'nacht', colorScheme: 'dark' },
  forest: { uiTheme: 'atelier', colorScheme: 'dark' },
};

/** „preset“ nutzt die Signaturfarbe des gewählten Presets */
export const ACCENT_IDS = ['preset', 'sage', 'emerald', 'ocean', 'amber', 'violet', 'coral'] as const;
export type AccentId = (typeof ACCENT_IDS)[number];

export const UI_FONT_IDS = ['dm-sans', 'manrope', 'system', 'serif'] as const;
export type UiFontId = (typeof UI_FONT_IDS)[number];

export const UI_SCALES = [92, 100, 108, 115] as const;
export type UiScale = (typeof UI_SCALES)[number];

export const DENSITIES = ['compact', 'comfortable', 'spacious'] as const;
export type Density = (typeof DENSITIES)[number];

export const RADIUS_IDS = ['sharp', 'atelier', 'soft'] as const;
export type RadiusId = (typeof RADIUS_IDS)[number];

/** Alle Einstellungen, die das Erscheinungsbild der App-Oberfläche (nicht des Bretts) bestimmen */
export interface UiAppearance {
  colorScheme: ColorSchemePref;
  uiTheme: UiThemeId;
  accent: AccentId;
  /** Eigene Akzentfarbe als #rrggbb; ersetzt Preset- und Kuratierfarbe */
  customAccent: string | null;
  uiFont: UiFontId;
  uiScale: UiScale;
  density: Density;
  radius: RadiusId;
  reducedMotion: boolean;
}

export const UI_APPEARANCE_DEFAULTS: UiAppearance = {
  colorScheme: 'dark',
  uiTheme: 'atelier',
  accent: 'preset',
  customAccent: null,
  uiFont: 'dm-sans',
  uiScale: 100,
  density: 'comfortable',
  radius: 'atelier',
  reducedMotion: false,
};
