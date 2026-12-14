import { preloadPieces } from './boardCanvas';
import type { AccentId, Density, RadiusId, UiAppearance, UiFontId, UiScale, UiThemeId } from './types';

export interface BoardTheme {
  id: string;
  name: string;
  light: string;
  dark: string;
  last: string;
  selected: string;
}

export const BOARD_THEMES: BoardTheme[] = [
  { id: 'brown', name: 'Lichess Braun', light: '#f0d9b5', dark: '#b58863', last: 'rgba(155,199,0,0.41)', selected: 'rgba(20,85,30,0.5)' },
  { id: 'green', name: 'Turnier Grün', light: '#ebecd0', dark: '#739552', last: 'rgba(255,255,51,0.45)', selected: 'rgba(255,255,51,0.5)' },
  { id: 'blue', name: 'Gletscher', light: '#dee3e6', dark: '#8ca2ad', last: 'rgba(155,199,0,0.41)', selected: 'rgba(20,85,30,0.5)' },
  { id: 'night', name: 'Nachtblau', light: '#c9d2dc', dark: '#4b6584', last: 'rgba(120,200,255,0.42)', selected: 'rgba(80,160,255,0.5)' },
  { id: 'wood', name: 'Walnuss', light: '#e8c99b', dark: '#a0703f', last: 'rgba(205,210,106,0.6)', selected: 'rgba(205,210,106,0.75)' },
  { id: 'purple', name: 'Amethyst', light: '#e6dff2', dark: '#8e76b5', last: 'rgba(250,210,90,0.45)', selected: 'rgba(250,210,90,0.55)' },
  { id: 'coral', name: 'Koralle', light: '#f2e3d3', dark: '#d58b6e', last: 'rgba(120,180,120,0.5)', selected: 'rgba(120,180,120,0.6)' },
  { id: 'slate', name: 'Schiefer', light: '#c7c7c7', dark: '#6e6e6e', last: 'rgba(155,199,0,0.41)', selected: 'rgba(20,85,30,0.5)' },
];

export const PIECE_SETS: { id: string; name: string }[] = [
  { id: 'cburnett', name: 'Klassisch' },
  { id: 'merida', name: 'Merida' },
  { id: 'maestro', name: 'Maestro' },
  { id: 'california', name: 'California' },
  { id: 'staunty', name: 'Staunty' },
  { id: 'alpha', name: 'Alpha' },
  { id: 'horsey', name: 'Horsey' },
  { id: 'pixel', name: 'Pixel' },
];

function boardSvg(light: string, dark: string): string {
  let rects = '';
  for (let r = 0; r < 8; r++) for (let f = 0; f < 8; f++) if ((r + f) % 2 === 1) rects += `<rect x="${f}" y="${r}" width="1" height="1"/>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8" shape-rendering="crispEdges"><rect width="8" height="8" fill="${light}"/><g fill="${dark}">${rects}</g></svg>`;
  return `url("data:image/svg+xml;utf8,${encodeURIComponent(svg)}")`;
}

const ROLES: [string, string][] = [
  ['pawn', 'P'],
  ['knight', 'N'],
  ['bishop', 'B'],
  ['rook', 'R'],
  ['queen', 'Q'],
  ['king', 'K'],
];

export function pieceUrl(set: string, color: 'w' | 'b', role: string): string {
  return `${import.meta.env.BASE_URL}pieces/${set}/${color}${role.toUpperCase()}.svg`;
}

export function applyAppearance(themeId: string, pieceSet: string) {
  void preloadPieces(pieceSet);
  const t = BOARD_THEMES.find((b) => b.id === themeId) ?? BOARD_THEMES[0];
  const root = document.documentElement.style;
  root.setProperty('--board-bg', boardSvg(t.light, t.dark));
  root.setProperty('--board-light', t.light);
  root.setProperty('--board-dark', t.dark);
  root.setProperty('--board-last', t.last);
  root.setProperty('--board-selected', t.selected);

  let style = document.getElementById('piece-style') as HTMLStyleElement | null;
  if (!style) {
    style = document.createElement('style');
    style.id = 'piece-style';
    document.head.appendChild(style);
  }
  let css = '';
  for (const [role, letter] of ROLES) {
    for (const [color, c] of [['white', 'w'], ['black', 'b']] as const) {
      css += `.cg-wrap piece.${role}.${color}{background-image:url('${pieceUrl(pieceSet, c, letter)}')}\n`;
    }
  }
  style.textContent = css;
}

