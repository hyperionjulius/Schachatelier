import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import Icon from '../components/Icon';
import { Modal, Seg, Toggle, toast } from '../components/ui';
import { snapshot, useStore, type Settings as AppSettings } from '../lib/store';
import { goBack, navigate } from '../lib/router';
import {
  ACCENT_THEMES,
  BOARD_THEMES,
  DENSITY_LABELS,
  PIECE_SETS,
  SCALE_LABELS,
  UI_FONTS,
  UI_THEMES,
  accentTone,
  boardPreviewBg,
  pieceUrl,
  prefersLight,
  resolveUiTheme,
  type UiTheme,
} from '../lib/appearance';
import { DENSITIES, UI_APPEARANCE_DEFAULTS, UI_SCALES, type RadiusId } from '../lib/types';
import { formatSan } from '../lib/chess';
import { deviceName, listBackups, restoreBackup, setSyncEnabled, syncNow, useSync, type BackupInfo } from '../lib/sync';

type SettingsTab = 'darstellung' | 'training' | 'tutor' | 'sync' | 'daten';

interface TabMeta {
  id: SettingsTab;
  label: string;
  icon: string;
}

const TABS: TabMeta[] = [
  { id: 'darstellung', label: 'Darstellung', icon: 'grid' },
  { id: 'training', label: 'Training', icon: 'target' },
  { id: 'tutor', label: 'KI-Tutor & Lichess', icon: 'sparkle' },
  { id: 'sync', label: 'Sync & Backups', icon: 'repeat' },
  { id: 'daten', label: 'Daten & Info', icon: 'download' },
];

interface SearchItem {
  id: string;
  tab: SettingsTab;
  /** Element-ID (ohne „opt-“), zu der nach dem Öffnen gescrollt wird */
  anchor?: string;
  title: string;
  sub: string;
  keywords: string;
}

