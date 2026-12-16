import { useEffect, useId, useRef, useState } from 'react';
import {
  AppearanceSettings,
  Button,
  Dialog,
  Icon,
  Seg,
  SettingRow,
  SettingsGroup,
  SettingsLayout,
  IconButton,
  Switch,
  toast,
  type SettingsSection,
} from '../design/react/index.ts';
import { appearanceStore } from '../app/appearance.ts';
import { closeSettings, leaveSettings, selectSettingsSection } from '../app/settingsNavigation';
import { BOARD_THEMES, PIECE_SETS, boardPreviewBg, pieceUrl } from '../lib/appearance';
import { formatSan, type Notation } from '../lib/chess';
import { useLichess } from '../lib/lichess';
import { snapshot, useStore } from '../lib/store';
import { deviceName, listBackups, restoreBackup, setSyncEnabled, syncNow, useSync, type BackupInfo } from '../lib/sync';

const SETTINGS_SECTIONS: readonly SettingsSection[] = [
  {
    id: 'darstellung',
    label: 'Darstellung',
    description: 'Farbschema, Akzentfarbe, Schrift und Bewegung',
    icon: 'palette',
    keywords: [
      'Farben',
      'Farbschema',
      'Theme',
      'Hell',
      'Dunkel',
      'Erscheinungsbild',
      'Akzentfarbe',
      'Schrift',
      'Textgröße',
      'Dichte',
      'Ecken',
      'Bewegung',
    ],
  },
  {
    id: 'schachbrett',
    label: 'Schachbrett',
    description: 'Brettfarben, Figurenset, Koordinaten und Notation',
    icon: 'grid',
    keywords: [
      'Brett',
      'Brettfarben',
      'Figuren',
      'Figurenset',
      'Koordinaten',
      'Mögliche Züge',
      'Animation',
      'Notation',
      'SAN',
    ],
  },
  {
    id: 'training',
    label: 'Training',
    description: 'Name, Tagesziel, Töne und Einstufungstest',
    icon: 'target',
    keywords: ['Name', 'Profil', 'Tagesziel', 'XP', 'Töne', 'Sound', 'Lautstärke', 'Einstufung', 'Onboarding'],
  },
  {
    id: 'ki-tutor',
    label: 'KI-Tutor',
    description: 'Cloud-Tutor und lokaler Stockfish-Tutor',
    icon: 'sparkle',
    keywords: ['KI', 'Tutor', 'Stockfish', 'Cloud', 'OpenAI', 'Lokal'],
  },
  {
    id: 'lichess',
    label: 'Lichess',
    description: 'Kontoverbindung und Aufgaben-Wertung',
    icon: 'globe',
    keywords: ['Lichess', 'Konto', 'OAuth', 'Token', 'Aufgaben', 'Wertung'],
  },
  {
    id: 'sync',
    label: 'Sync & Daten',
    description: 'Geräte-Sync, Backups, Import und Zurücksetzen',
    icon: 'repeat',
    keywords: ['Sync', 'Synchronisieren', 'Backup', 'Sicherung', 'Export', 'Import', 'JSON', 'SQLite', 'Zurücksetzen', 'Löschen'],
  },
  {
    id: 'hilfe',
    label: 'Hilfe & Info',
    description: 'Tastenkürzel, Version und Lizenzen',
    icon: 'info',
    keywords: ['Hilfe', 'Info', 'Version', 'Build', 'Tastenkürzel', 'Lizenzen', 'Stockfish', 'Lichess'],
  },
];