export function boardPreviewBg(themeId: string): string {
  const t = BOARD_THEMES.find((b) => b.id === themeId) ?? BOARD_THEMES[0];
  return boardSvg(t.light, t.dark);
}

// ---------- Oberflächen-Themes, Akzente und Typografie ----------

export type UiMode = 'dark' | 'light';

/** Vollständige Flächen-/Textpalette eines Themes */
export interface UiPalette {
  bg: string;
  bg2: string;
  panel: string;
  panel2: string;
  panel3: string;
  line: string;
  line2: string;
  text: string;
  text2: string;
  text3: string;
  /** Eingabefeld des Tutor-Chats */
  composer: string;
  gold: string;
  goldSoft: string;
  blue: string;
  red: string;
  orange: string;
  purple: string;
  teal: string;
  signal: string;
  shadow: string;
  scrim: string;
}

export interface UiTheme {
  id: UiThemeId;
  name: string;
  description: string;
  mode: UiMode | 'system';
  /** Farben für die Mini-Vorschau in den Einstellungen */
  swatch: { bg: string; panel: string; text: string; line: string };
  palette: UiPalette;
}

const DARK_SEMANTIC = {
  gold: '#efb981',
  goldSoft: 'rgba(239, 185, 129, 0.13)',
  blue: '#7ab8e8',
  red: '#e57373',
  orange: '#e89e68',
  purple: '#b79ced',
  teal: '#5fd1b8',
  signal: '#74d9b7',
  shadow: '0 10px 30px rgba(0, 0, 0, 0.35)',
  scrim: 'rgba(5, 6, 9, 0.6)',
};

const LIGHT_SEMANTIC = {
  gold: '#8f5410',
  goldSoft: 'rgba(143, 84, 16, 0.11)',
  blue: '#1c5f9e',
  red: '#b3261e',
  orange: '#a84f17',
  purple: '#6a46b5',
  teal: '#0c6f5d',
  signal: '#1c8a62',
  shadow: '0 10px 30px rgba(33, 38, 36, 0.12)',
  scrim: 'rgba(30, 34, 32, 0.38)',
};

const ATELIER: UiPalette = {
  bg: '#101416',
  bg2: '#13181a',
  panel: '#161b1d',
  panel2: '#1d2427',
  panel3: '#252e32',
  line: '#232c30',
  line2: '#313d42',
  text: '#f1f2ef',
  text2: '#a6b0b2',
  text3: '#848f92',
  composer: '#101618',
  ...DARK_SEMANTIC,
};

const PAPER: UiPalette = {
  bg: '#f4f5f2',
  bg2: '#ebede9',
  panel: '#ffffff',
  panel2: '#f3f4f1',
  panel3: '#e6e9e4',
  line: '#e0e3de',
  line2: '#cdd3cc',
  text: '#161b1d',
  text2: '#4a5457',
  text3: '#636d70',
  composer: '#fbfbfa',
  ...LIGHT_SEMANTIC,
};

const sw = (p: UiPalette) => ({ bg: p.bg, panel: p.panel, text: p.text, line: p.line2 });

const SLATE: UiPalette = {
  bg: '#0f1217',
  bg2: '#13171d',
  panel: '#181d24',
  panel2: '#1f252e',
  panel3: '#28303a',
  line: '#262d37',
  line2: '#343d49',
  text: '#eef1f5',
  text2: '#a8b1bd',
  text3: '#858f9c',
  composer: '#12161c',
  ...DARK_SEMANTIC,
};

const MIDNIGHT: UiPalette = {
  bg: '#0a0c12',
  bg2: '#0d1018',
  panel: '#11151f',
  panel2: '#171c29',
  panel3: '#1f2535',
  line: '#1c2231',
  line2: '#2a3246',
  text: '#eceef6',
  text2: '#a3aac0',
  text3: '#7c849c',
  composer: '#0c0f17',
  ...DARK_SEMANTIC,
};

const FOREST: UiPalette = {
  bg: '#0d1310',
  bg2: '#101813',
  panel: '#141d18',
  panel2: '#1a261f',
  panel3: '#223128',
  line: '#1f2b24',
  line2: '#2d3d33',
  text: '#eef2ec',
  text2: '#a6b3a8',
  text3: '#829186',
  composer: '#0f1612',
  ...DARK_SEMANTIC,
};

