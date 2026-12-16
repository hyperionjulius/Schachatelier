// Automatisch kopiert aus Designregeln/kit (Version 1.3.0) – nicht hier bearbeiten
import { useEffect, useId, useState, type CSSProperties } from 'react';
import {
  APPEARANCE_LABELS,
  prefersDark,
  watchSystemScheme,
  type Corners,
  type Density,
  type FontId,
  type SchemeSetting,
  type TextSize,
} from '../theme/appearance.ts';
import {
  ACCENT_SWATCH_IDS,
  ACCENT_SWATCHES,
  THEME_IDS,
  THEME_PRESETS,
  accentSeed,
  derivePalette,
  isHexColor,
  resolveScheme,
  type Hex,
} from '../theme/palette.ts';
import type { AppearanceStore } from './appearanceStore.ts';
import { Button } from './Button.tsx';
import { Seg, type SegOption } from './Seg.tsx';
import { SettingRow, SettingsGroup } from './Settings.tsx';
import { Switch } from './Switch.tsx';

function toSegOptions<T extends string>(labels: Record<T, string>): SegOption<T>[] {
  return (Object.keys(labels) as T[]).map((value) => ({
    value,
    label: labels[value],
  }));
}

const SCHEME_OPTIONS = toSegOptions<SchemeSetting>(APPEARANCE_LABELS.scheme);
const FONT_OPTIONS = toSegOptions<FontId>(APPEARANCE_LABELS.font);
const TEXT_SIZE_OPTIONS = toSegOptions<TextSize>(APPEARANCE_LABELS.textSize);
const DENSITY_OPTIONS = toSegOptions<Density>(APPEARANCE_LABELS.density);
const CORNERS_OPTIONS = toSegOptions<Corners>(APPEARANCE_LABELS.corners);

export interface AppearanceSettingsProps {
  store: AppearanceStore;
}