export default function Settings({ sectionId }: { sectionId?: string }) {
  const section = SETTINGS_SECTIONS.find((entry) => entry.id === sectionId);
  const id = section?.id ?? SETTINGS_SECTIONS[0].id;
  const content = useRef<HTMLDivElement>(null);
  const timedGame = useLichess((s) => s.live.lock);
  const settings = useStore((s) => s.settings);
  const profile = useStore((s) => s.profile);
  const set = useStore((s) => s.setSettings);
  const sync = useSync();
  const lichessPhase = useLichess((x) => x.phase);
  const lichessAccount = useLichess((x) => x.account);
  const lichessValid = useLichess((x) => x.valid);

  const [confirmReset, setConfirmReset] = useState(false);
  const [backups, setBackups] = useState<BackupInfo[] | null>(null);
  const [restore, setRestore] = useState<BackupInfo | null>(null);
  const [tutorInfo, setTutorInfo] = useState<{ cloudConfigured: boolean; model: string } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const coordsId = useId();
  const destsId = useId();
  const nameId = useId();
  const soundId = useId();
  const volumeId = useId();
  const lichessPuzzlesId = useId();
  const syncToggleId = useId();

  useEffect(() => {
    fetch('/api/tutor/status')
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { cloudConfigured?: boolean; model?: string } | null) => {
        if (d && typeof d.cloudConfigured === 'boolean') {
          setTutorInfo({ cloudConfigured: d.cloudConfigured, model: d.model ?? 'gpt-4o-mini' });
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    // Tastenkürzel des sichtbaren, aber inaktiven Bretts nicht auslösen.
    const isolate = (event: KeyboardEvent) => event.stopPropagation();
    document.addEventListener('keydown', isolate);
    return () => document.removeEventListener('keydown', isolate);
  }, []);

  useEffect(() => {
    const body = content.current?.parentElement;
    if (body) body.scrollTop = 0;
    if (window.matchMedia?.('(max-width: 1023.98px), (hover: none)').matches) {
      content.current?.closest<HTMLElement>('.dialog')?.focus({ preventScroll: true });
    }
  }, [sectionId]);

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
      toast({ icon: 'checkCircle', title: 'Daten importiert' });
    } catch {
      toast({
        icon: 'alert',
        tone: 'danger',
        title: 'Import fehlgeschlagen',
        text: 'Die Datei ist kein gültiges Schachatelier-Backup.',
      });
    }
  };

  return (
    <>
      <Dialog
        open
        className="sa-settings-dialog"
        width={980}
        onClose={() => {
          if (!restore && !confirmReset) closeSettings();
        }}
        title={
          <>
            {section && (
              <span className="only-mobile">
                <IconButton icon="left" label="Alle Einstellungen" size="sm" onClick={() => selectSettingsSection('')} />
                {section.label}
              </span>
            )}
            <span className={section ? 'only-desktop' : undefined}>Einstellungen</span>
            {timedGame && <span className="sa-settings-clock"><Icon name="clock" size={16} /> Uhr läuft</span>}
          </>
        }
      >
        <div
          ref={content}
          onClickCapture={(event) => {
            if (event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
            const link = (event.target as Element).closest<HTMLAnchorElement>('.settings-nav a');
            if (!link) return;
            event.preventDefault();
            selectSettingsSection(link.pathname.split('/').pop() ?? '');
          }}
        >
          <SettingsLayout sections={SETTINGS_SECTIONS} active={section?.id} fallback={id}>
            {id === 'darstellung' ? <AppearanceSettings store={appearanceStore} /> : null}

            {id === 'schachbrett' ? (
              <>
                <h2>Schachbrett</h2>
                <p className="settings-intro">Brettfarben, Figurensets und Hilfen direkt am Brett.</p>

                <SettingsGroup title="Brett und Figuren">
                  <SettingRow
                    label="Brettfarben"
                    description="Unabhängig vom Farbschema der Oberfläche."
                    stacked
                    control={
                      <div className="sa-board-grid">
                        {BOARD_THEMES.map((t) => {
                          const active = settings.boardTheme === t.id;
                          return (
                            <button
                              key={t.id}
                              type="button"
                              className={`sa-board-tile ${active ? 'is-active' : ''}`}
                              aria-pressed={active}
                              onClick={() => set({ boardTheme: t.id })}
                            >
                              <span
                                className="sa-board-swatch"
                                style={{ backgroundImage: boardPreviewBg(t.id) }}
                                aria-hidden="true"
                              />
                              <span className="sa-board-tile-label">{t.name}</span>
                            </button>
                          );
                        })}
                      </div>
                    }
                  />

                  <SettingRow
                    label="Figurenset"
                    description="Stil der Figuren auf Brett und Vorschauen."
                    stacked
                    control={
                      <div className="sa-board-grid">
                        {PIECE_SETS.map((p) => {
                          const active = settings.pieceSet === p.id;
                          return (
                            <button
                              key={p.id}
                              type="button"
                              className={`sa-board-tile ${active ? 'is-active' : ''}`}
                              aria-pressed={active}
                              onClick={() => set({ pieceSet: p.id })}
                            >
                              <span className="sa-piece-preview" aria-hidden="true">
                                <img src={pieceUrl(p.id, 'w', 'n')} alt="" />
                                <img src={pieceUrl(p.id, 'b', 'q')} alt="" />
                              </span>
                              <span className="sa-board-tile-label">{p.name}</span>
                            </button>
                          );
                        })}
                      </div>
                    }
                  />
                </SettingsGroup>

                <SettingsGroup title="Hilfen und Anzeige">
                  <SettingRow
                    label="Koordinaten anzeigen"
                    description="Linien a–h und Reihen 1–8 am Brettrand."
                    htmlFor={coordsId}
                    control={
                      <Switch id={coordsId} checked={settings.coords} onChange={(v) => set({ coords: v })} />
                    }
                  />
                  <SettingRow
                    label="Mögliche Züge anzeigen"
                    description="Markiert erlaubte Zielfelder beim Auswählen einer Figur."
                    htmlFor={destsId}
                    control={
                      <Switch id={destsId} checked={settings.showDests} onChange={(v) => set({ showDests: v })} />
                    }
                  />
                  <SettingRow
                    label="Animation"
                    description="Geschwindigkeit der Figurenbewegung."
                    wrap
                    control={
                      <Seg
                        label="Animation"
                        value={String(settings.animation)}
                        options={[
                          { value: '0', label: 'Aus' },
                          { value: '120', label: 'Schnell' },
                          { value: '200', label: 'Normal' },
                          { value: '350', label: 'Langsam' },
                        ]}
                        onChange={(v) => set({ animation: Number(v) })}
                      />
                    }
                  />
                  <SettingRow
                    label="Notation"
                    description={`Beispiel: ${formatSan('Nxf7+', settings.notation)}`}
                    wrap
                    control={
                      <Seg<Notation>
                        label="Notation"
                        value={settings.notation}
                        options={[
                          { value: 'figurine', label: '♘ Figuren' },
                          { value: 'de', label: 'Deutsch (S, L, T, D)' },
                          { value: 'san', label: 'Englisch (N, B, R, Q)' },
                        ]}
                        onChange={(v) => set({ notation: v })}
                      />
                    }
                  />
                </SettingsGroup>
              </>
            ) : null}

            {id === 'training' ? (
              <>
                <h2>Training</h2>
                <p className="settings-intro">Profil, tägliches Trainingsziel und Töne.</p>

                <SettingsGroup title="Profil und Ziel">
                  <SettingRow
                    label="Name"
                    description="Anzeigename auf der Startseite und am Brett."
                    htmlFor={nameId}
                    wrap
                    control={
                      <input
                        id={nameId}
                        className="input sa-setting-input"
                        value={profile.name}
                        placeholder="Dein Name"
                        onChange={(e) => useStore.getState().setProfile({ name: e.target.value })}
                      />
                    }
                  />
                  <SettingRow
                    label="Tagesziel"
                    description="Erfahrungspunkte pro Tag."
                    wrap
                    control={
                      <Seg
                        label="Tagesziel"
                        value={String(settings.dailyGoal)}
                        options={[
                          { value: '50', label: '50 XP' },
                          { value: '100', label: '100 XP' },
                          { value: '200', label: '200 XP' },
                          { value: '350', label: '350 XP' },
                        ]}
                        onChange={(v) => set({ dailyGoal: Number(v) })}
                      />
                    }
                  />
                  <SettingRow
                    label="Einstufung wiederholen"
                    description="Bestimmt deine Taktikwertung in 10 Aufgaben neu."
                    control={
                      <Button size="sm" icon="target" onClick={() => leaveSettings('/onboarding')}>
                        Einstufungstest
                      </Button>
                    }
                  />
                </SettingsGroup>

                <SettingsGroup title="Ton">
                  <SettingRow
                    label="Töne"
                    description="Zug-, Schlag- und Hinweistöne aktivieren."
                    htmlFor={soundId}
                    control={
                      <Switch id={soundId} checked={settings.sound} onChange={(v) => set({ sound: v })} />
                    }
                  />
                  <SettingRow
                    label="Lautstärke"
                    description={`${Math.round(settings.volume * 100)} %`}
                    htmlFor={volumeId}
                    control={
                      <input
                        id={volumeId}
                        type="range"
                        className="sa-range"
                        min={0}
                        max={1}
                        step={0.05}
                        value={settings.volume}
                        disabled={!settings.sound}
                        onChange={(e) => set({ volume: Number(e.target.value) })}
                      />
                    }
                  />
                </SettingsGroup>
              </>
            ) : null}

            {id === 'ki-tutor' ? (
              <>
                <h2>KI-Tutor</h2>
                <p className="settings-intro">Erklärungen zu Zügen, Plänen und Varianten – lokal oder per Cloud-Modell.</p>

                <SettingsGroup title="Status">
                  <SettingRow
                    label="Aktiver Tutor"
                    description={
                      tutorInfo
                        ? tutorInfo.cloudConfigured
                          ? `Cloud-Tutor aktiv (${tutorInfo.model}) mit lokalem Stockfish-Fallback.`
                          : 'Lokaler Stockfish-Tutor aktiv (offline, kostenlos). Optional OPENAI_API_KEY auf dem Server setzen.'
                        : 'Lokaler Stockfish-Tutor aktiv (Browser-Modus).'
                    }
                    control={
                      <span className={`badge ${tutorInfo?.cloudConfigured ? 'is-success' : ''}`}>
                        {tutorInfo?.cloudConfigured ? 'Cloud + Lokal' : 'Lokal'}
                      </span>
                    }
                  />
                </SettingsGroup>
              </>
            ) : null}

            {id === 'lichess' ? (
              <>
                <h2>Lichess</h2>
                <p className="settings-intro">Echte Partien, Wertungen, Studien-Export und gewertete Aufgaben.</p>

                <SettingsGroup title="Verbindung">
                  <SettingRow
                    label="Lichess-Konto"
                    description={
                      lichessPhase === 'offline'
                        ? 'Die Lichess-Verbindung läuft über den Schachatelier-Server (Docker) – der ist gerade nicht erreichbar.'
                        : lichessPhase === 'on' && lichessAccount && lichessValid !== false
                          ? `Verbunden als ${lichessAccount.username}. Zugang verschlüsselt (AES-256-GCM) auf dem Server gespeichert.`
                          : 'Nicht verbunden. Verbinde dein Konto, um echte Partien zu spielen und Wertungen zu sehen.'
                    }
                    control={
                      <Button
                        size="sm"
                        icon="globe"
                        disabled={lichessPhase === 'offline'}
                        onClick={() => leaveSettings('/lichess')}
                      >
                        {lichessPhase === 'on' && lichessValid !== false ? 'Lichess öffnen' : 'Verbinden'}
                      </Button>
                    }
                  />
                  <SettingRow
                    label="Aufgaben gewertet an Lichess melden"
                    description="Wenn verbunden, zählen gelöste Aufgaben für deine Lichess-Aufgabenwertung."
                    htmlFor={lichessPuzzlesId}
                    control={
                      <Switch
                        id={lichessPuzzlesId}
                        checked={settings.lichessPuzzles !== false}
                        onChange={(v) => set({ lichessPuzzles: v })}
                      />
                    }
                  />
                </SettingsGroup>
              </>
            ) : null}

            {id === 'sync' ? (
              <>
                <h2>Sync &amp; Daten</h2>
                <p className="settings-intro">Geräte-Abgleich über deinen Server sowie lokale Sicherungen.</p>

                <SettingsGroup
                  title="Geräte-Sync"
                  note={
                    sync.available
                      ? `Dieses Gerät: ${deviceName()} · Status: ${sync.status}${sync.last ? ` · zuletzt ${new Date(sync.last).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}` : ''}`
                      : undefined
                  }
                >
                  {sync.available ? (
                    <>
                      <SettingRow
                        label="Fortschritt zwischen Geräten abgleichen"
                        description="Stände verschiedener Geräte werden zusammengeführt, nichts wird überschrieben."
                        htmlFor={syncToggleId}
                        control={<Switch id={syncToggleId} checked={sync.enabled} onChange={setSyncEnabled} />}
                      />
                      <SettingRow
                        label="Jetzt synchronisieren"
                        description="Löst einen sofortigen Abgleich mit dem Server aus."
                        control={
                          <Button
                            size="sm"
                            icon="repeat"
                            disabled={!sync.enabled}
                            onClick={() => void syncNow(true)}
                          >
                            Abgleichen
                          </Button>
                        }
                      />
                      <SettingRow
                        label="Server-Backups"
                        description="Der Server sichert deinen Stand einmal am Tag (die letzten 7 Tage)."
                        control={
                          <Button size="sm" icon="clock" onClick={() => void loadBackups()}>
                            Anzeigen
                          </Button>
                        }
                      />
                      {backups ? (
                        <div className="sa-backup-list">
                          {backups.length === 0 ? (
                            <p className="text-sm muted">Noch keine Backups vorhanden (oder sie werden geladen …).</p>
                          ) : (
                            <div className="list is-boxed">
                              {backups.map((b) => (
                                <div key={b.file} className="list-row">
                                  <span className="list-body">
                                    <span className="list-title">
                                      {new Date(b.updatedAt).toLocaleString('de-DE', {
                                        weekday: 'short',
                                        day: '2-digit',
                                        month: '2-digit',
                                        hour: '2-digit',
                                        minute: '2-digit',
                                      })}
                                      {b.file.includes('vor-') ? (
                                        <span className="badge is-warning sa-inline-badge">vor Wiederherstellung</span>
                                      ) : null}
                                    </span>
                                    <span className="list-meta">
                                      {b.device} · Wertung {b.rating} · {b.puzzles} Aufgaben · {b.games} Partien · {b.lines} Linien
                                    </span>
                                  </span>
                                  <span className="list-trail">
                                    <Button size="sm" onClick={() => setRestore(b)}>
                                      Laden
                                    </Button>
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      ) : null}
                    </>
                  ) : (
                    <div className="sa-setting-pad">
                      <div className="notice">
                        <Icon name="info" size={20} />
                        <div className="notice-body">
                          Läuft Schachatelier über deinen eigenen Docker-Server, werden Handy und PC hier automatisch
                          über SQLite abgeglichen. In dieser Umgebung ist kein Sync-Server erreichbar.
                        </div>
                      </div>
                    </div>
                  )}
                </SettingsGroup>

                <SettingsGroup title="Sicherung">
                  <SettingRow
                    label="JSON-Backup exportieren"
                    description="Speichert deinen gesamten Fortschritt als JSON-Datei."
                    control={
                      <Button size="sm" icon="download" onClick={exportData}>
                        Exportieren
                      </Button>
                    }
                  />
                  {sync.available ? (
                    <SettingRow
                      label="SQLite-Datenbank sichern"
                      description="Lädt ein konsistentes Online-Backup vom Server herunter."
                      control={
                        <a className="btn btn-sm" href="/api/backup/download" download>
                          <Icon name="download" size={16} />
                          <span>SQLite-Backup</span>
                        </a>
                      }
                    />
                  ) : null}
                  <SettingRow
                    label="Backup importieren"
                    description="Lädt eine gespeicherte JSON-Sicherungsdatei."
                    control={
                      <>
                        <input
                          ref={fileRef}
                          type="file"
                          accept="application/json"
                          className="visually-hidden"
                          onChange={(e) => e.target.files?.[0] && void importData(e.target.files[0])}
                        />
                        <Button size="sm" icon="upload" onClick={() => fileRef.current?.click()}>
                          Importieren
                        </Button>
                      </>
                    }
                  />
                </SettingsGroup>

                <SettingsGroup title="Zurücksetzen">
                  <SettingRow
                    className="is-danger"
                    label="Alles zurücksetzen"
                    description="Löscht Wertungen, Fortschritt und Partien dauerhaft."
                    control={
                      <Button variant="danger" size="sm" icon="trash" onClick={() => setConfirmReset(true)}>
                        Zurücksetzen
                      </Button>
                    }
                  />
                </SettingsGroup>
              </>
            ) : null}

            {id === 'hilfe' ? (
              <>
                <h2>Hilfe &amp; Info</h2>
                <p className="settings-intro">Tastenkürzel, Versionsstand und verwendete offene Quellen.</p>

                <SettingsGroup title="Tastenkürzel (Desktop)">
                  <SettingRow label="Dialog oder Menü schließen" control={<kbd className="kbd">Esc</kbd>} />
                  <SettingRow label="Suchfeld fokussieren" control={<kbd className="kbd">/</kbd>} />
                  <SettingRow label="Eine Seite zurück" control={<kbd className="kbd">Alt + ←</kbd>} />
                  <SettingRow label="Züge blättern (am Brett)" control={<kbd className="kbd">← / →</kbd>} />
                </SettingsGroup>

                <SettingsGroup title="App-Informationen">
                  <SettingRow label="Version" control={<span className="badge is-accent">{__VERSION__}</span>} />
                  <SettingRow
                    label="Build-Stand"
                    control={
                      <span className="text-sm muted num">
                        {new Date(__BUILT_AT__).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' })}
                      </span>
                    }
                  />
                  <SettingRow label="Designsystem" control={<span className="text-label muted">Museion 1.1.0</span>} />
                </SettingsGroup>

                <SettingsGroup title="Tastenkürzel (Desktop & iPad mit Tastatur)">
                  <SettingRow label="Fokusmodus (Zen)" description="Klappbare Seitenleisten gemeinsam ein- und ausblenden." control={<kbd className="badge">Z</kbd>} />
                  <SettingRow label="KI-Tutor umschalten" description="Öffnet oder schließt den Tutor auf Brettseiten." control={<kbd className="badge">T</kbd>} />
                  <SettingRow label="Tipp anzeigen" description="In Taktik, Lernmodus-Partien und Eröffnungs-Abruf." control={<kbd className="badge">H</kbd>} />
                  <SettingRow label="Lösung zeigen" description="Deckt die Lösung in Taktikaufgaben auf." control={<kbd className="badge">S</kbd>} />
                  <SettingRow label="Linie neu starten" description="Startet die aktuelle Variante im Eröffnungstrainer neu." control={<kbd className="badge">R</kbd>} />
                  <SettingRow label="Brett drehen" description="Kehrt die Brettansicht in der Analyse um." control={<kbd className="badge">F</kbd>} />
                  <SettingRow label="Züge blättern" description="Einen Halbzug zurück oder vor in Lichess-Partie, Analyse, Review und Aufgaben." control={<kbd className="badge">← / →</kbd>} />
                  <SettingRow label="Lichess-Partie" description="Zur Ausgangsstellung oder zurück zur Live-Stellung." control={<kbd className="badge">↑ / ↓</kbd>} />
                </SettingsGroup>

                <SettingsGroup title="Lizenzen und Quellen">
                  <div className="sa-setting-pad">
                    <p className="text-sm muted">
                      Aufgaben und Eröffnungsnamen stammen aus den offenen Datenbanken von lichess.org (CC0). Engine:
                      Stockfish 19 (GPLv3) via stockfish.js. Brett: chessground (Lichess). Figuren: Lichess-Figurensets,
                      Töne: Lichess.
                    </p>
                  </div>
                </SettingsGroup>
              </>
            ) : null}
          </SettingsLayout>
        </div>
      </Dialog>

      <Dialog
        open={Boolean(restore)}
        onClose={() => setRestore(null)}
        title="Backup wiederherstellen?"
        actions={
          restore ? (
            <>
              <Button variant="ghost" onClick={() => setRestore(null)}>
                Abbrechen
              </Button>
              <Button
                variant="primary"
                onClick={() => {
                  const b = restore;
                  setRestore(null);
                  void restoreBackup(b).then(() => {
                    toast({ icon: 'checkCircle', title: 'Backup geladen' });
                    setBackups(null);
                  });
                }}
              >
                Wiederherstellen
              </Button>
            </>
          ) : null
        }
      >
        {restore ? (
          <p className="muted">
            Stand vom {new Date(restore.updatedAt).toLocaleString('de-DE')} wird geladen und auf alle Geräte übertragen.
            Dein aktueller Stand wird vorher als eigenes Backup gesichert.
          </p>
        ) : null}
      </Dialog>

      <Dialog
        open={confirmReset}
        onClose={() => setConfirmReset(false)}
        title="Wirklich alles löschen?"
        actions={
          <>
            <Button variant="ghost" onClick={() => setConfirmReset(false)}>
              Abbrechen
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                useStore.getState().reset();
                setConfirmReset(false);
                leaveSettings('/');
              }}
            >
              Löschen
            </Button>
          </>
        }
      >
        <p className="muted">
          Dein gesamter Fortschritt geht verloren – bei aktivem Sync auch auf deinen anderen Geräten. Exportiere vorher
          ein Backup, wenn du unsicher bist.
        </p>
      </Dialog>
    </>
  );
}
