import { useId, type CSSProperties, type ReactNode } from 'react';
import {
  ACCENT_SWATCHES,
  UI_PRESETS,
  accentSeed,
  isHexColor,
  previewPalette,
  uiPreset,
  type Hex,
  type UiMode,
} from '../lib/appearance';
import type { AccentId, ColorSchemePref, UiAppearance, UiThemeId } from '../lib/types';

// Gemeinsame Bedienelemente der Einstellungen (Muster wie in Klangraum: native Radios, Schalter, Auswahllisten).

/** Ein Block innerhalb eines Einstellungsbereichs, optional mit Überschrift */
export function SettingsGroup({ id, title, hint, children }: { id?: string; title?: string; hint?: string; children: ReactNode }) {
  return (
    <section className="settings-group" id={id ? `opt-${id}` : undefined}>
      {title && (
        <header className="settings-group-head">
          <h3 className="settings-group-title">{title}</h3>
          {hint && <p className="settings-group-hint">{hint}</p>}
        </header>
      )}
      <div className="settings-group-body">{children}</div>
    </section>
  );
}

/** Zeile mit Text links und Bedienelement rechts */
export function SettingRow({ id, label, hint, children }: { id?: string; label: ReactNode; hint?: ReactNode; children?: ReactNode }) {
  return (
    <div className="setting-row" id={id ? `opt-${id}` : undefined}>
      <div className="setting-text">
        <div className="setting-label">{label}</div>
        {hint && <div className="setting-hint">{hint}</div>}
      </div>
      {children && <div className="setting-control">{children}</div>}
    </div>
  );
}

export function Switch({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button type="button" className={`switch ${on ? 'on' : ''}`} role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)}>
      <span />
    </button>
  );
}

export function SwitchRow({ id, label, hint, on, onChange }: { id?: string; label: string; hint?: string; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <SettingRow id={id} label={label} hint={hint}>
      <Switch on={on} onChange={onChange} label={label} />
    </SettingRow>
  );
}