const SEARCH_ITEMS: SearchItem[] = [
  { id: 'ui-theme', tab: 'darstellung', title: 'Theme', sub: 'Oberfläche: Schachatelier, Schiefer, Mitternacht, Tiefwald, Papier, Sand', keywords: 'theme design oberfläche farbschema aussehen schachatelier schiefer mitternacht tiefwald papier sand', anchor: 'ui-theme' },
  { id: 'ui-mode', tab: 'darstellung', title: 'Hell/Dunkel', sub: 'Heller oder dunkler Modus – oder automatisch wie das Gerät', keywords: 'hell dunkel dark mode light mode nachtmodus tagmodus system automatisch helligkeit', anchor: 'ui-theme' },
  { id: 'accent', tab: 'darstellung', title: 'Akzentfarbe', sub: 'Salbei, Smaragd, Ozean, Bernstein, Violett oder Koralle', keywords: 'akzent akzentfarbe farbe highlight salbei smaragd ozean bernstein violett koralle grün blau gelb lila rot', anchor: 'accent' },
  { id: 'font', tab: 'darstellung', title: 'Schriftart', sub: 'DM Sans, Manrope, System oder Editorial Serif', keywords: 'schrift schriftart font typografie dm sans manrope serif system', anchor: 'font' },
  { id: 'scale', tab: 'darstellung', title: 'Textgröße', sub: 'Schriftgröße der Oberfläche von 92 % bis 115 %', keywords: 'textgröße schriftgröße größe skalierung zoom lesbarkeit groß klein prozent', anchor: 'scale' },
  { id: 'density', tab: 'darstellung', title: 'Dichte', sub: 'Abstände: Kompakt, Standard oder Luftig', keywords: 'dichte abstände kompakt luftig padding platz layout', anchor: 'density' },
  { id: 'radius', tab: 'darstellung', title: 'Eckenradius', sub: 'Ecken von Karten und Knöpfen: Scharf, Atelier oder Weich', keywords: 'eckenradius ecken rund abgerundet scharf weich radius', anchor: 'radius' },
  { id: 'motion', tab: 'darstellung', title: 'Reduzierte Bewegung', sub: 'Übergänge und Animationen der Oberfläche abschalten', keywords: 'reduzierte bewegung animation übergänge barrierefreiheit motion ruhig', anchor: 'motion' },
  { id: 'appearance-reset', tab: 'darstellung', title: 'Darstellung zurücksetzen', sub: 'Theme, Akzent, Schrift und Layout auf Standard', keywords: 'standard wiederherstellen zurücksetzen darstellung default', anchor: 'appearance-reset' },
  { id: 'board', tab: 'darstellung', title: 'Brett', sub: 'Farbschema und Oberfläche des Schachbretts', keywords: 'brett schachbrett theme farbe holz grün', anchor: 'board' },
  { id: 'pieces', tab: 'darstellung', title: 'Figuren', sub: 'Figurenset für Brett und Vorschau', keywords: 'figuren steine set staunton cburnett', anchor: 'pieces' },
  { id: 'coords', tab: 'darstellung', title: 'Koordinaten anzeigen', sub: 'Linien a–h und Reihen 1–8 am Brettrand', keywords: 'koordinaten felder buchstaben zahlen', anchor: 'coords' },
  { id: 'dests', tab: 'darstellung', title: 'Mögliche Züge anzeigen', sub: 'Punkte auf erlaubten Zielfeldern', keywords: 'mögliche züge punkte hilfe zielfelder', anchor: 'dests' },
  { id: 'anim', tab: 'darstellung', title: 'Animation', sub: 'Geschwindigkeit der Figurenbewegung', keywords: 'animation geschwindigkeit schnell langsam aus figuren', anchor: 'anim' },
  { id: 'notation', tab: 'darstellung', title: 'Notation', sub: 'Figurensymbole, Deutsch oder Englisch', keywords: 'notation san deutsch englisch figuren', anchor: 'notation' },
  { id: 'name', tab: 'training', title: 'Name', sub: 'Anzeigename auf Startseite und am Brett', keywords: 'name profil spieler' },
  { id: 'goal', tab: 'training', title: 'Tagesziel', sub: 'Erfahrungspunkte pro Tag', keywords: 'tagesziel xp ziel locker normal ehrgeizig intensiv' },
  { id: 'sound', tab: 'training', title: 'Töne', sub: 'Zug- und Hinweistöne aktivieren', keywords: 'töne sound audio ton' },
  { id: 'volume', tab: 'training', title: 'Lautstärke', sub: 'Lautstärke der App-Töne', keywords: 'lautstärke volume audio' },
  { id: 'onboarding', tab: 'training', title: 'Einstufung wiederholen', sub: 'Bestimmt deine Taktikwertung neu', keywords: 'einstufung test onboarding taktikwertung elo' },
  { id: 'tutor-status', tab: 'tutor', title: 'KI-Tutor', sub: 'Cloud-Tutor oder lokaler Stockfish-Tutor', keywords: 'ki tutor stockfish openai cloud lokal' },
  { id: 'lichess-token', tab: 'tutor', title: 'Lichess-Token', sub: 'Optionaler persönlicher Lichess-Token (AES-256-GCM)', keywords: 'lichess token api explorer verschlüsselt' },
  { id: 'sync-toggle', tab: 'sync', title: 'Geräte-Sync', sub: 'Fortschritt zwischen Geräten abgleichen', keywords: 'sync synchronisieren geräte handy pc sqlite' },
  { id: 'sync-now', tab: 'sync', title: 'Jetzt synchronisieren', sub: 'Sofortigen Abgleich mit dem Server auslösen', keywords: 'jetzt synchronisieren sync abgleich' },
  { id: 'server-backups', tab: 'sync', title: 'Server-Backups', sub: 'Tägliche Sicherungen der letzten 7 Tage wiederherstellen', keywords: 'server backups sicherung wiederherstellen' },
  { id: 'json-export', tab: 'daten', title: 'JSON-Backup exportieren', sub: 'Speichert deinen gesamten Fortschritt als JSON-Datei', keywords: 'json backup exportieren export speichern' },
  { id: 'sqlite-backup', tab: 'daten', title: 'SQLite-Datenbank sichern', sub: 'Konsistentes Online-Backup vom Server herunterladen', keywords: 'sqlite datenbank backup download' },
  { id: 'json-import', tab: 'daten', title: 'Backup importieren', sub: 'Gespeicherte JSON-Sicherungsdatei laden', keywords: 'backup importieren import laden json' },
  { id: 'reset', tab: 'daten', title: 'Alles zurücksetzen', sub: 'Löscht Wertungen, Fortschritt und Partien', keywords: 'zurücksetzen löschen reset daten' },
  { id: 'info', tab: 'daten', title: 'Lizenzen & Build-Stand', sub: 'Lichess, Stockfish 19, Version und Build-Zeitpunkt', keywords: 'lizenzen info version build stockfish lichess' },
];

