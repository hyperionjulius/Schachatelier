// Automatisch kopiert aus Designregeln/kit (Version 1.3.1) – nicht hier bearbeiten
/*
 * Museion – Farb-Engine (Quelle: Designregeln/kit/theme/palette.ts)
 *
 * Jedes Farbschema besteht nur aus zwei Saatfarben je Modus: Leinwand (canvas) und Akzent.
 * Alle Flächen, Linien und Textrollen werden daraus gemischt und auf Kontrast geprüft
 * (Text ≥ 4,5:1, Bedienränder ≥ 3:1 nach WCAG 2.2). Dadurch sehen alle Apps gleich aufgebaut aus,
 * egal welches Schema oder welche Akzentfarbe gewählt ist.
 *
 * Diese Datei wird unverändert in jede App kopiert (siehe kit/sync.mjs). Nicht in der App bearbeiten.
 */

export type ColorScheme = 'light' | 'dark';
export type Hex = `#${string}`;

export interface ThemeSeed {
  canvas: Hex;
  accent: Hex;
}

export interface ThemePreset {
  label: string;
  description: string;
  light: ThemeSeed;
  dark: ThemeSeed;
}

/**
 * Gemeinsame Farbschemata aller Apps. Jede App wählt eines davon als Marken-Standard
 * (Kalliope → „kalliope“, Schachatelier → „atelier“), alle anderen stehen trotzdem zur Wahl.
 */
export const THEME_PRESETS = {
  kalliope: {
    label: 'Kalliope',
    description: 'Koralle auf warmem Hell oder Graphit',
    light: { canvas: '#fbf3ef', accent: '#b44129' },
    dark: { canvas: '#0f0f13', accent: '#ff7a59' },
  },
  atelier: {
    label: 'Atelier',
    description: 'Salbei auf kühlem Schiefer',
    light: { canvas: '#f4f5f2', accent: '#2c6b4f' },
    dark: { canvas: '#101416', accent: '#a3e6c1' },
  },
  nacht: {
    label: 'Nacht',
    description: 'Kühles Blau, im Dunkeln OLED-Schwarz',
    light: { canvas: '#edf0f7', accent: '#4256a6' },
    dark: { canvas: '#000000', accent: '#aebcff' },
  },
  papier: {
    label: 'Papier',
    description: 'Creme und Ocker, dunkel warmes Braun',
    light: { canvas: '#f8f2de', accent: '#835715' },
    dark: { canvas: '#1e1910', accent: '#e8b65b' },
  },
  wald: {
    label: 'Wald',
    description: 'Salbei und Tannengrün',
    light: { canvas: '#ebf2e7', accent: '#2c6949' },
    dark: { canvas: '#0d1b14', accent: '#89cca2' },
  },
  ozean: {
    label: 'Ozean',
    description: 'Eisblau und Petrol',
    light: { canvas: '#e8f4f7', accent: '#166780' },
    dark: { canvas: '#081a25', accent: '#75d1e5' },
  },
  glut: {
    label: 'Glut',
    description: 'Rosé und dunkles Pflaumenrot',
    light: { canvas: '#fff0ed', accent: '#9e3854' },
    dark: { canvas: '#241019', accent: '#f48caa' },
  },
  reinweiss: {
    label: 'Reinweiß',
    description: 'Reines Weiß ohne Farbstich, dunkel neutrales Graphit',
    light: { canvas: '#ffffff', accent: '#1b78d0' },
    dark: { canvas: '#121212', accent: '#6cb4ff' },
  },
} as const satisfies Record<string, ThemePreset>;

export type ThemeId = keyof typeof THEME_PRESETS;
export const THEME_IDS = Object.keys(THEME_PRESETS) as ThemeId[];

/** Schnellwahl-Akzente (je Modus eigener Ton, damit beide Modi gut aussehen). */
export const ACCENT_SWATCHES = {
  koralle: { label: 'Koralle', light: '#ad4028', dark: '#f5a08a' },
  bernstein: { label: 'Bernstein', light: '#835500', dark: '#f2c46d' },
  salbei: { label: 'Salbei', light: '#2c6b4f', dark: '#a3e6c1' },
  smaragd: { label: 'Smaragd', light: '#0a7148', dark: '#5ee0a0' },
  ozean: { label: 'Ozean', light: '#1d62a3', dark: '#7cc4f2' },
  indigo: { label: 'Indigo', light: '#4256a6', dark: '#aebcff' },
  violett: { label: 'Violett', light: '#6842c0', dark: '#c3a8f5' },
  rose: { label: 'Rosé', light: '#9e3854', dark: '#f48caa' },
} as const satisfies Record<string, { label: string; light: Hex; dark: Hex }>;

export type AccentSwatchId = keyof typeof ACCENT_SWATCHES;
export const ACCENT_SWATCH_IDS = Object.keys(ACCENT_SWATCHES) as AccentSwatchId[];

/** 'theme' = Akzent des Farbschemas, sonst Schnellwahl-ID oder eigene Hex-Farbe. */
export type AccentChoice = 'theme' | AccentSwatchId | Hex;

export function isThemeId(value: unknown): value is ThemeId {
  return typeof value === 'string' && Object.hasOwn(THEME_PRESETS, value);
}

export function isHexColor(value: unknown): value is Hex {
  return typeof value === 'string' && /^#[\da-f]{6}$/i.test(value);
}

export function isAccentChoice(value: unknown): value is AccentChoice {
  return value === 'theme' || isHexColor(value) || (typeof value === 'string' && Object.hasOwn(ACCENT_SWATCHES, value));
}