/** Bis vier Möglichkeiten: Segmentschalter wie in den Systemeinstellungen; mehr: native Auswahlliste */
export function Choice<T extends string | number>({ id, label, hint, value, options, onChange }: {
  id?: string;
  label: string;
  hint?: string;
  value: T;
  options: readonly (readonly [T, ReactNode, string?])[];
  onChange: (value: T) => void;
}) {
  const uid = useId();
  const anchor = id ? `opt-${id}` : undefined;
  if (options.length > 4) {
    return (
      <div className="setting-row" id={anchor}>
        <div className="setting-text">
          <label className="setting-label" htmlFor={uid}>{label}</label>
          {hint && <div className="setting-hint">{hint}</div>}
        </div>
        <div className="setting-control">
          <select
            id={uid}
            className="native-select"
            value={String(value)}
            onChange={(e) => {
              const hit = options.find(([o]) => String(o) === e.target.value);
              if (hit) onChange(hit[0]);
            }}
          >
            {options.map(([option, text, plain]) => (
              <option key={String(option)} value={String(option)}>{plain ?? (typeof text === 'string' ? text : String(option))}</option>
            ))}
          </select>
        </div>
      </div>
    );
  }
  return (
    <fieldset className="setting-row segmented-row" id={anchor} aria-describedby={hint ? `${uid}-hint` : undefined}>
      <div className="setting-text">
        <legend className="setting-label">{label}</legend>
        {hint && <p id={`${uid}-hint`} className="setting-hint">{hint}</p>}
      </div>
      <div className="segmented-control">
        {options.map(([option, text, plain]) => (
          <label key={String(option)} className="segment" title={plain}>
            <input type="radio" name={uid} checked={value === option} onChange={() => onChange(option)} />
            <span>{text}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** Farben einer Vorschau als CSS-Variablen */
function previewVars(preset: UiThemeId, scheme: UiMode, seed: Hex | null): CSSProperties {
  const p = previewPalette(preset, scheme, seed);
  return {
    '--pv-bg': p.bg,
    '--pv-panel': p.panel,
    '--pv-line': p.line,
    '--pv-text': p.text,
    '--pv-muted': p.muted,
    '--pv-accent': p.accent,
  } as CSSProperties;
}

/** Verkleinertes Schachatelier-Fenster: AppBar oben, drei bündige Spalten mit Brett in der Mitte */
function MiniWindow({ style }: { style: CSSProperties }) {
  return (
    <span className="mini-window" style={style} aria-hidden="true">
      <span className="mw-bar">
        <span className="mw-dot" />
        <span className="mw-tab" />
        <span className="mw-tab" />
      </span>
      <span className="mw-desk">
        <span className="mw-col">
          <span className="mw-line" />
          <span className="mw-line short" />
          <span className="mw-line" />
        </span>
        <span className="mw-board" />
        <span className="mw-col">
          <span className="mw-line short" />
          <span className="mw-pill" />
        </span>
      </span>
    </span>
  );
}

const APPEARANCES: readonly (readonly [ColorSchemePref, string])[] = [
  ['system', 'System'],
  ['light', 'Hell'],
  ['dark', 'Dunkel'],
];

type AppearanceSettings = Pick<UiAppearance, 'colorScheme' | 'uiTheme' | 'accent' | 'customAccent'>;

function seedFor(settings: AppearanceSettings, preset: UiThemeId, scheme: UiMode): Hex {
  return accentSeed(preset, scheme, settings.accent, settings.customAccent);
}

/** Erscheinungsbild wie in den Systemeinstellungen: drei Vorschaubilder */
export function AppearancePicker({ settings, onChange }: { settings: AppearanceSettings; onChange: (value: ColorSchemePref) => void }) {
  const name = useId();
  const view = (scheme: UiMode) => previewVars(settings.uiTheme, scheme, seedFor(settings, settings.uiTheme, scheme));
  return (
    <fieldset className="visual-choice" id="opt-color-scheme">
      <legend className="setting-label">Erscheinungsbild</legend>
      <div className="visual-options appearance-options">
        {APPEARANCES.map(([value, label]) => (
          <label className="visual-option" key={value}>
            <input type="radio" name={name} checked={settings.colorScheme === value} onChange={() => onChange(value)} />
            <span className="visual-frame">
              {value === 'system' ? (
                <span className="mini-split">
                  <MiniWindow style={view('light')} />
                  <MiniWindow style={view('dark')} />
                </span>
              ) : (
                <MiniWindow style={view(value)} />
              )}
            </span>
            <span className="visual-label">{label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** Design-Presets im aktuell sichtbaren Modus */
export function PresetPicker({ settings, scheme, onChange }: { settings: AppearanceSettings; scheme: UiMode; onChange: (value: UiThemeId) => void }) {
  const name = useId();
  return (
    <fieldset className="visual-choice" id="opt-ui-theme">
      <legend className="setting-label">Design</legend>
      <div className="visual-options preset-options">
        {UI_PRESETS.map((preset) => (
          <label className="visual-option" key={preset.id} title={preset.description}>
            <input type="radio" name={name} checked={settings.uiTheme === preset.id} onChange={() => onChange(preset.id)} />
            <span className="visual-frame">
              <MiniWindow style={previewVars(preset.id, scheme, seedFor(settings, preset.id, scheme))} />
            </span>
            <span className="visual-label">{preset.name}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** Akzentfarbe: Preset-Farbe, sechs kuratierte Farbtöpfe und ein eigener Farbwähler */
export function AccentPicker({ settings, scheme, onAccent, onCustom }: {
  settings: AppearanceSettings;
  scheme: UiMode;
  onAccent: (value: AccentId) => void;
  onCustom: (value: string | null) => void;
}) {
  const name = useId();
  const custom = isHexColor(settings.customAccent) ? settings.customAccent.toLowerCase() : null;
  const current = seedFor(settings, settings.uiTheme, scheme);
  const pots: { id: AccentId; label: string; color: string }[] = [
    { id: 'preset', label: `Preset (${uiPreset(settings.uiTheme).name})`, color: uiPreset(settings.uiTheme)[scheme].accent },
    ...ACCENT_SWATCHES.map((a) => ({ id: a.id, label: a.name, color: a[scheme] })),
  ];
  return (
    <fieldset className="visual-choice accent-choice" id="opt-accent">
      <legend className="setting-label">Akzentfarbe</legend>
      <p className="setting-hint">Für Auswahl, aktive Elemente und Hauptknöpfe. Die sichtbare Farbe wird bei Bedarf für ausreichenden Kontrast angepasst.</p>
      <div className="accent-pots">
        {pots.map((pot) => (
          <label key={pot.id} className="accent-pot" title={pot.label}>
            <input
              type="radio"
              name={name}
              aria-label={pot.label}
              checked={!custom && settings.accent === pot.id}
              onChange={() => onAccent(pot.id)}
            />
            <span className="accent-pot-fill" style={{ '--pot': pot.color } as CSSProperties} />
          </label>
        ))}
        <label className="accent-pot is-custom" title="Eigene Akzentfarbe">
          <input
            type="color"
            aria-label="Eigene Akzentfarbe"
            value={custom ?? current}
            onChange={(e) => {
              if (isHexColor(e.target.value)) onCustom(e.target.value.toLowerCase());
            }}
          />
          <span className={`accent-pot-fill ${custom ? 'checked' : ''}`} style={{ '--pot': custom ?? 'transparent' } as CSSProperties} />
        </label>
        {custom && (
          <button type="button" className="link-btn" onClick={() => onCustom(null)}>
            Zurücksetzen
          </button>
        )}
      </div>
    </fieldset>
  );
}