const TAB_LABEL: Record<SettingsTab, string> = {
  darstellung: 'Darstellung',
  training: 'Training',
  tutor: 'KI-Tutor & Lichess',
  sync: 'Sync & Backups',
  daten: 'Daten & Info',
};

function Row({ id, title, sub, children }: { id?: string; title: string; sub?: string; children: React.ReactNode }) {
  return (
    <div id={id ? `opt-${id}` : undefined} className="spread" style={{ padding: 'var(--row-pad) 0', borderBottom: '1px solid var(--line)', flexWrap: 'wrap', gap: 12 }}>
      <div style={{ minWidth: 180, flex: 1 }}>
        <div style={{ fontWeight: 600 }}>{title}</div>
        {sub && <div className="tiny muted">{sub}</div>}
      </div>
      {children}
    </div>
  );
}

const MODE_LABEL = { dark: 'Dunkel', light: 'Hell' } as const;

const RADIUS_OPTIONS: { v: RadiusId; l: string }[] = [
  { v: 'sharp', l: 'Scharf' },
  { v: 'atelier', l: 'Atelier' },
  { v: 'soft', l: 'Weich' },
];

function SectionHead({ title, sub, children }: { title: string; sub: string; children?: React.ReactNode }) {
  return (
    <div className="settings-section-head">
      <div>
        <h3>{title}</h3>
        <p>{sub}</p>
      </div>
      {children}
    </div>
  );
}

/** Mini-App-Vorschau eines Themes mit der aktuell gewählten Akzentfarbe */
function ThemeCard({ theme, active, accent, light, onSelect }: { theme: UiTheme; active: boolean; accent: AppSettings['accent']; light: boolean; onSelect: () => void }) {
  const isSystem = theme.mode === 'system';
  const base = isSystem ? resolveUiTheme('atelier') : theme;
  const lightTheme = resolveUiTheme('paper');
  const mode = base.mode === 'light' ? 'light' : 'dark';
  const vars = {
    '--p-bg': base.swatch.bg,
    '--p-panel': base.swatch.panel,
    '--p-text': base.swatch.text,
    '--p-line': base.swatch.line,
    '--p-accent': accentTone(accent, mode).accent,
    '--p2-bg': lightTheme.swatch.bg,
    '--p2-panel': lightTheme.swatch.panel,
  } as CSSProperties;
  const modeLabel = isSystem ? `Auto · ${light ? 'Hell' : 'Dunkel'}` : MODE_LABEL[mode];
  return (
    <button type="button" className={`theme-card ${active ? 'on' : ''}`} onClick={onSelect} aria-pressed={active} title={theme.description}>
      <div className={`theme-preview ${isSystem ? 'split' : ''}`} style={vars} aria-hidden>
        <div className="tp-bar">
          <i />
          <i />
          <i />
          <b />
        </div>
        <div className="tp-side">
          <span className="on" />
          <span />
          <span />
          <span />
        </div>
        <div className="tp-main">
          <span />
          <span />
          <span />
          <em />
        </div>
      </div>
      <div className="theme-card-meta">
        <span className="theme-card-name">{theme.name}</span>
        <span className="theme-card-mode">{modeLabel}</span>
      </div>
    </button>
  );
}