export function resolveScheme(appearance: ColorScheme | 'system', prefersDark: boolean): ColorScheme {
  return appearance === 'system' ? (prefersDark ? 'dark' : 'light') : appearance;
}

/** Saatfarbe des Akzents für Schema + Modus. */
export function accentSeed(theme: ThemeId, scheme: ColorScheme, choice: AccentChoice = 'theme'): Hex {
  if (choice === 'theme') return THEME_PRESETS[theme][scheme].accent;
  if (isHexColor(choice)) return choice;
  return ACCENT_SWATCHES[choice][scheme];
}

// ---------- Farbrechnung ----------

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

/** Verschiebt eine Farbe so wenig wie möglich Richtung `toward`, bis sie auf allen Hintergründen den Mindestkontrast hat. */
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

/** Schwarz oder Weiß – was auf `background` besser lesbar ist. */
export function inkOn(background: Hex): Hex {
  return contrastRatio(background, '#ffffff') >= contrastRatio(background, '#000000') ? '#ffffff' : '#000000';
}

/**
 * Alle semantischen Farb-Tokens eines Schemas. Die Namen sind verbindlich (siehe regeln/03-farben-und-themes.md).
 * Leinwände der Presets bleiben, wie sie sind; jede Textrolle wird gegen alle Flächen geprüft, auf denen sie vorkommen kann.
 */
export function derivePalette(theme: ThemeId, scheme: ColorScheme, accentChoice: AccentChoice = 'theme') {
  const { canvas } = THEME_PRESETS[theme][scheme];
  const seed = accentSeed(theme, scheme, accentChoice);
  const dark = scheme === 'dark';
  const ink: Hex = dark ? '#ffffff' : '#000000';
  const tint = mix(ink, seed, 0.24);

  // Ebenen: Leinwand → Fläche → erhöhte Fläche → Überlagerung
  const surface = mix(canvas, tint, dark ? 0.055 : 0.035);
  const surface2 = mix(canvas, tint, dark ? 0.095 : 0.07);
  const surface3 = mix(canvas, tint, dark ? 0.135 : 0.105);
  const input = mix(canvas, tint, dark ? 0.11 : 0.06);
  const sidebar = mix(canvas, tint, dark ? 0.035 : 0.025);
  const coverStart = mix(surface2, seed, 0.13);
  const coverEnd = mix(surface2, seed, 0.045);
  const backgrounds = [canvas, surface, surface2, surface3, input, sidebar, coverStart, coverEnd];
  const readable = (color: Hex) => fitContrast(color, ink, backgrounds, 4.5);

  const text = readable(mix(ink, canvas, dark ? 0.045 : 0.12));
  const muted = readable(mix(text, canvas, dark ? 0.35 : 0.38));
  const accent = readable(seed);
  const accentInk = inkOn(accent);
  const accentHover = mix(accent, accentInk === '#ffffff' ? '#000000' : '#ffffff', 0.12);
  const accent2 = readable(mix(seed, dark ? '#c2a6ff' : '#58429a', 0.62));
  const danger = readable(dark ? '#ff8b89' : '#a51f35');
  const warning = readable(dark ? '#f5cb79' : '#81520f');
  const success = readable(dark ? '#8bdaa7' : '#1c6c47');
  const info = readable(dark ? '#8ec5ff' : '#1d5fa8');
  const statusSurface = (color: Hex) => mix(surface, color, 0.12);
  const statusInk = (color: Hex) => fitContrast(color, ink, [statusSurface(color)], 4.5);
  const searchMatch = mix(surface, accent, 0.2);

  return {
    // Ebenen
    '--bg': canvas,
    '--surface': surface,
    '--surface-2': surface2,
    '--surface-3': surface3,
    '--sidebar': sidebar,
    '--input': input,
    // Text
    '--text': text,
    '--muted': muted,
    // Linien
    '--border': mix(surface3, text, 0.18),
    '--border-strong': fitContrast(mix(surface3, text, 0.24), ink, backgrounds, 3),
    '--focus': accent,
    // Akzent
    '--accent': accent,
    '--accent-hover': accentHover,
    '--accent-ink': accentInk,
    '--accent-2': accent2,
    '--accent-wash': mix(surface, accent, 0.1),
    '--accent-line': mix(surface, accent, 0.45),
    // Status (Textfarbe, getönte Fläche, Text auf getönter Fläche)
    '--danger': danger,
    '--danger-surface': statusSurface(danger),
    '--danger-ink': statusInk(danger),
    '--warning': warning,
    '--warning-surface': statusSurface(warning),
    '--warning-ink': statusInk(warning),
    '--success': success,
    '--success-surface': statusSurface(success),
    '--success-ink': statusInk(success),
    '--info': info,
    '--info-surface': statusSurface(info),
    '--info-ink': statusInk(info),
    // Suche
    '--search-match': searchMatch,
    '--search-match-ink': fitContrast(text, ink, [searchMatch], 4.5),
    // Medien und Überlagerung
    '--cover-start': coverStart,
    '--cover-end': coverEnd,
    '--cover-ink': text,
    '--scrim': dark ? 'rgb(0 0 0 / 0.6)' : 'rgb(20 20 24 / 0.42)',
    '--on-media': '#ffffff',
    '--media-scrim': 'rgb(0 0 0 / 0.62)',
    '--shadow-color': dark ? 'rgb(0 0 0 / 0.48)' : 'rgb(0 0 0 / 0.16)',
  } as const;
}

export type Palette = ReturnType<typeof derivePalette>;
export type ColorToken = keyof Palette;
