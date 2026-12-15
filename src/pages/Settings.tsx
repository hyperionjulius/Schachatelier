import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type MouseEvent } from 'react';
import { syncLichess, useLichess } from '../lib/lichess';
import Icon from '../components/Icon';
import { Modal, toast } from '../components/ui';
import { snapshot, useStore } from '../lib/store';
import { goBack, navigate } from '../lib/router';
import {
  BOARD_THEMES,
  DENSITY_LABELS,
  PIECE_SETS,
  SCALE_LABELS,
  UI_FONTS,
  boardPreviewBg,
  pieceUrl,
  resolveScheme,
  subscribeSystemScheme,
  systemPrefersDark,
} from '../lib/appearance';
import { DENSITIES, UI_APPEARANCE_DEFAULTS, UI_SCALES, type RadiusId } from '../lib/types';
import { formatSan } from '../lib/chess';
import { deviceName, listBackups, restoreBackup, setSyncEnabled, syncNow, useSync, type BackupInfo } from '../lib/sync';
import { AccentPicker, AppearancePicker, Choice, PresetPicker, SettingRow, SettingsGroup, SwitchRow } from '../components/SettingsControls';

type SectionId = 'darstellung' | 'training' | 'tutor' | 'sync' | 'daten';

interface SectionMeta {
  id: SectionId;
  label: string;
  sub: string;
  icon: string;
}

const SECTIONS: SectionMeta[] = [
  { id: 'darstellung', label: 'Darstellung', sub: 'Erscheinungsbild, Design, Brett und Figuren', icon: 'grid' },
  { id: 'training', label: 'Training', sub: 'Name, Tagesziel und Töne', icon: 'target' },
  { id: 'tutor', label: 'KI-Tutor & Lichess', sub: 'Tutor-Modus und Lichess-Konto', icon: 'sparkle' },
  { id: 'sync', label: 'Sync & Backups', sub: 'Geräteabgleich und Server-Sicherungen', icon: 'repeat' },
  { id: 'daten', label: 'Daten & Info', sub: 'Export, Import und Lizenzen', icon: 'download' },
];

const SECTION_LABEL = Object.fromEntries(SECTIONS.map((s) => [s.id, s.label])) as Record<SectionId, string>;
const isSectionId = (v: string | null | undefined): v is SectionId => !!v && SECTIONS.some((s) => s.id === v);

/** Unterhalb dieser Breite zeigt das Handy Kategorienliste und Bereich als getrennte Ansichten */
const NARROW_QUERY = '(max-width: 760px)';

interface SearchItem {
  id: string;
  section: SectionId;
  /** Element-ID (ohne „opt-“), zu der nach dem Öffnen gescrollt wird */
  anchor?: string;
  title: string;
  sub: string;
  keywords: string;
}

