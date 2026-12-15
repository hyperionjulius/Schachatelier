import { preloadPieces } from './boardCanvas';
import type { AccentId, ColorSchemePref, Density, RadiusId, UiAppearance, UiFontId, UiScale, UiThemeId } from './types';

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

// ---------- Oberfläche: Erscheinungsbild × Design-Preset (Palette wie in Klangraum) ----------

export type UiMode = 'dark' | 'light';
export type Hex = `#${string}`;

interface ThemeSeed {
  canvas: Hex;
  accent: Hex;
}

export interface UiPreset {
  id: UiThemeId;
  name: string;
  description: string;
  light: ThemeSeed;
  dark: ThemeSeed;
}

/** Jedes Preset definiert Leinwand und Akzent je für Hell und Dunkel; alle übrigen Farben werden abgeleitet. */
export const UI_PRESETS: UiPreset[] = [
  { id: 'atelier', name: 'Schachatelier', description: 'Salbei auf Schiefer', light: { canvas: '#f4f5f2', accent: '#2c6b4f' }, dark: { canvas: '#101416', accent: '#a3e6c1' } },
  { id: 'klangraum', name: 'Klangraum', description: 'Koralle auf Graphit', light: { canvas: '#fbf3ef', accent: '#b44129' }, dark: { canvas: '#0f0f13', accent: '#ff7a59' } },
  { id: 'nacht', name: 'Nacht', description: 'Kühles Blau, OLED-Schwarz', light: { canvas: '#edf0f7', accent: '#4256a6' }, dark: { canvas: '#000000', accent: '#aebcff' } },
  { id: 'papier', name: 'Papier', description: 'Creme und Ocker', light: { canvas: '#f8f2de', accent: '#835715' }, dark: { canvas: '#1e1910', accent: '#e8b65b' } },
  { id: 'ozean', name: 'Ozean', description: 'Eisblau und Petrol', light: { canvas: '#e8f4f7', accent: '#166780' }, dark: { canvas: '#081a25', accent: '#75d1e5' } },
  { id: 'glut', name: 'Glut', description: 'Rosé und Pflaumenrot', light: { canvas: '#fff0ed', accent: '#9e3854' }, dark: { canvas: '#241019', accent: '#f48caa' } },
];

export interface AccentSwatch {
  id: Exclude<AccentId, 'preset'>;
  name: string;
  light: Hex;
  dark: Hex;
}

/** Kuratierte Akzentfarben; „preset“ (Standard) nutzt die Signaturfarbe des Presets */
export const ACCENT_SWATCHES: AccentSwatch[] = [
  { id: 'sage', name: 'Salbei', light: '#2c6b4f', dark: '#a3e6c1' },
  { id: 'emerald', name: 'Smaragd', light: '#0a7148', dark: '#5ee0a0' },
  { id: 'ocean', name: 'Ozean', light: '#1d62a3', dark: '#7cc4f2' },
  { id: 'amber', name: 'Bernstein', light: '#835500', dark: '#f2c46d' },
  { id: 'violet', name: 'Violett', light: '#6842c0', dark: '#c3a8f5' },
  { id: 'coral', name: 'Koralle', light: '#ad4028', dark: '#f5a08a' },
];

export function uiPreset(id: UiThemeId): UiPreset {
  return UI_PRESETS.find((p) => p.id === id) ?? UI_PRESETS[0];
}

export function isHexColor(value: unknown): value is Hex {
  return typeof value === 'string' && /^#[\da-f]{6}$/i.test(value);
}

function channels(color: Hex): number[] {
  return [1, 3, 5].map((start) => Number.parseInt(color.slice(start, start + 2), 16));
}

export function mix(from: Hex, to: Hex, amount: number): Hex {
  const end = channels(to);
  const blended = channels(from).map((part, i) => Math.round(part + (end[i] - part) * amount));
  return `#${blended.map((part) => part.toString(16).padStart(2, '0')).join('')}`;
}