export function AppearanceSettings({ store }: AppearanceSettingsProps) {
  const appearance = store.useAppearance();
  const [systemDark, setSystemDark] = useState<boolean>(() => prefersDark());
  const themeGroupName = useId();
  const accentGroupName = useId();
  const motionId = useId();

  useEffect(() => watchSystemScheme(() => setSystemDark(prefersDark())), []);

  const resolvedScheme = resolveScheme(appearance.scheme, systemDark);
  const currentThemeAccent = derivePalette(appearance.theme, resolvedScheme, 'theme')['--accent'];
  const isCustomAccent = isHexColor(appearance.accent);
  const customInputValue = isCustomAccent
    ? appearance.accent
    : accentSeed(appearance.theme, resolvedScheme, appearance.accent);

  const accentLabel =
    appearance.accent === 'theme'
      ? 'Vom Farbschema'
      : isHexColor(appearance.accent)
        ? `Eigene Farbe (${appearance.accent.toUpperCase()})`
        : ACCENT_SWATCHES[appearance.accent].label;

  return (
    <>
      <h2>Darstellung</h2>
      <p className="settings-intro">
        Farben, Schrift, Größe und Bewegung für dieses Gerät anpassen.
      </p>

      <SettingsGroup title="Farben">
        <SettingRow
          label="Erscheinungsbild"
          wrap
          control={
            <Seg
              label="Erscheinungsbild"
              value={appearance.scheme}
              options={SCHEME_OPTIONS}
              onChange={(scheme) => store.set({ scheme })}
            />
          }
        />

        <SettingRow
          label="Farbschema"
          description={THEME_PRESETS[appearance.theme].description}
          stacked
          control={
            <fieldset className="fieldset-plain is-block">
              <legend className="visually-hidden">Farbschema</legend>
              <div className="theme-grid">
                {THEME_IDS.map((id) => {
                  const preset = THEME_PRESETS[id];
                  const sample = derivePalette(id, resolvedScheme, 'theme');
                  const sampleStyle = {
                    '--sample-canvas': sample['--bg'],
                    '--sample-surface': sample['--surface-2'],
                    '--sample-accent': sample['--accent'],
                  } as CSSProperties;
                  return (
                    <label key={id} className="theme-tile" title={preset.description}>
                      <input
                        type="radio"
                        name={themeGroupName}
                        value={id}
                        checked={appearance.theme === id}
                        onChange={() => store.set({ theme: id })}
                      />
                      <span className="theme-sample" aria-hidden="true" style={sampleStyle} />
                      <span className="theme-tile-label">{preset.label}</span>
                    </label>
                  );
                })}
              </div>
            </fieldset>
          }
        />

        <SettingRow
          label="Akzentfarbe"
          description={accentLabel}
          stacked
          control={
            <fieldset className="fieldset-plain is-block">
              <legend className="visually-hidden">Akzentfarbe</legend>
              <div className="swatch-row">
                <label
                  className="swatch is-theme"
                  title="Vom Farbschema"
                  style={{ '--swatch': currentThemeAccent } as CSSProperties}
                >
                  <input
                    type="radio"
                    name={accentGroupName}
                    value="theme"
                    aria-label="Vom Farbschema"
                    checked={appearance.accent === 'theme'}
                    onChange={() => store.set({ accent: 'theme' })}
                  />
                </label>

                {ACCENT_SWATCH_IDS.map((id) => {
                  const swatch = ACCENT_SWATCHES[id];
                  return (
                    <label
                      key={id}
                      className="swatch"
                      title={swatch.label}
                      style={{ '--swatch': swatch[resolvedScheme] } as CSSProperties}
                    >
                      <input
                        type="radio"
                        name={accentGroupName}
                        value={id}
                        aria-label={swatch.label}
                        checked={appearance.accent === id}
                        onChange={() => store.set({ accent: id })}
                      />
                    </label>
                  );
                })}

                <label
                  className={isCustomAccent ? 'swatch is-custom is-on' : 'swatch is-custom'}
                  title="Eigene Farbe"
                >
                  <input
                    type="color"
                    aria-label="Eigene Farbe"
                    value={customInputValue}
                    onChange={(event) => {
                      const next = event.target.value;
                      if (isHexColor(next)) store.set({ accent: next as Hex });
                    }}
                  />
                </label>
              </div>
            </fieldset>
          }
        />
      </SettingsGroup>

      <SettingsGroup title="Text und Layout">
        <SettingRow
          label="Schrift"
          wrap
          control={
            <Seg
              label="Schrift"
              value={appearance.font}
              options={FONT_OPTIONS}
              onChange={(font) => store.set({ font })}
            />
          }
        />
        <SettingRow
          label="Textgröße"
          wrap
          control={
            <Seg
              label="Textgröße"
              value={appearance.textSize}
              options={TEXT_SIZE_OPTIONS}
              onChange={(textSize) => store.set({ textSize })}
            />
          }
        />
        <SettingRow
          label="Dichte"
          wrap
          control={
            <Seg
              label="Dichte"
              value={appearance.density}
              options={DENSITY_OPTIONS}
              onChange={(density) => store.set({ density })}
            />
          }
        />
        <SettingRow
          label="Ecken"
          wrap
          control={
            <Seg
              label="Ecken"
              value={appearance.corners}
              options={CORNERS_OPTIONS}
              onChange={(corners) => store.set({ corners })}
            />
          }
        />
      </SettingsGroup>

      <SettingsGroup title="Bewegung">
        <SettingRow
          label="Bewegung reduzieren"
          description="Die Systemeinstellung gilt zusätzlich."
          htmlFor={motionId}
          control={
            <Switch
              id={motionId}
              checked={appearance.reducedMotion}
              onChange={(reducedMotion) => store.set({ reducedMotion })}
            />
          }
        />
      </SettingsGroup>

      <div className="settings-actions">
        <Button variant="outline" icon="refresh" onClick={() => store.reset()}>
          Darstellung zurücksetzen
        </Button>
      </div>
    </>
  );
}