const SEARCH_ITEMS: SearchItem[] = [
  { id: 'color-scheme', section: 'darstellung', title: 'Erscheinungsbild', sub: 'System, Hell oder Dunkel', keywords: 'hell dunkel dark mode light mode nachtmodus tagmodus system automatisch helligkeit erscheinungsbild', anchor: 'color-scheme' },
  { id: 'ui-theme', section: 'darstellung', title: 'Design', sub: 'Schachatelier, Klangraum, Nacht, Papier, Ozean oder Glut', keywords: 'theme design preset oberfläche farbschema aussehen schachatelier klangraum nacht papier ozean glut', anchor: 'ui-theme' },
  { id: 'accent', section: 'darstellung', title: 'Akzentfarbe', sub: 'Preset-Farbe, kuratierte Farben oder eigene Farbe', keywords: 'akzent akzentfarbe farbe highlight eigene farbwähler hex salbei smaragd ozean bernstein violett koralle', anchor: 'accent' },
  { id: 'font', section: 'darstellung', title: 'Schriftart', sub: 'DM Sans, Manrope, System oder Serif', keywords: 'schrift schriftart font typografie dm sans manrope serif system', anchor: 'font' },
  { id: 'scale', section: 'darstellung', title: 'Textgröße', sub: 'Schriftgröße der Oberfläche von 92 % bis 115 %', keywords: 'textgröße schriftgröße größe skalierung zoom lesbarkeit groß klein prozent', anchor: 'scale' },
  { id: 'density', section: 'darstellung', title: 'Dichte', sub: 'Abstände: Kompakt, Standard oder Luftig', keywords: 'dichte abstände kompakt luftig padding platz layout', anchor: 'density' },
  { id: 'radius', section: 'darstellung', title: 'Eckenradius', sub: 'Ecken von Karten und Knöpfen', keywords: 'eckenradius ecken rund abgerundet scharf weich radius', anchor: 'radius' },
  { id: 'motion', section: 'darstellung', title: 'Reduzierte Bewegung', sub: 'Übergänge und Figurenanimation abschalten', keywords: 'reduzierte bewegung animation übergänge barrierefreiheit motion ruhig', anchor: 'motion' },
  { id: 'appearance-reset', section: 'darstellung', title: 'Darstellung zurücksetzen', sub: 'Erscheinungsbild, Design, Akzent, Schrift und Layout auf Standard', keywords: 'standard wiederherstellen zurücksetzen darstellung default', anchor: 'appearance-reset' },
  { id: 'board', section: 'darstellung', title: 'Brett', sub: 'Farbschema des Schachbretts', keywords: 'brett schachbrett theme farbe holz grün', anchor: 'board' },
  { id: 'pieces', section: 'darstellung', title: 'Figuren', sub: 'Figurenset für Brett und Vorschau', keywords: 'figuren steine set staunton cburnett', anchor: 'pieces' },
  { id: 'coords', section: 'darstellung', title: 'Koordinaten anzeigen', sub: 'Linien a–h und Reihen 1–8 am Brettrand', keywords: 'koordinaten felder buchstaben zahlen', anchor: 'coords' },
  { id: 'dests', section: 'darstellung', title: 'Mögliche Züge anzeigen', sub: 'Punkte auf erlaubten Zielfeldern', keywords: 'mögliche züge punkte hilfe zielfelder', anchor: 'dests' },
  { id: 'anim', section: 'darstellung', title: 'Animation', sub: 'Geschwindigkeit der Figurenbewegung', keywords: 'animation geschwindigkeit schnell langsam aus figuren', anchor: 'anim' },
  { id: 'notation', section: 'darstellung', title: 'Notation', sub: 'Figurensymbole, Deutsch oder Englisch', keywords: 'notation san deutsch englisch figuren', anchor: 'notation' },
  { id: 'name', section: 'training', title: 'Name', sub: 'Anzeigename auf Startseite und am Brett', keywords: 'name profil spieler', anchor: 'name' },
  { id: 'goal', section: 'training', title: 'Tagesziel', sub: 'Erfahrungspunkte pro Tag', keywords: 'tagesziel xp ziel locker normal ehrgeizig intensiv', anchor: 'goal' },
  { id: 'sound', section: 'training', title: 'Töne', sub: 'Zug- und Hinweistöne aktivieren', keywords: 'töne sound audio ton', anchor: 'sound' },
  { id: 'volume', section: 'training', title: 'Lautstärke', sub: 'Lautstärke der App-Töne', keywords: 'lautstärke volume audio', anchor: 'volume' },
  { id: 'onboarding', section: 'training', title: 'Einstufung wiederholen', sub: 'Bestimmt deine Taktikwertung neu', keywords: 'einstufung test onboarding taktikwertung elo', anchor: 'onboarding' },
  { id: 'tutor-status', section: 'tutor', title: 'KI-Tutor', sub: 'Cloud-Tutor oder lokaler Stockfish-Tutor', keywords: 'ki tutor stockfish openai cloud lokal', anchor: 'tutor-status' },
  { id: 'lichess-token', section: 'tutor', title: 'Lichess-Konto', sub: 'Lichess verbinden (Anmeldung oder Token, AES-256-GCM)', keywords: 'lichess token api explorer verschlüsselt verbinden konto oauth', anchor: 'lichess' },
  { id: 'sync-toggle', section: 'sync', title: 'Geräte-Sync', sub: 'Fortschritt zwischen Geräten abgleichen', keywords: 'sync synchronisieren geräte handy pc sqlite', anchor: 'sync-toggle' },
  { id: 'sync-now', section: 'sync', title: 'Jetzt synchronisieren', sub: 'Sofortigen Abgleich mit dem Server auslösen', keywords: 'jetzt synchronisieren sync abgleich', anchor: 'sync-now' },
  { id: 'server-backups', section: 'sync', title: 'Server-Backups', sub: 'Tägliche Sicherungen der letzten 7 Tage wiederherstellen', keywords: 'server backups sicherung wiederherstellen', anchor: 'server-backups' },
  { id: 'json-export', section: 'daten', title: 'JSON-Backup exportieren', sub: 'Speichert deinen gesamten Fortschritt als JSON-Datei', keywords: 'json backup exportieren export speichern', anchor: 'json-export' },
  { id: 'sqlite-backup', section: 'daten', title: 'SQLite-Datenbank sichern', sub: 'Konsistentes Online-Backup vom Server herunterladen', keywords: 'sqlite datenbank backup download', anchor: 'sqlite-backup' },
  { id: 'json-import', section: 'daten', title: 'Backup importieren', sub: 'Gespeicherte JSON-Sicherungsdatei laden', keywords: 'backup importieren import laden json', anchor: 'json-import' },
  { id: 'reset', section: 'daten', title: 'Alles zurücksetzen', sub: 'Löscht Wertungen, Fortschritt und Partien', keywords: 'zurücksetzen löschen reset daten', anchor: 'reset' },
  { id: 'info', section: 'daten', title: 'Lizenzen & Build-Stand', sub: 'Lichess, Stockfish 19, Version und Build-Zeitpunkt', keywords: 'lizenzen info version build stockfish lichess', anchor: 'info' },
];

