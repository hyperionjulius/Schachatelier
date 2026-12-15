// Automatisch kopiert aus Designregeln/kit (Version 1.1.0) – nicht hier bearbeiten
/*
 * Museion – Darstellungs-Einstellungen (Quelle: Designregeln/kit/theme/appearance.ts)
 *
 * Jede App bietet unter Einstellungen → Darstellung exakt diese Optionen an, mit denselben Beschriftungen.
 * Gespeichert wird pro Gerät (localStorage, Schlüssel `<app>.appearance`).
 * Diese Datei wird unverändert in jede App kopiert (siehe kit/sync.mjs). Nicht in der App bearbeiten.
 */
import {
  derivePalette,
  isAccentChoice,
  isThemeId,
  resolveScheme,
  type AccentChoice,
  type ColorScheme,
  type ThemeId,
} from './palette.ts';

export type SchemeSetting = ColorScheme | 'system';
export type FontId = 'standard' | 'geometric' | 'system' | 'serif';
export type TextSize = 'small' | 'normal' | 'large' | 'xlarge';
export type Density = 'compact' | 'normal' | 'comfortable';
export type Corners = 'sharp' | 'standard' | 'soft';

export interface Appearance {
  scheme: SchemeSetting;
  theme: ThemeId;
  accent: AccentChoice;
  font: FontId;
  textSize: TextSize;
  density: Density;
  corners: Corners;
  reducedMotion: boolean;
}

/** Einheitliche deutsche Beschriftungen für die Einstellungsseite. */
export const APPEARANCE_LABELS = {
  scheme: { system: 'System', light: 'Hell', dark: 'Dunkel' },
  font: { standard: 'Standard', geometric: 'Geometrisch', system: 'System', serif: 'Serif' },
  textSize: { small: 'Klein', normal: 'Normal', large: 'Groß', xlarge: 'Sehr groß' },
  density: { compact: 'Kompakt', normal: 'Normal', comfortable: 'Luftig' },
  corners: { sharp: 'Eckig', standard: 'Standard', soft: 'Weich' },
} as const satisfies {
  scheme: Record<SchemeSetting, string>;
  font: Record<FontId, string>;
  textSize: Record<TextSize, string>;
  density: Record<Density, string>;
  corners: Record<Corners, string>;
};

export const FONT_STACKS: Record<FontId, { text: string; display: string }> = {
  standard: {
    text: "'DM Sans Variable', 'DM Sans', system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
    display: "'Manrope Variable', 'Manrope', 'DM Sans Variable', system-ui, sans-serif",
  },
  geometric: {
    text: "'Manrope Variable', 'Manrope', system-ui, 'Segoe UI', sans-serif",
    display: "'Manrope Variable', 'Manrope', system-ui, sans-serif",
  },
  system: {
    text: "system-ui, -apple-system, 'SF Pro Text', 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif",
    display: "system-ui, -apple-system, 'SF Pro Display', 'Segoe UI', Roboto, sans-serif",
  },
  serif: {
    text: "'Iowan Old Style', 'Palatino Linotype', Palatino, 'Book Antiqua', Georgia, serif",
    display: "'Iowan Old Style', 'Palatino Linotype', Palatino, Georgia, serif",
  },
};

const TEXT_SIZES: TextSize[] = ['small', 'normal', 'large', 'xlarge'];
const DENSITIES: Density[] = ['compact', 'normal', 'comfortable'];
const CORNERS: Corners[] = ['sharp', 'standard', 'soft'];
const FONTS: FontId[] = ['standard', 'geometric', 'system', 'serif'];

export function defaultAppearance(brandTheme: ThemeId): Appearance {
  return {
    scheme: 'system',
    theme: brandTheme,
    accent: 'theme',
    font: 'standard',
    textSize: 'normal',
    density: 'normal',
    corners: 'standard',
    reducedMotion: false,
  };
}