function luminance(color: Hex): number {
  const [r, g, b] = channels(color).map((value) => {
    const channel = value / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(a: Hex, b: Hex): number {
  const first = luminance(a);
  const second = luminance(b);
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
}

/** Verschiebt eine Farbe so wenig wie nötig in Richtung `toward`, bis sie auf allen Hintergründen den Mindestkontrast erreicht. */
export function fitContrast(color: Hex, toward: Hex, backgrounds: readonly Hex[], minimum: number): Hex {
  const passes = (sample: Hex) => backgrounds.every((background) => contrastRatio(sample, background) >= minimum);
  if (passes(color)) return color;
  let low = 0;
  let high = 1;
  for (let step = 0; step < 12; step++) {
    const mid = (low + high) / 2;
    if (passes(mix(color, toward, mid))) high = mid;
    else low = mid;
  }
  return mix(color, toward, high);
}

const DARK_QUERY = '(prefers-color-scheme: dark)';

/** Dunkelmodus des Geräts; ohne matchMedia gilt Dunkel wie der App-Standard */
export function systemPrefersDark(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return true;
  return window.matchMedia(DARK_QUERY).matches;
}

export function subscribeSystemScheme(listener: () => void): () => void {
  const mq = typeof window !== 'undefined' ? window.matchMedia?.(DARK_QUERY) : undefined;
  mq?.addEventListener?.('change', listener);
  return () => mq?.removeEventListener?.('change', listener);
}

export function resolveScheme(pref: ColorSchemePref, prefersDark = systemPrefersDark()): UiMode {
  return pref === 'system' ? (prefersDark ? 'dark' : 'light') : pref;
}

/** Akzent-Saat: eigene Farbe > kuratierte Farbe > Signaturfarbe des Presets */
export function accentSeed(preset: UiThemeId, scheme: UiMode, accent: AccentId, customAccent: string | null): Hex {
  if (isHexColor(customAccent)) return customAccent.toLowerCase() as Hex;
  const swatch = accent === 'preset' ? null : ACCENT_SWATCHES.find((a) => a.id === accent);
  return swatch ? swatch[scheme] : uiPreset(preset)[scheme].accent;
}

const SEMANTIC: Record<UiMode, Record<'gold' | 'blue' | 'red' | 'orange' | 'purple' | 'teal' | 'signal', Hex>> = {
  dark: { gold: '#efb981', blue: '#7ab8e8', red: '#e57373', orange: '#e89e68', purple: '#b79ced', teal: '#5fd1b8', signal: '#74d9b7' },
  light: { gold: '#8f5410', blue: '#1c5f9e', red: '#b3261e', orange: '#a84f17', purple: '#6a46b5', teal: '#0c6f5d', signal: '#1c8a62' },
};

/** Zugbewertungen: Grundfarben aus dem Dunkelmodus, im Hellmodus automatisch auf Kontrast nachgedunkelt */
const MOVE_CLASSES: Record<string, Hex> = {
  brilliant: '#4fd1c5',
  great: '#7ab8e8',
  best: '#a3e6c1',
  excellent: '#8fd6a8',
  good: '#93afa0',
  book: '#c5a880',
  inaccuracy: '#efb981',
  mistake: '#e89b63',
  blunder: '#e56b63',
  miss: '#e88479',
};

/**
 * Vollständige Palette aus Preset, Modus und Akzent-Saat.
 * Flächen werden aus Leinwand, Textpol und Akzent gemischt; jede Text- und Akzentrolle wird gegen alle Flächen,
 * auf denen sie erscheinen kann, auf ≥ 4,5:1 gebracht, Bediengrenzen auf ≥ 3:1.
 */
export function derivePalette(preset: UiThemeId, scheme: UiMode, seed: Hex | null = null): Record<string, string> {
  const { canvas, accent: presetAccent } = uiPreset(preset)[scheme];
  const accentSeedHex = seed ?? presetAccent;
  const dark = scheme === 'dark';
  const ink: Hex = dark ? '#ffffff' : '#000000';
  const tint = mix(ink, accentSeedHex, 0.24);
  // Dunkel: Flächen heben sich zur Tönung an. Hell: Karten werden papierhell, Unterlagen leicht getönt.
  const bg2 = mix(canvas, tint, dark ? 0.035 : 0.04);
  const panel = dark ? mix(canvas, tint, 0.055) : mix(canvas, '#ffffff', 0.72);
  const panel2 = mix(canvas, tint, dark ? 0.095 : 0.03);
  const panel3 = mix(canvas, tint, dark ? 0.135 : 0.075);
  const composer = dark ? mix(canvas, tint, 0.03) : mix(panel, '#ffffff', 0.5);
  const backgrounds = [canvas, bg2, panel, panel2, panel3, composer];
  const readable = (color: Hex, extra: readonly Hex[] = []) => fitContrast(color, ink, [...backgrounds, ...extra], 4.5);

  const text = readable(mix(ink, canvas, dark ? 0.055 : 0.1));
  const text2 = readable(mix(text, canvas, dark ? 0.35 : 0.36));
  const text3 = readable(mix(text, canvas, dark ? 0.47 : 0.5));
  const firstAccent = readable(accentSeedHex);
  const accentSoft = mix(panel, firstAccent, dark ? 0.13 : 0.1);
  const accent = readable(firstAccent, [accentSoft]);
  const accentInk: Hex = contrastRatio(accent, '#ffffff') >= contrastRatio(accent, '#000000') ? '#ffffff' : '#000000';
  const awayFromInk: Hex = accentInk === '#ffffff' ? '#000000' : '#ffffff';
  // Hover-Ton des Hauptknopfs: leicht zur Leinwand verschoben, Text darauf bleibt ≥ 4,5:1
  const accent2 = fitContrast(mix(accent, canvas, 0.14), awayFromInk, [accentInk], 4.5);
  const line = mix(panel, text, dark ? 0.09 : 0.1);
  const line2 = mix(panel, text, dark ? 0.16 : 0.18);
  const controlBorder = fitContrast(mix(panel3, text, 0.3), ink, backgrounds, 3);

  // Statusfarben stehen auch auf ihrer eigenen getönten Fläche (Badges, Hinweise) – beides wird mitgeprüft
  const semantic = Object.fromEntries(
    Object.entries(SEMANTIC[scheme]).map(([k, v]) => {
      const first = readable(v);
      return [k, readable(first, [mix(panel, first, 0.15)])];
    }),
  ) as Record<keyof (typeof SEMANTIC)['dark'], Hex>;
  const moveClasses = Object.fromEntries(Object.entries(MOVE_CLASSES).map(([k, v]) => [`--${k}`, readable(v)]));
  const danger = semantic.red;
  const dangerSurface = mix(panel, danger, 0.12);
  const warning = semantic.gold;
  const warningSurface = mix(panel, warning, 0.12);

  return {
    // Ebenen
    '--bg': canvas,
    '--bg-2': bg2,
    '--panel': panel,
    '--panel-2': panel2,
    '--panel-3': panel3,
    '--surface': panel,
    '--surface-2': panel2,
    '--surface-3': panel3,
    '--surface-composer': composer,
    '--surface-user-bubble': mix(panel, accent, dark ? 0.16 : 0.11),
    '--surface-voice': mix(panel, accent, dark ? 0.1 : 0.07),
    // Text
    '--text': text,
    '--text-2': text2,
    '--text-3': text3,
    '--muted': text2,
    // Form und Trennung
    '--line': line,
    '--line-2': line2,
    '--border': line,
    '--control-border': controlBorder,
    '--focus': accent,
    // Akzent
    '--accent': accent,
    '--accent-2': accent2,
    '--accent-ink': accentInk,
    '--accent-soft': accentSoft,
    '--accent-wash': accentSoft,
    '--accent-border': mix(panel, accent, 0.42),
    // Status und Schachfarben
    '--gold': semantic.gold,
    '--gold-soft': mix(panel, semantic.gold, 0.13),
    '--blue': semantic.blue,
    '--red': semantic.red,
    '--orange': semantic.orange,
    '--purple': semantic.purple,
    '--teal': semantic.teal,
    '--signal': semantic.signal,
    '--danger': danger,
    '--danger-surface': dangerSurface,
    '--danger-ink': fitContrast(danger, ink, [dangerSurface], 4.5),
    '--warning': warning,
    '--warning-surface': warningSurface,
    '--warning-ink': fitContrast(warning, ink, [warningSurface], 4.5),
    '--success': semantic.signal,
    ...moveClasses,
    // Tiefe und Overlay
    '--shadow': dark ? '0 10px 30px rgb(0 0 0 / 0.4)' : '0 10px 30px rgb(0 0 0 / 0.12)',
    '--shadow-color': dark ? 'rgb(0 0 0 / 0.48)' : 'rgb(0 0 0 / 0.16)',
    '--scrim': dark ? 'rgb(0 0 0 / 0.6)' : 'rgb(0 0 0 / 0.38)',
  };
}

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
  { id: 'serif', name: 'Serif', sample: 'Wie ein Schachbuch', font: SERIF_STACK, display: SERIF_STACK },
];

const RADII: Record<RadiusId, [string, string]> = {
  sharp: ['4px', '4px'],
  atelier: ['10px', '8px'],
  soft: ['16px', '12px'],
};

export const DENSITY_LABELS: Record<Density, string> = { compact: 'Kompakt', comfortable: 'Standard', spacious: 'Luftig' };
export const SCALE_LABELS: Record<UiScale, string> = { 92: 'Klein', 100: 'Standard', 108: 'Groß', 115: 'Extra' };

export function uiFont(id: UiFontId): UiFont {
  return UI_FONTS.find((f) => f.id === id) ?? UI_FONTS[0];
}

/** Überträgt die Oberflächen-Einstellungen auf CSS-Variablen und Attribute am <html>-Element */
export function applyUiAppearance(settings: UiAppearance, prefersDark = systemPrefersDark()) {
  if (typeof document === 'undefined') return;
  const html = document.documentElement;
  const root = html.style;
  const mode = resolveScheme(settings.colorScheme, prefersDark);
  const palette = derivePalette(settings.uiTheme, mode, accentSeed(settings.uiTheme, mode, settings.accent, settings.customAccent));
  const f = uiFont(settings.uiFont);
  const [radius, radiusSm] = RADII[settings.radius] ?? RADII.atelier;
  const scale = settings.uiScale || 100;

  const vars: Record<string, string> = {
    ...palette,
    '--font': f.font,
    '--font-display': f.display,
    '--radius': radius,
    '--radius-sm': radiusSm,
    '--ui-scale': String(scale / 100),
    'color-scheme': mode,
  };
  for (const [k, v] of Object.entries(vars)) root.setProperty(k, v);
  root.fontSize = `${scale}%`;

  html.dataset.theme = settings.uiTheme;
  html.dataset.mode = mode;
  html.dataset.scale = String(scale);
  html.dataset.density = settings.density;
  if (settings.reducedMotion) html.dataset.reducedMotion = 'true';
  else delete html.dataset.reducedMotion;

  // Browser- und Statusleiste folgen der AppBar-Fläche
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', palette['--panel']);
}

/** Kurzform für Vorschaukarten in den Einstellungen */
export function previewPalette(preset: UiThemeId, scheme: UiMode, seed: Hex | null) {
  const p = derivePalette(preset, scheme, seed);
  return { bg: p['--bg'], panel: p['--panel'], line: p['--line-2'], text: p['--text'], muted: p['--text-2'], accent: p['--accent'] };
}