const RADIUS_OPTIONS: readonly (readonly [RadiusId, string])[] = [
  ['sharp', 'Scharf'],
  ['atelier', 'Atelier'],
  ['soft', 'Weich'],
];

const isNarrow = () => typeof window !== 'undefined' && !!window.matchMedia?.(NARROW_QUERY).matches;

export default function Settings({ section, returnUrl, returnLabel }: { section?: string | null; returnUrl?: string | null; returnLabel?: string }) {
  const settings = useStore((s) => s.settings);
  const profile = useStore((s) => s.profile);
  const set = useStore((s) => s.setSettings);
  const activeSection: SectionId = isSectionId(section) ? section : 'darstellung';
  const view = isSectionId(section) ? 'detail' : 'list';
  const [search, setSearch] = useState('');
  const focusRef = useRef<string | null>(null);
  const pushedFromList = useRef(false);
  const prefersDark = useSyncExternalStore(subscribeSystemScheme, systemPrefersDark, () => true);
  const scheme = resolveScheme(settings.colorScheme, prefersDark);
  const [confirmReset, setConfirmReset] = useState(false);
  const sync = useSync();
  const fileRef = useRef<HTMLInputElement>(null);
  const [backups, setBackups] = useState<BackupInfo[] | null>(null);
  const [restore, setRestore] = useState<BackupInfo | null>(null);
  const [tutorInfo, setTutorInfo] = useState<{ cloudConfigured: boolean; model: string } | null>(null);
  const lichessPhase = useLichess((x) => x.phase);
  const lichessAccount = useLichess((x) => x.account);
  const lichessValid = useLichess((x) => x.valid);

  useEffect(() => {
    fetch('/api/tutor/status')
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { cloudConfigured?: boolean; model?: string } | null) => {
        if (d && typeof d.cloudConfigured === 'boolean') setTutorInfo({ cloudConfigured: d.cloudConfigured, model: d.model ?? 'gpt-4o-mini' });
      })
      .catch(() => {});
    void syncLichess(true);
  }, []);

  // Nach einem Suchtreffer direkt zur Option springen
  const query = search.trim().toLowerCase();
  useEffect(() => {
    const id = focusRef.current;
    if (!id || query) return;
    focusRef.current = null;
    const reduced = document.documentElement.dataset.reducedMotion === 'true';
    document.getElementById(`opt-${id}`)?.scrollIntoView?.({ block: 'center', behavior: reduced ? 'auto' : 'smooth' });
  }, [query, activeSection]);

  /** Bereich öffnen: Handy legt die Ansicht auf den Verlauf (Zurück führt zur Liste), Desktop ersetzt nur die Adresse */
  const openSection = (id: SectionId) => {
    setSearch('');
    if (view === 'detail' && id === activeSection) return;
    const narrow = isNarrow();
    pushedFromList.current = narrow && view === 'list';
    navigate(`/einstellungen/${id}`, { replace: !narrow || view === 'detail', keepScroll: !narrow });
  };

  const backToList = () => {
    if (pushedFromList.current) goBack('/einstellungen');
    else navigate('/einstellungen', { replace: true });
    pushedFromList.current = false;
  };

  const openItem = (item: SearchItem) => {
    focusRef.current = item.anchor ?? null;
    openSection(item.section);
  };

  const sectionLink = (id: SectionId) => ({
    href: `/einstellungen/${id}`,
    onClick: (e: MouseEvent) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
      e.preventDefault();
      openSection(id);
    },
  });

  const isDefaultAppearance = (Object.keys(UI_APPEARANCE_DEFAULTS) as (keyof typeof UI_APPEARANCE_DEFAULTS)[]).every((k) => settings[k] === UI_APPEARANCE_DEFAULTS[k]);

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
      const hay = `${item.title} ${item.sub} ${item.keywords} ${SECTION_LABEL[item.section]}`.toLowerCase();
      return hay.includes(query);
    });
  }, [query]);

  const meta = SECTIONS.find((s) => s.id === activeSection) ?? SECTIONS[0];

  const darstellung = (
    <>
      <SettingsGroup title="Farbe & Design" hint="Hell, Dunkel oder automatisch wie dein Gerät – kombiniert mit einem Design und einer Akzentfarbe.">
        <AppearancePicker settings={settings} onChange={(colorScheme) => set({ colorScheme })} />
        <PresetPicker settings={settings} scheme={scheme} onChange={(uiTheme) => set({ uiTheme })} />
        <AccentPicker
          settings={settings}
          scheme={scheme}
          onAccent={(accent) => set({ accent, customAccent: null })}
          onCustom={(customAccent) => set({ customAccent })}
        />
      </SettingsGroup>

      <SettingsGroup title="Typografie & Layout">
        <Choice
          id="font"
          label="Schriftart"
          hint={UI_FONTS.find((f) => f.id === settings.uiFont)?.sample}
          value={settings.uiFont}
          options={UI_FONTS.map((f) => [f.id, <span key={f.id} style={{ fontFamily: f.font }}>{f.name}</span>, f.name] as const)}
          onChange={(uiFont) => set({ uiFont })}
        />
        <Choice
          id="scale"
          label="Textgröße"
          hint={`${settings.uiScale} % · ${SCALE_LABELS[settings.uiScale]}`}
          value={settings.uiScale}
          options={UI_SCALES.map((v) => [v, `${v} %`, SCALE_LABELS[v]] as const)}
          onChange={(uiScale) => set({ uiScale })}
        />
        <Choice id="density" label="Dichte" hint="Abstände von Seiten, Karten und Listen" value={settings.density} options={DENSITIES.map((v) => [v, DENSITY_LABELS[v]] as const)} onChange={(density) => set({ density })} />
        <Choice id="radius" label="Eckenradius" hint="Rundung von Karten, Knöpfen und Feldern" value={settings.radius} options={RADIUS_OPTIONS} onChange={(radius) => set({ radius })} />
        <SwitchRow id="motion" label="Reduzierte Bewegung" hint="Schaltet Übergänge und die Figurenbewegung am Brett ab" on={settings.reducedMotion} onChange={(reducedMotion) => set({ reducedMotion })} />
        <SettingRow id="appearance-reset" label="Standard wiederherstellen" hint="Erscheinungsbild, Design, Akzent, Schrift und Layout">
          <button
            type="button"
            className="btn btn-sm"
            disabled={isDefaultAppearance}
            onClick={() => {
              set({ ...UI_APPEARANCE_DEFAULTS });
              toast({ icon: '✓', title: 'Darstellung auf Standard zurückgesetzt' });
            }}
          >
            <Icon name="repeat" size={15} /> Zurücksetzen
          </button>
        </SettingRow>
      </SettingsGroup>

      <SettingsGroup title="Schachbrett & Figuren">
        <fieldset className="visual-choice" id="opt-board">
          <legend className="setting-label">Brett</legend>
          <div className="visual-options board-options">
            {BOARD_THEMES.map((t) => (
              <label key={t.id} className="visual-option">
                <input type="radio" name="board-theme" checked={settings.boardTheme === t.id} onChange={() => set({ boardTheme: t.id })} />
                <span className="visual-frame board-swatch" style={{ backgroundImage: boardPreviewBg(t.id) }} />
                <span className="visual-label">{t.name}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset className="visual-choice" id="opt-pieces">
          <legend className="setting-label">Figuren</legend>
          <div className="visual-options board-options">
            {PIECE_SETS.map((p) => (
              <label key={p.id} className="visual-option">
                <input type="radio" name="piece-set" checked={settings.pieceSet === p.id} onChange={() => set({ pieceSet: p.id })} />
                <span className="visual-frame piece-swatch">
                  {(['n', 'q'] as const).map((r) => (
                    <img key={r} src={pieceUrl(p.id, r === 'n' ? 'w' : 'b', r)} alt="" />
                  ))}
                </span>
                <span className="visual-label">{p.name}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <SwitchRow id="coords" label="Koordinaten anzeigen" hint="Linien a–h und Reihen 1–8 am Brettrand" on={settings.coords} onChange={(coords) => set({ coords })} />
        <SwitchRow id="dests" label="Mögliche Züge anzeigen" hint="Punkte auf erlaubten Zielfeldern" on={settings.showDests} onChange={(showDests) => set({ showDests })} />
        <Choice
          id="anim"
          label="Animation"
          hint={settings.reducedMotion ? 'Reduzierte Bewegung ist an – Figuren springen ohne Animation.' : 'Geschwindigkeit der Figurenbewegung'}
          value={settings.animation}
          options={[[0, 'Aus'], [120, 'Schnell'], [200, 'Normal'], [350, 'Langsam']] as const}
          onChange={(animation) => set({ animation })}
        />
        <Choice
          id="notation"
          label="Notation"
          hint={`Beispiel: ${formatSan('Nxf7+', settings.notation)}`}
          value={settings.notation}
          options={[['figurine', '♘ Figuren'], ['de', 'Deutsch'], ['san', 'Englisch']] as const}
          onChange={(notation) => set({ notation })}
        />
      </SettingsGroup>
    </>
  );

  const training = (
    <SettingsGroup title="Training">
      <SettingRow id="name" label={<label htmlFor="settings-name">Name</label>} hint="Anzeigename auf Startseite und am Brett">
        <input
          id="settings-name"
          className="input"
          value={profile.name}
          placeholder="Dein Name"
          onChange={(e) => useStore.getState().setProfile({ name: e.target.value })}
        />
      </SettingRow>
      <Choice
        id="goal"
        label="Tagesziel"
        hint="Erfahrungspunkte pro Tag"
        value={settings.dailyGoal}
        options={[[50, '50', 'Locker'], [100, '100', 'Normal'], [200, '200', 'Ehrgeizig'], [350, '350', 'Intensiv']] as const}
        onChange={(dailyGoal) => set({ dailyGoal })}
      />
      <SwitchRow id="sound" label="Töne" hint="Zug- und Hinweistöne" on={settings.sound} onChange={(sound) => set({ sound })} />
      <SettingRow id="volume" label={<label htmlFor="settings-volume">Lautstärke</label>} hint={`${Math.round(settings.volume * 100)} %`}>
        <input id="settings-volume" className="native-range" type="range" min={0} max={1} step={0.05} value={settings.volume} onChange={(e) => set({ volume: +e.target.value })} />
      </SettingRow>
      <SettingRow id="onboarding" label="Einstufung wiederholen" hint="Bestimmt deine Taktikwertung neu">
        <button type="button" className="btn btn-sm" onClick={() => navigate('/onboarding')}>
          <Icon name="target" /> Einstufungstest
        </button>
      </SettingRow>
    </SettingsGroup>
  );

  const tutor = (
    <SettingsGroup title="KI-Tutor & Lichess-Server">
      <SettingRow
        id="tutor-status"
        label="KI-Tutor"
        hint={
          tutorInfo
            ? tutorInfo.cloudConfigured
              ? `Cloud-Tutor aktiv (${tutorInfo.model}) mit lokalem Stockfish-Fallback`
              : 'Lokaler Stockfish-Tutor aktiv (offline, 0 €). Optional OPENAI_API_KEY in Docker setzen.'
            : 'Lokaler Stockfish-Tutor aktiv (Browser-Modus).'
        }
      >
        <span className={`badge ${tutorInfo?.cloudConfigured ? 'green' : 'gray'}`}>{tutorInfo?.cloudConfigured ? 'Cloud + Lokal' : 'Lokal'}</span>
      </SettingRow>
      <SettingRow
        id="lichess"
        label="Lichess"
        hint={
          lichessPhase === 'offline'
            ? 'Die Lichess-Verbindung läuft über den Schachatelier-Server (Docker) – der ist gerade nicht erreichbar.'
            : lichessPhase === 'on' && lichessAccount && lichessValid !== false
              ? `Verbunden als ${lichessAccount.username}. Zugang verschlüsselt (AES-256-GCM) auf dem Server gespeichert.`
              : 'Nicht verbunden. Verbinde dein Konto, um echte Partien zu spielen, Wertungen zu sehen und gewertete Aufgaben zu lösen.'
        }
      >
        <button type="button" className="btn btn-sm" onClick={() => navigate('/lichess')} disabled={lichessPhase === 'offline'}>
          <Icon name="globe" /> {lichessPhase === 'on' && lichessValid !== false ? 'Lichess-Bereich' : 'Verbinden'}
        </button>
      </SettingRow>
    </SettingsGroup>
  );

  const syncSection = (
    <SettingsGroup title="Geräte-Sync & Backups">
      {sync.available ? (
        <>
          <SwitchRow
            id="sync-toggle"
            label="Fortschritt zwischen Geräten abgleichen"
            hint={`Dieses Gerät: ${deviceName()} · Status: ${sync.status}${sync.last ? ` · zuletzt ${new Date(sync.last).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}` : ''}`}
            on={sync.enabled}
            onChange={setSyncEnabled}
          />
          <SettingRow
            id="sync-now"
            label="Jetzt synchronisieren"
            hint="Passiert sonst automatisch nach jeder Änderung und beim Öffnen der App. Stände verschiedener Geräte werden zusammengeführt, nichts wird überschrieben."
          >
            <button type="button" className="btn btn-sm" onClick={() => void syncNow(true)} disabled={!sync.enabled}>
              <Icon name="repeat" /> Sync
            </button>
          </SettingRow>
          <SettingRow id="server-backups" label="Server-Backups" hint="Der Server sichert deinen Stand einmal am Tag (die letzten 7 Tage).">
            <button type="button" className="btn btn-sm" onClick={() => void loadBackups()}>
              <Icon name="clock" /> Anzeigen
            </button>
          </SettingRow>
          {backups && (
            <div className="settings-list">
              {backups.length === 0 && <div className="setting-hint">Noch keine Backups vorhanden (oder sie werden geladen …).</div>}
              {backups.map((b) => (
                <div key={b.file} className="setting-row">
                  <div className="setting-text">
                    <div className="setting-label">
                      {new Date(b.updatedAt).toLocaleString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
                      {b.file.includes('vor-') && <span className="badge gold settings-badge">vor Wiederherstellung</span>}
                    </div>
                    <div className="setting-hint">
                      {b.device} · Wertung {b.rating} · {b.puzzles} Aufgaben · {b.games} Partien · {b.lines} Linien
                    </div>
                  </div>
                  <div className="setting-control">
                    <button type="button" className="btn btn-sm" onClick={() => setRestore(b)}>
                      Laden
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      ) : (
        <SettingRow
          id="sync-toggle"
          label="Kein Sync-Server erreichbar"
          hint="Läuft Schachatelier über deinen eigenen Docker-Server, werden Handy und PC hier automatisch über SQLite abgeglichen."
        />
      )}
    </SettingsGroup>
  );

  const daten = (
    <>
      <SettingsGroup title="Daten">
        <SettingRow id="json-export" label="JSON-Backup exportieren" hint="Speichert deinen gesamten Fortschritt als JSON-Datei">
          <button type="button" className="btn btn-sm" onClick={exportData}>
            <Icon name="download" /> Exportieren
          </button>
        </SettingRow>
        {sync.available && (
          <SettingRow id="sqlite-backup" label="SQLite-Datenbank sichern" hint="Lädt ein konsistentes Online-Backup vom Server herunter">
            <a className="btn btn-sm" href="/api/backup/download" download>
              <Icon name="download" /> SQLite-Backup
            </a>
          </SettingRow>
        )}
        <SettingRow id="json-import" label="Backup importieren" hint="Gespeicherte JSON-Sicherungsdatei laden">
          <input ref={fileRef} type="file" accept="application/json" hidden onChange={(e) => e.target.files?.[0] && void importData(e.target.files[0])} />
          <button type="button" className="btn btn-sm" onClick={() => fileRef.current?.click()}>
            <Icon name="upload" /> Importieren
          </button>
        </SettingRow>
        <SettingRow id="reset" label="Alles zurücksetzen" hint="Löscht Wertungen, Fortschritt und Partien">
          <button type="button" className="btn btn-sm btn-danger" onClick={() => setConfirmReset(true)}>
            <Icon name="trash" /> Zurücksetzen
          </button>
        </SettingRow>
      </SettingsGroup>
      <SettingsGroup id="info" title="Info">
        <p className="settings-note">
          Aufgaben und Eröffnungsnamen stammen aus den offenen Datenbanken von lichess.org (CC0). Engine: Stockfish 19 (GPLv3) via stockfish.js. Brett: chessground (Lichess). Figuren: Lichess-Figurensets, Töne: Lichess.
        </p>
        <p className="settings-note">
          Schachatelier {__VERSION__} · Stand {new Date(__BUILT_AT__).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' })}
        </p>
      </SettingsGroup>
    </>
  );

  const content = { darstellung, training, tutor, sync: syncSection, daten }[activeSection];

  return (
    <div className="page settings-page" data-view={query ? 'search' : view}>
      <div className="page-header settings-header">
        <div>
          <h1>Einstellungen</h1>
          <p>Deine Daten bleiben in deinem Browser und auf deinem eigenen Server.</p>
        </div>
        <button type="button" className={`btn ${returnUrl ? '' : 'settings-return-plain'}`} onClick={() => (returnUrl ? navigate(returnUrl) : goBack('/'))}>
          <Icon name="left" size={16} />
          {returnUrl && returnLabel ? `Zurück zu ${returnLabel}` : 'Zurück'}
        </button>
      </div>

      <div className="settings-shell">
        <aside className="settings-rail">
          <input
            type="search"
            className="input settings-search"
            placeholder="Einstellung suchen …"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Einstellung suchen"
          />
          <nav className="settings-nav" aria-label="Einstellungsbereiche">
            {SECTIONS.map((s) => {
              const active = !query && activeSection === s.id;
              return (
                <a key={s.id} {...sectionLink(s.id)} className={`settings-nav-item ${active ? 'active' : ''}`} aria-current={active ? 'page' : undefined}>
                  <span className="settings-nav-icon">
                    <Icon name={s.icon} size={18} />
                  </span>
                  <span className="settings-nav-text">
                    <span className="settings-nav-title">{s.label}</span>
                    <span className="settings-nav-sub">{s.sub}</span>
                  </span>
                  <Icon name="right" size={16} className="settings-nav-chevron" />
                </a>
              );
            })}
          </nav>
        </aside>

        <div className="settings-content">
          {query ? (
            <SettingsGroup title={`${matches.length} Treffer`}>
              {matches.length === 0 ? (
                <p className="settings-note">Keine passenden Einstellungen für „{search.trim()}“ gefunden.</p>
              ) : (
                matches.map((item) => (
                  <button key={item.id} type="button" className="settings-result" onClick={() => openItem(item)}>
                    <span className="setting-text">
                      <span className="setting-label">{item.title}</span>
                      <span className="setting-hint">
                        {SECTION_LABEL[item.section]} · {item.sub}
                      </span>
                    </span>
                    <Icon name="right" size={16} />
                  </button>
                ))
              )}
            </SettingsGroup>
          ) : (
            <>
              <button type="button" className="settings-back" onClick={backToList}>
                <Icon name="left" size={18} /> Alle Einstellungen
              </button>
              <div className="settings-section-title">
                <h2>{meta.label}</h2>
                <p>{meta.sub}</p>
              </div>
              <div className="settings-stack">{content}</div>
            </>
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