const SAND: UiPalette = {
  bg: '#f5efe3',
  bg2: '#ede5d6',
  panel: '#fffcf5',
  panel2: '#f6efe2',
  panel3: '#ebe1cf',
  line: '#e5dbc9',
  line2: '#d3c6ae',
  text: '#231d14',
  text2: '#584d3d',
  text3: '#6c604d',
  composer: '#fffdf8',
  ...LIGHT_SEMANTIC,
};

export const UI_THEMES: UiTheme[] = [
  { id: 'atelier', name: 'Schachatelier', description: 'Ruhiges Salbei-Schiefer', mode: 'dark', swatch: sw(ATELIER), palette: ATELIER },
  { id: 'system', name: 'System', description: 'Folgt Hell/Dunkel des Geräts', mode: 'system', swatch: sw(ATELIER), palette: ATELIER },
  { id: 'slate', name: 'Schiefer', description: 'Kühles Blaugrau', mode: 'dark', swatch: sw(SLATE), palette: SLATE },
  { id: 'midnight', name: 'Mitternacht', description: 'Tiefes Nachtblau', mode: 'dark', swatch: sw(MIDNIGHT), palette: MIDNIGHT },
  { id: 'forest', name: 'Tiefwald', description: 'Dunkles Moosgrün', mode: 'dark', swatch: sw(FOREST), palette: FOREST },
  { id: 'paper', name: 'Papier Hell', description: 'Klares, kühles Weiß', mode: 'light', swatch: sw(PAPER), palette: PAPER },
  { id: 'sand', name: 'Sand Hell', description: 'Warmes Pergament', mode: 'light', swatch: sw(SAND), palette: SAND },
];

/** Akzentwerte für eine Helligkeit – Kontrast von Akzent auf Flächen und Ink auf Akzent jeweils ≥ 4,5:1 */
export interface AccentTone {
  accent: string;
  accent2: string;
  ink: string;
  soft: string;
  border: string;
}

export interface AccentTheme extends AccentTone {
  id: AccentId;
  name: string;
  /** Variante für helle Themes (die Grundwerte gelten für dunkle Themes) */
  light: AccentTone;
}

function rgba(hex: string, a: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}

function tone(accent: string, accent2: string, ink: string, mode: UiMode): AccentTone {
  return mode === 'dark'
    ? { accent, accent2, ink, soft: rgba(accent, 0.12), border: rgba(accent, 0.34) }
    : { accent, accent2, ink, soft: rgba(accent, 0.1), border: rgba(accent, 0.3) };
}

function accentTheme(id: AccentId, name: string, dark: [string, string, string], light: [string, string, string]): AccentTheme {
  return { id, name, ...tone(...dark, 'dark'), light: tone(...light, 'light') };
}

export const ACCENT_THEMES: AccentTheme[] = [
  accentTheme('sage', 'Salbei', ['#a3e6c1', '#82d4a8', '#0d2017'], ['#2c6b4f', '#235a41', '#ffffff']),
  accentTheme('emerald', 'Smaragd', ['#5ee0a0', '#3fcb88', '#042414'], ['#0a7148', '#085e3b', '#ffffff']),
  accentTheme('ocean', 'Ozean', ['#7cc4f2', '#5aaee6', '#06223a'], ['#1d62a3', '#17538b', '#ffffff']),
  accentTheme('amber', 'Bernstein', ['#f2c46d', '#e6ad45', '#2b1c02'], ['#835500', '#6e4700', '#ffffff']),
  accentTheme('violet', 'Violett', ['#c3a8f5', '#a98ae8', '#1d0f3a'], ['#6842c0', '#5934a8', '#ffffff']),
  accentTheme('coral', 'Koralle', ['#f5a08a', '#ec8268', '#3a1006'], ['#ad4028', '#933521', '#ffffff']),
];

export interface UiFont {
  id: UiFontId;
  name: string;
  sample: string;
  font: string;
  display: string;
}

const SYSTEM_STACK = "system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif";
const SERIF_STACK = "'Iowan Old Style', 'Palatino Linotype', Palatino, 'Book Antiqua', Georgia, 'Times New Roman', serif";

export const UI_FONTS: UiFont[] = [
  {
    id: 'dm-sans',
    name: 'DM Sans',
    sample: 'Klar & freundlich',
    font: "'DM Sans Variable', 'DM Sans', 'Segoe UI', system-ui, -apple-system, sans-serif",
    display: "'Manrope Variable', 'Manrope', 'DM Sans Variable', system-ui, sans-serif",
  },
  {
    id: 'manrope',
    name: 'Manrope',
    sample: 'Geometrisch & modern',
    font: "'Manrope Variable', 'Manrope', 'Segoe UI', system-ui, sans-serif",
    display: "'Manrope Variable', 'Manrope', system-ui, sans-serif",
  },
  { id: 'system', name: 'System', sample: 'Schrift des Geräts', font: SYSTEM_STACK, display: SYSTEM_STACK },
  { id: 'serif', name: 'Editorial Serif', sample: 'Wie ein Schachbuch', font: SERIF_STACK, display: SERIF_STACK },
];