/** Prüft gespeicherte Werte Feld für Feld; Unbekanntes fällt auf den Standard zurück. */
export function sanitizeAppearance(raw: unknown, defaults: Appearance): Appearance {
  const v = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<keyof Appearance, unknown>>;
  const pick = <T,>(value: unknown, allowed: readonly T[], fallback: T): T =>
    allowed.includes(value as T) ? (value as T) : fallback;
  return {
    scheme: pick(v.scheme, ['system', 'light', 'dark'] as const, defaults.scheme),
    theme: isThemeId(v.theme) ? v.theme : defaults.theme,
    accent: isAccentChoice(v.accent) ? v.accent : defaults.accent,
    font: pick(v.font, FONTS, defaults.font),
    textSize: pick(v.textSize, TEXT_SIZES, defaults.textSize),
    density: pick(v.density, DENSITIES, defaults.density),
    corners: pick(v.corners, CORNERS, defaults.corners),
    reducedMotion: typeof v.reducedMotion === 'boolean' ? v.reducedMotion : defaults.reducedMotion,
  };
}

export const systemDarkQuery = (): MediaQueryList | null =>
  typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;

export function prefersDark(): boolean {
  return systemDarkQuery()?.matches ?? true;
}

export interface ApplyOptions {
  /** Liefert den Pfad zum passenden Webmanifest (optional, für installierte PWAs). */
  manifestPath?: (theme: ThemeId, scheme: ColorScheme) => string;
  prefersDark?: boolean;
}

/**
 * Überträgt die Darstellung auf <html>: Farb-Tokens als CSS-Variablen, alles andere als data-Attribute
 * (die Werte dazu stehen in kit/css/tokens.css). Vor dem ersten Zeichnen aufrufen (useLayoutEffect),
 * damit helle Schemata nicht dunkel aufblitzen.
 */
export function applyAppearance(appearance: Appearance, options: ApplyOptions = {}): ColorScheme {
  const scheme = resolveScheme(appearance.scheme, options.prefersDark ?? prefersDark());
  if (typeof document === 'undefined') return scheme;
  const root = document.documentElement;
  const palette = derivePalette(appearance.theme, scheme, appearance.accent);
  for (const [token, value] of Object.entries(palette)) root.style.setProperty(token, value);
  const font = FONT_STACKS[appearance.font];
  root.style.setProperty('--font-sans', font.text);
  root.style.setProperty('--font-display', font.display);

  root.dataset.scheme = scheme;
  root.dataset.theme = appearance.theme;
  root.dataset.textSize = appearance.textSize;
  root.dataset.density = appearance.density;
  root.dataset.corners = appearance.corners;
  root.toggleAttribute('data-reduced-motion', appearance.reducedMotion);

  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', palette['--bg']);
  if (options.manifestPath) {
    const link = document.querySelector<HTMLLinkElement>('link[rel="manifest"]');
    const href = options.manifestPath(appearance.theme, scheme);
    if (link && link.getAttribute('href') !== href) link.setAttribute('href', href);
  }
  return scheme;
}

/** Ruft `listener` auf, wenn das Gerät zwischen Hell und Dunkel wechselt. Gibt die Abmeldung zurück. */
export function watchSystemScheme(listener: () => void): () => void {
  const query = systemDarkQuery();
  if (!query) return () => {};
  query.addEventListener('change', listener);
  return () => query.removeEventListener('change', listener);
}

// ---------- Speicherung pro Gerät ----------

export function loadAppearance(storageKey: string, defaults: Appearance): Appearance {
  try {
    return sanitizeAppearance(JSON.parse(localStorage.getItem(storageKey) ?? 'null'), defaults);
  } catch {
    return defaults;
  }
}

export function saveAppearance(storageKey: string, appearance: Appearance): boolean {
  try {
    localStorage.setItem(storageKey, JSON.stringify(appearance));
    return true;
  } catch {
    return false;
  }
}