export default function Settings({ returnUrl, returnLabel }: { returnUrl?: string | null; returnLabel?: string }) {
  const settings = useStore((s) => s.settings);
  const profile = useStore((s) => s.profile);
  const set = useStore((s) => s.setSettings);
  const [activeTab, setActiveTab] = useState<SettingsTab>('darstellung');
  const [search, setSearch] = useState('');
  const focusRef = useRef<string | null>(null);
  const [systemLight, setSystemLight] = useState(prefersLight);
  const [confirmReset, setConfirmReset] = useState(false);
  const sync = useSync();
  const fileRef = useRef<HTMLInputElement>(null);
  const [backups, setBackups] = useState<BackupInfo[] | null>(null);
  const [restore, setRestore] = useState<BackupInfo | null>(null);
  const [tutorInfo, setTutorInfo] = useState<{ cloudConfigured: boolean; model: string } | null>(null);
  const [lichessTokenConfigured, setLichessTokenConfigured] = useState<boolean | null>(null);
  const [tokenInput, setTokenInput] = useState('');

  useEffect(() => {
    fetch('/api/tutor/status')
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { cloudConfigured?: boolean; model?: string } | null) => {
        if (d && typeof d.cloudConfigured === 'boolean') setTutorInfo({ cloudConfigured: d.cloudConfigured, model: d.model ?? 'gpt-4o-mini' });
      })
      .catch(() => {});
    fetch('/api/lichess/token')
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { configured?: boolean } | null) => {
        if (d && typeof d.configured === 'boolean') setLichessTokenConfigured(d.configured);
      })
      .catch(() => {});
  }, []);

  // „System“-Vorschau aktuell halten, wenn das Gerät zwischen Hell und Dunkel wechselt
  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-color-scheme: light)');
    if (!mq) return;
    const on = () => setSystemLight(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);

  // Nach einem Suchtreffer direkt zur Option springen
  const query = search.trim().toLowerCase();
  useEffect(() => {
    const id = focusRef.current;
    if (!id || query) return;
    focusRef.current = null;
    const reduced = document.documentElement.dataset.reducedMotion === 'true';
    document.getElementById(`opt-${id}`)?.scrollIntoView?.({ block: 'center', behavior: reduced ? 'auto' : 'smooth' });
  }, [query, activeTab]);

  const openItem = (item: SearchItem) => {
    focusRef.current = item.anchor ?? null;
    setActiveTab(item.tab);
    setSearch('');
  };

  const isDefaultAppearance = (Object.keys(UI_APPEARANCE_DEFAULTS) as (keyof typeof UI_APPEARANCE_DEFAULTS)[]).every((k) => settings[k] === UI_APPEARANCE_DEFAULTS[k]);
  const resolvedMode = resolveUiTheme(settings.uiTheme, systemLight).mode === 'light' ? 'light' : 'dark';

  const saveLichessToken = async () => {
    const t = tokenInput.trim();
    if (!t) return;
    try {
      const r = await fetch('/api/lichess/token', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: t }) });
      if (!r.ok) throw new Error();
      setLichessTokenConfigured(true);
      setTokenInput('');
      toast({ icon: '✓', title: 'Lichess-Token verschlüsselt gespeichert' });
    } catch {
      toast({ icon: '!', title: 'Token konnte nicht gespeichert werden' });
    }
  };

  const removeLichessToken = async () => {
    try {
      const r = await fetch('/api/lichess/token', { method: 'DELETE' });
      if (!r.ok) throw new Error();
      setLichessTokenConfigured(false);
      toast({ icon: '✓', title: 'Lichess-Token entfernt' });
    } catch {
      toast({ icon: '!', title: 'Token konnte nicht entfernt werden' });
    }
  };

  const loadBackups = async () => {
    setBackups([]);
    setBackups(await listBackups());
  };

  const exportData = () => {
    const raw = JSON.stringify({ state: snapshot(), version: 2 });
    const blob = new Blob([raw], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `schachatelier-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const importData = async (file: File) => {
    try {
      const data = JSON.parse(await file.text());
      if (!data.state) throw new Error();
      useStore.getState().importData(data.state);
      toast({ icon: '✓', title: 'Daten importiert' });
    } catch {
      toast({ icon: '!', title: 'Import fehlgeschlagen', text: 'Die Datei ist kein gültiges Schachatelier-Backup.' });
    }
  };

  const matches = useMemo(() => {
    if (!query) return [];
    return SEARCH_ITEMS.filter((item) => {
      const hay = `${item.title} ${item.sub} ${item.keywords} ${TAB_LABEL[item.tab]}`.toLowerCase();
      return hay.includes(query);
    });
  }, [query]);

  return (
    <div className="page" style={{ maxWidth: 1060 }}>
      <div className="page-header">
        <div>
          <h1>Einstellungen</h1>
          <p>Deine Daten bleiben in deinem Browser und auf deinem eigenen Server.</p>
        </div>
        <button
          type="button"
          className="btn"
          onClick={() => (returnUrl ? navigate(returnUrl) : goBack('/'))}
        >
          <Icon name="left" size={16} />
          {returnUrl && returnLabel ? `Zurück zu ${returnLabel}` : 'Zurück'}
        </button>
      </div>

      <div className="settings-shell">
        <aside className="settings-rail">
          <div style={{ position: 'relative', marginBottom: 10 }}>
            <input
              type="search"
              className="input"
              placeholder="Option suchen…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="Option suchen"
              style={{ width: '100%' }}
            />
          </div>
          <nav className="settings-nav" aria-label="Einstellungskategorien">
            {TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                className={`settings-tab ${!query && activeTab === tab.id ? 'active' : ''}`}
                onClick={() => {
                  setSearch('');
                  setActiveTab(tab.id);
                }}
              >
                <Icon name={tab.icon} size={16} />
                <span>{tab.label}</span>
              </button>
            ))}
          </nav>
        </aside>

        <div className="settings-content">
          {query ? (
            <div className="card">
              <div className="spread" style={{ marginBottom: 12 }}>
                <h3>Suchergebnisse</h3>
                <span className="tiny dim">{matches.length} Treffer</span>
              </div>
              {matches.length === 0 ? (
                <p className="small muted">Keine passenden Optionen für „{search.trim()}“ gefunden.</p>
              ) : (
                <div className="col" style={{ gap: 8 }}>
                  {matches.map((item) => (
                    <div
                      key={item.id}
                      className="line-item"
                      onClick={() => openItem(item)}
                    >
                      <div className="grow">
                        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                          <span style={{ fontWeight: 600 }}>{item.title}</span>
                          <span className="badge gray">{TAB_LABEL[item.tab]}</span>
                        </div>
                        <div className="tiny muted" style={{ marginTop: 2 }}>
                          {item.sub}
                        </div>
                      </div>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={(e) => {
                          e.stopPropagation();
                          openItem(item);
                        }}
                      >
                        Öffnen
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : activeTab === 'darstellung' ? (
            <div className="settings-stack">
              <section className="card" id="opt-ui-theme">
                <SectionHead title="Oberfläche & Theme" sub="Dunkle Ateliers, helle Papiere – oder automatisch wie dein Gerät." />
                <div className="theme-grid">
                  {UI_THEMES.map((t) => (
                    <ThemeCard key={t.id} theme={t} active={settings.uiTheme === t.id} accent={settings.accent} light={systemLight} onSelect={() => set({ uiTheme: t.id })} />
                  ))}
                </div>
              </section>

              <section className="card" id="opt-accent">
                <SectionHead title="Akzentfarbe" sub="Für Hervorhebungen, aktive Elemente und Hauptknöpfe – in Hell und Dunkel kontraststark abgestimmt." />
                <div className="accent-row" role="radiogroup" aria-label="Akzentfarbe">
                  {ACCENT_THEMES.map((a) => {
                    const on = settings.accent === a.id;
                    const swatch = (resolvedMode === 'light' ? a.light : a).accent;
                    return (
                      <button
                        key={a.id}
                        type="button"
                        role="radio"
                        aria-checked={on}
                        className={`accent-pill ${on ? 'on' : ''}`}
                        style={{ '--swatch': swatch } as CSSProperties}
                        onClick={() => set({ accent: a.id })}
                      >
                        <span className="dot" aria-hidden />
                        {a.name}
                      </button>
                    );
                  })}
                </div>
              </section>

              <section className="card">
                <SectionHead title="Typografie & Layout" sub="Schrift, Größe und Luft der Oberfläche.">
                  <button
                    id="opt-appearance-reset"
                    type="button"
                    className="btn btn-sm"
                    disabled={isDefaultAppearance}
                    onClick={() => {
                      set({ ...UI_APPEARANCE_DEFAULTS });
                      toast({ icon: '✓', title: 'Darstellung auf Standard zurückgesetzt' });
                    }}
                  >
                    <Icon name="repeat" size={15} /> Standard wiederherstellen
                  </button>
                </SectionHead>
                <Row id="font" title="Schriftart" sub={UI_FONTS.find((f) => f.id === settings.uiFont)?.sample}>
                  <Seg
                    value={settings.uiFont}
                    options={UI_FONTS.map((f) => ({ v: f.id, l: <span style={{ fontFamily: f.font }}>{f.name}</span> }))}
                    onChange={(v) => set({ uiFont: v })}
                  />
                </Row>
                <Row id="scale" title="Textgröße" sub="Skaliert die Schrift der gesamten Oberfläche">
                  <Seg value={settings.uiScale} options={UI_SCALES.map((v) => ({ v, l: `${v}% ${SCALE_LABELS[v]}` }))} onChange={(v) => set({ uiScale: v })} />
                </Row>
                <Row id="density" title="Dichte" sub="Abstände von Seiten, Karten und Listen">
                  <Seg value={settings.density} options={DENSITIES.map((v) => ({ v, l: DENSITY_LABELS[v] }))} onChange={(v) => set({ density: v })} />
                </Row>
                <Row id="radius" title="Eckenradius" sub="Rundung von Karten, Knöpfen und Feldern">
                  <Seg value={settings.radius} options={RADIUS_OPTIONS} onChange={(v) => set({ radius: v })} />
                </Row>
                <Row id="motion" title="Reduzierte Bewegung" sub="Schaltet Übergänge und Animationen der Oberfläche ab">
                  <Toggle on={settings.reducedMotion} onChange={(v) => set({ reducedMotion: v })} />
                </Row>
              </section>

              <section className="card" id="opt-board">
                <SectionHead title="Schachbrett & Figuren" sub="Brettfarben, Figurensets und Hilfen am Brett." />
                <h3 className="small muted" style={{ marginBottom: 10 }}>
                  Brett
                </h3>
                <div className="grid grid-auto-sm" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(110px, 1fr))' }}>
                  {BOARD_THEMES.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => set({ boardTheme: t.id })}
                      aria-pressed={settings.boardTheme === t.id}
                      style={{
                        border: `2px solid ${settings.boardTheme === t.id ? 'var(--accent)' : 'var(--line)'}`,
                        borderRadius: 'var(--radius)',
                        padding: 6,
                        background: 'var(--panel-2)',
                        cursor: 'pointer',
                      }}
                    >
                      <div style={{ aspectRatio: '1', borderRadius: 'var(--radius-sm)', backgroundImage: boardPreviewBg(t.id), backgroundSize: '200%' }} />
                      <div className="tiny" style={{ marginTop: 6 }}>
                        {t.name}
                      </div>
                    </button>
                  ))}
                </div>
                <h3 id="opt-pieces" className="small muted" style={{ margin: '20px 0 10px' }}>
                  Figuren
                </h3>
                <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(110px, 1fr))', gap: 10 }}>
                  {PIECE_SETS.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => set({ pieceSet: p.id })}
                      aria-pressed={settings.pieceSet === p.id}
                      style={{
                        border: `2px solid ${settings.pieceSet === p.id ? 'var(--accent)' : 'var(--line)'}`,
                        borderRadius: 'var(--radius)',
                        padding: 8,
                        background: 'var(--panel-2)',
                        cursor: 'pointer',
                      }}
                    >
                      <div className="row" style={{ justifyContent: 'center', gap: 0 }}>
                        {['n', 'q'].map((r) => (
                          <img key={r} src={pieceUrl(p.id, r === 'n' ? 'w' : 'b', r)} alt="" style={{ width: 38, height: 38 }} />
                        ))}
                      </div>
                      <div className="tiny" style={{ marginTop: 4 }}>
                        {p.name}
                      </div>
                    </button>
                  ))}
                </div>
                <Row id="coords" title="Koordinaten anzeigen">
                  <Toggle on={settings.coords} onChange={(v) => set({ coords: v })} />
                </Row>
                <Row id="dests" title="Mögliche Züge anzeigen" sub="Punkte auf erlaubten Zielfeldern">
                  <Toggle on={settings.showDests} onChange={(v) => set({ showDests: v })} />
                </Row>
                <Row id="anim" title="Animation" sub="Geschwindigkeit der Figurenbewegung">
                  <Seg
                    value={settings.animation}
                    options={[
                      { v: 0, l: 'Aus' },
                      { v: 120, l: 'Schnell' },
                      { v: 200, l: 'Normal' },
                      { v: 350, l: 'Langsam' },
                    ]}
                    onChange={(v) => set({ animation: v })}
                  />
                </Row>
                <Row id="notation" title="Notation" sub={`Beispiel: ${formatSan('Nxf7+', settings.notation)}`}>
                  <Seg
                    value={settings.notation}
                    options={[
                      { v: 'figurine', l: '♘ Figuren' },
                      { v: 'de', l: 'Deutsch (S, L, T, D)' },
                      { v: 'san', l: 'Englisch (N, B, R, Q)' },
                    ]}
                    onChange={(v) => set({ notation: v })}
                  />
                </Row>
              </section>
            </div>
          ) : activeTab === 'training' ? (
            <div className="card">
              <h3 style={{ marginBottom: 4 }}>Training</h3>
              <Row title="Name">
                <input
                  className="input"
                  style={{ maxWidth: 220 }}
                  value={profile.name}
                  placeholder="Dein Name"
                  onChange={(e) => useStore.getState().setProfile({ name: e.target.value })}
                />
              </Row>
              <Row title="Tagesziel" sub="Erfahrungspunkte pro Tag">
                <Seg
                  value={settings.dailyGoal}
                  options={[
                    { v: 50, l: 'Locker · 50' },
                    { v: 100, l: 'Normal · 100' },
                    { v: 200, l: 'Ehrgeizig · 200' },
                    { v: 350, l: 'Intensiv · 350' },
                  ]}
                  onChange={(v) => set({ dailyGoal: v })}
                />
              </Row>
              <Row title="Töne">
                <Toggle on={settings.sound} onChange={(v) => set({ sound: v })} />
              </Row>
              <Row title="Lautstärke">
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={settings.volume}
                  onChange={(e) => set({ volume: +e.target.value })}
                  style={{ accentColor: 'var(--accent)', width: 200 }}
                />
              </Row>
              <Row title="Einstufung wiederholen" sub="Bestimmt deine Taktikwertung neu">
                <button className="btn btn-sm" onClick={() => navigate('/onboarding')}>
                  <Icon name="target" /> Einstufungstest
                </button>
              </Row>
            </div>
          ) : activeTab === 'tutor' ? (
            <div className="card">
              <h3 style={{ marginBottom: 4 }}>KI-Tutor & Lichess-Server</h3>
              <Row
                title="KI-Tutor"
                sub={
                  tutorInfo
                    ? tutorInfo.cloudConfigured
                      ? `Cloud-Tutor aktiv (${tutorInfo.model}) mit lokalem Stockfish-Fallback`
                      : 'Lokaler Stockfish-Tutor aktiv (offline, 0 €). Optional OPENAI_API_KEY in Docker setzen.'
                    : 'Lokaler Stockfish-Tutor aktiv (Browser-Modus).'
                }
              >
                <span className={`badge ${tutorInfo?.cloudConfigured ? 'green' : 'gray'}`}>
                  {tutorInfo?.cloudConfigured ? 'Cloud + Lokal' : 'Lokal'}
                </span>
              </Row>
              {lichessTokenConfigured !== null ? (
                <Row
                  title="Lichess-Token (optional)"
                  sub={lichessTokenConfigured ? 'Verschlüsselt in SQLite gespeichert (für Community-Explorer).' : 'Optionaler persönlicher Lichess-Token (AES-256-GCM in SQLite).'}
                >
                  {lichessTokenConfigured ? (
                    <button className="btn btn-sm btn-danger" onClick={() => void removeLichessToken()}>
                      Entfernen
                    </button>
                  ) : (
                    <div className="row" style={{ gap: 6 }}>
                      <input
                        className="input"
                        type="password"
                        placeholder="lip_…"
                        style={{ width: 170 }}
                        value={tokenInput}
                        onChange={(e) => setTokenInput(e.target.value)}
                      />
                      <button className="btn btn-sm" onClick={() => void saveLichessToken()} disabled={!tokenInput.trim()}>
                        Speichern
                      </button>
                    </div>
                  )}
                </Row>
              ) : (
                <p className="tiny muted" style={{ marginTop: 12 }}>
                  Lichess-Token-Verwaltung ist verfügbar, sobald der lokale Docker-Server erreichbar ist.
                </p>
              )}
            </div>
          ) : activeTab === 'sync' ? (
            <div className="card">
              <h3 style={{ marginBottom: 4 }}>Geräte-Sync & Backups</h3>
              {sync.available ? (
                <>
                  <Row
                    title="Fortschritt zwischen Geräten abgleichen"
                    sub={`Dieses Gerät: ${deviceName()} · Status: ${sync.status}${sync.last ? ` · zuletzt ${new Date(sync.last).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}` : ''}`}
                  >
                    <Toggle on={sync.enabled} onChange={setSyncEnabled} />
                  </Row>
                  <Row
                    title="Jetzt synchronisieren"
                    sub="Passiert sonst automatisch nach jeder Änderung und beim Öffnen der App. Stände verschiedener Geräte werden zusammengeführt, nichts wird überschrieben."
                  >
                    <button className="btn btn-sm" onClick={() => void syncNow(true)} disabled={!sync.enabled}>
                      <Icon name="repeat" /> Sync
                    </button>
                  </Row>
                  <Row title="Server-Backups" sub="Der Server sichert deinen Stand einmal am Tag (die letzten 7 Tage).">
                    <button className="btn btn-sm" onClick={() => void loadBackups()}>
                      <Icon name="clock" /> Anzeigen
                    </button>
                  </Row>
                  {backups && (
                    <div className="col" style={{ gap: 6, marginTop: 10 }}>
                      {backups.length === 0 && <div className="small muted">Noch keine Backups vorhanden (oder sie werden geladen …).</div>}
                      {backups.map((b) => (
                        <div key={b.file} className="line-item" style={{ cursor: 'default' }}>
                          <div className="grow">
                            <div className="small" style={{ fontWeight: 650 }}>
                              {new Date(b.updatedAt).toLocaleString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
                              {b.file.includes('vor-') && (
                                <span className="badge gold" style={{ marginLeft: 6 }}>
                                  vor Wiederherstellung
                                </span>
                              )}
                            </div>
                            <div className="tiny dim">
                              {b.device} · Wertung {b.rating} · {b.puzzles} Aufgaben · {b.games} Partien · {b.lines} Linien
                            </div>
                          </div>
                          <button className="btn btn-sm" onClick={() => setRestore(b)}>
                            Laden
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              ) : (
                <p className="small muted" style={{ marginTop: 8 }}>
                  Läuft Schachatelier über deinen eigenen Docker-Server, werden Handy und PC hier automatisch über SQLite abgeglichen. In dieser Umgebung ist kein Sync-Server erreichbar.
                </p>
              )}
            </div>
          ) : (
            <div className="card">
              <h3 style={{ marginBottom: 4 }}>Daten & Info</h3>
              <Row title="JSON-Backup exportieren" sub="Speichert deinen gesamten Fortschritt als JSON-Datei">
                <button className="btn btn-sm" onClick={exportData}>
                  <Icon name="download" /> Exportieren
                </button>
              </Row>
              {sync.available && (
                <Row title="SQLite-Datenbank sichern" sub="Lädt ein konsistentes Online-Backup vom Server herunter">
                  <a className="btn btn-sm" href="/api/backup/download" download>
                    <Icon name="download" /> SQLite-Backup
                  </a>
                </Row>
              )}
              <Row title="Backup importieren">
                <>
                  <input ref={fileRef} type="file" accept="application/json" style={{ display: 'none' }} onChange={(e) => e.target.files?.[0] && void importData(e.target.files[0])} />
                  <button className="btn btn-sm" onClick={() => fileRef.current?.click()}>
                    <Icon name="upload" /> Importieren
                  </button>
                </>
              </Row>
              <Row title="Alles zurücksetzen" sub="Löscht Wertungen, Fortschritt und Partien">
                <button className="btn btn-sm btn-danger" onClick={() => setConfirmReset(true)}>
                  <Icon name="trash" /> Zurücksetzen
                </button>
              </Row>

              <div style={{ marginTop: 18, paddingTop: 14, borderTop: '1px solid var(--line)' }}>
                <p className="tiny dim">
                  Aufgaben und Eröffnungsnamen stammen aus den offenen Datenbanken von lichess.org (CC0). Engine: Stockfish 19 (GPLv3) via stockfish.js. Brett: chessground (Lichess). Figuren: Lichess-Figurensets, Töne: Lichess.
                </p>
                <p className="tiny dim" style={{ marginTop: 10 }}>
                  Schachatelier {__VERSION__} · Stand {new Date(__BUILT_AT__).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' })}
                </p>
              </div>
            </div>
          )}
        </div>
      </div>

      {restore && (
        <Modal onClose={() => setRestore(null)}>
          <h2>Backup wiederherstellen?</h2>
          <p className="muted" style={{ margin: '10px 0 18px' }}>
            Stand vom {new Date(restore.updatedAt).toLocaleString('de-DE')} wird geladen und auf alle Geräte übertragen. Dein aktueller Stand wird vorher als eigenes Backup gesichert.
          </p>
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <button className="btn" onClick={() => setRestore(null)}>
              Abbrechen
            </button>
            <button
              className="btn btn-primary"
              onClick={() => {
                const b = restore;
                setRestore(null);
                void restoreBackup(b).then(() => {
                  toast({ icon: '✓', title: 'Backup geladen' });
                  setBackups(null);
                });
              }}
            >
              Wiederherstellen
            </button>
          </div>
        </Modal>
      )}

      {confirmReset && (
        <Modal onClose={() => setConfirmReset(false)}>
          <h2>Wirklich alles löschen?</h2>
          <p className="muted" style={{ margin: '10px 0 18px' }}>
            Dein gesamter Fortschritt geht verloren – bei aktivem Sync auch auf deinen anderen Geräten. Exportiere vorher ein Backup, wenn du unsicher bist.
          </p>
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <button className="btn" onClick={() => setConfirmReset(false)}>
              Abbrechen
            </button>
            <button
              className="btn btn-danger"
              onClick={() => {
                useStore.getState().reset();
                setConfirmReset(false);
                navigate('/', { replace: true });
              }}
            >
              Löschen
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