const RADII: Record<RadiusId, [string, string]> = {
  sharp: ['4px', '6px'],
  atelier: ['10px', '8px'],
  soft: ['16px', '12px'],
};

export const DENSITY_LABELS: Record<Density, string> = { compact: 'Kompakt', comfortable: 'Standard', spacious: 'Luftig' };
export const SCALE_LABELS: Record<UiScale, string> = { 92: 'Kompakt', 100: 'Standard', 108: 'Groß', 115: 'Extra' };

const LIGHT_QUERY = '(prefers-color-scheme: light)';

export function prefersLight(): boolean {
  return typeof window !== 'undefined' && !!window.matchMedia?.(LIGHT_QUERY).matches;
}

/** Konkretes Theme (System wird zu Schachatelier oder Papier Hell aufgelöst) */
export function resolveUiTheme(id: UiThemeId, light = prefersLight()): UiTheme {
  const want = id === 'system' ? (light ? 'paper' : 'atelier') : id;
  return UI_THEMES.find((t) => t.id === want) ?? UI_THEMES[0];
}

/** Akzentwerte passend zur Helligkeit des Themes */
export function accentTone(id: AccentId, mode: UiMode): AccentTone {
  const a = ACCENT_THEMES.find((x) => x.id === id) ?? ACCENT_THEMES[0];
  return mode === 'light' ? a.light : a;
}

export function uiFont(id: UiFontId): UiFont {
  return UI_FONTS.find((f) => f.id === id) ?? UI_FONTS[0];
}

/** Überträgt die Oberflächen-Einstellungen auf CSS-Variablen und Attribute am <html>-Element */
export function applyUiAppearance(settings: UiAppearance) {
  if (typeof document === 'undefined') return;
  const html = document.documentElement;
  const root = html.style;
  const theme = resolveUiTheme(settings.uiTheme);
  const mode: UiMode = theme.mode === 'light' ? 'light' : 'dark';
  const p = theme.palette;
  const a = accentTone(settings.accent, mode);
  const f = uiFont(settings.uiFont);
  const [radius, radiusSm] = RADII[settings.radius] ?? RADII.atelier;
  const scale = settings.uiScale || 100;

  const vars: Record<string, string> = {
    '--bg': p.bg,
    '--bg-2': p.bg2,
    '--panel': p.panel,
    '--panel-2': p.panel2,
    '--panel-3': p.panel3,
    '--line': p.line,
    '--line-2': p.line2,
    '--text': p.text,
    '--text-2': p.text2,
    '--text-3': p.text3,
    '--surface-composer': p.composer,
    '--surface-user-bubble': `color-mix(in srgb, var(--accent) ${mode === 'dark' ? 16 : 11}%, var(--panel))`,
    '--surface-voice': `color-mix(in srgb, var(--accent) ${mode === 'dark' ? 10 : 7}%, var(--panel))`,
    '--gold': p.gold,
    '--gold-soft': p.goldSoft,
    '--blue': p.blue,
    '--red': p.red,
    '--orange': p.orange,
    '--purple': p.purple,
    '--teal': p.teal,
    '--signal': p.signal,
    '--shadow': p.shadow,
    '--scrim': p.scrim,
    '--accent': a.accent,
    '--accent-2': a.accent2,
    '--accent-ink': a.ink,
    '--accent-soft': a.soft,
    '--accent-border': a.border,
    '--font': f.font,
    '--font-display': f.display,
    '--radius': radius,
    '--radius-sm': radiusSm,
    '--ui-scale': String(scale / 100),
    'color-scheme': mode,
  };
  for (const [k, v] of Object.entries(vars)) root.setProperty(k, v);
  root.fontSize = `${scale}%`;

  html.dataset.theme = theme.id;
  html.dataset.mode = mode;
  html.dataset.scale = String(scale);
  html.dataset.density = settings.density;
  if (settings.reducedMotion) html.dataset.reducedMotion = 'true';
  else delete html.dataset.reducedMotion;

  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', p.panel);
}
