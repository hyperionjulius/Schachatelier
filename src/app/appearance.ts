import {
  createAppearanceStore,
  type AccentChoice,
  type Appearance,
  type Corners,
  type Density,
  type FontId,
  type SchemeSetting,
  type TextSize,
  type ThemeId,
} from '../design/react/index.ts';

const LEGACY_STORE_KEY = 'selfchess-v1';

const LEGACY_THEME_MAP: Record<string, { theme: ThemeId; scheme: SchemeSetting }> = {
  atelier: { theme: 'atelier', scheme: 'dark' },
  system: { theme: 'atelier', scheme: 'system' },
  slate: { theme: 'atelier', scheme: 'dark' },
  midnight: { theme: 'nacht', scheme: 'dark' },
  forest: { theme: 'wald', scheme: 'dark' },
  paper: { theme: 'papier', scheme: 'light' },
  sand: { theme: 'papier', scheme: 'light' },
};

const LEGACY_ACCENT_MAP: Record<string, AccentChoice> = {
  sage: 'salbei',
  emerald: 'smaragd',
  ocean: 'ozean',
  amber: 'bernstein',
  violet: 'violett',
  coral: 'koralle',
};

const LEGACY_FONT_MAP: Record<string, FontId> = {
  'dm-sans': 'standard',
  manrope: 'geometric',
  system: 'system',
  serif: 'serif',
};

const LEGACY_SCALE_MAP: Record<number, TextSize> = {
  92: 'small',
  100: 'normal',
  108: 'large',
  115: 'xlarge',
};

const LEGACY_DENSITY_MAP: Record<string, Density> = {
  compact: 'compact',
  comfortable: 'normal',
  spacious: 'comfortable',
};

const LEGACY_RADIUS_MAP: Record<string, Corners> = {
  sharp: 'sharp',
  atelier: 'standard',
  soft: 'soft',
};

/**
 * Bildet alte Darstellungsfelder aus dem persistierten zustand-Store (`selfchess-v1`)
 * einmalig auf das Museion-Format ab.
 */
export function migrateLegacyAppearance(rawSettings: unknown): Partial<Appearance> | null {
  if (!rawSettings || typeof rawSettings !== 'object') return null;
  const s = rawSettings as Record<string, unknown>;
  const out: Partial<Appearance> = {};
  let found = false;

  if (typeof s.uiTheme === 'string') {
    const mapped = LEGACY_THEME_MAP[s.uiTheme];
    if (mapped) {
      out.theme = mapped.theme;
      out.scheme = mapped.scheme;
    } else {
      out.theme = 'atelier';
    }
    found = true;
  }

  if (typeof s.accent === 'string') {
    const isDefaultAtelierSage =
      s.accent === 'sage' && (s.uiTheme === undefined || s.uiTheme === 'atelier' || s.uiTheme === 'system');
    out.accent = isDefaultAtelierSage ? 'theme' : (LEGACY_ACCENT_MAP[s.accent] ?? 'theme');
    found = true;
  }

  if (typeof s.uiFont === 'string' && LEGACY_FONT_MAP[s.uiFont]) {
    out.font = LEGACY_FONT_MAP[s.uiFont];
    found = true;
  }

  if (typeof s.uiScale === 'number' && LEGACY_SCALE_MAP[s.uiScale]) {
    out.textSize = LEGACY_SCALE_MAP[s.uiScale];
    found = true;
  }

  if (typeof s.density === 'string' && LEGACY_DENSITY_MAP[s.density]) {
    out.density = LEGACY_DENSITY_MAP[s.density];
    found = true;
  }

  if (typeof s.radius === 'string' && LEGACY_RADIUS_MAP[s.radius]) {
    out.corners = LEGACY_RADIUS_MAP[s.radius];
    found = true;
  }

  if (typeof s.reducedMotion === 'boolean') {
    out.reducedMotion = s.reducedMotion;
    found = true;
  }

  return found ? out : null;
}

function readLegacyAppearance(): Partial<Appearance> | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(LEGACY_STORE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { state?: { settings?: unknown } } | null;
    return migrateLegacyAppearance(parsed?.state?.settings);
  } catch {
    return null;
  }
}

export const appearanceStore = createAppearanceStore({
  storageKey: 'schachatelier.appearance',
  brandTheme: 'atelier',
  legacy: readLegacyAppearance,
});
