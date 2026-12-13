import { useEffect, useRef, useState } from 'react';
import Icon from '../components/Icon';
import { Modal, Seg, Toggle, toast } from '../components/ui';
import { snapshot, useStore } from '../lib/store';
import { navigate } from '../lib/router';
import { BOARD_THEMES, PIECE_SETS, boardPreviewBg, pieceUrl } from '../lib/appearance';
import { formatSan } from '../lib/chess';
import { deviceName, listBackups, restoreBackup, setSyncEnabled, syncNow, useSync, type BackupInfo } from '../lib/sync';

function Row({ title, sub, children }: { title: string; sub?: string; children: React.ReactNode }) {
  return (
    <div className="spread" style={{ padding: '12px 0', borderBottom: '1px solid var(--line)', flexWrap: 'wrap' }}>
      <div>
        <div style={{ fontWeight: 600 }}>{title}</div>
        {sub && <div className="tiny muted">{sub}</div>}
      </div>
      {children}
    </div>
  );
}

export default function Settings() {
  const settings = useStore((s) => s.settings);
  const profile = useStore((s) => s.profile);
  const set = useStore((s) => s.setSettings);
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

  const saveLichessToken = async () => {
    const t = tokenInput.trim();
    if (!t) return;
    try {
      const r = await fetch('/api/lichess/token', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: t }) });
      if (!r.ok) throw new Error();
      setLichessTokenConfigured(true);
      setTokenInput('');
      toast({ icon: '✅', title: 'Lichess-Token verschlüsselt gespeichert' });
    } catch {
      toast({ icon: '⚠️', title: 'Token konnte nicht gespeichert werden' });
    }
  };

  const removeLichessToken = async () => {
    try {
      const r = await fetch('/api/lichess/token', { method: 'DELETE' });
      if (!r.ok) throw new Error();
      setLichessTokenConfigured(false);
      toast({ icon: '🗑️', title: 'Lichess-Token entfernt' });
    } catch {
      toast({ icon: '⚠️', title: 'Token konnte nicht entfernt werden' });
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
      toast({ icon: '✅', title: 'Daten importiert' });
    } catch {
      toast({ icon: '⚠️', title: 'Import fehlgeschlagen', text: 'Die Datei ist kein gültiges Schachatelier-Backup.' });
    }
  };


  return (
    <div className="page" style={{ maxWidth: 900 }}>
      <div className="page-header">
        <div>
          <h1>Einstellungen</h1>
          <p>Deine Daten bleiben in deinem Browser und auf deinem eigenen Server.</p>
        </div>
      </div>

      <div className="card">
        <h3 style={{ marginBottom: 12 }}>Brett</h3>
        <div className="grid grid-auto-sm" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(110px, 1fr))' }}>
          {BOARD_THEMES.map((t) => (
            <button
              key={t.id}
              onClick={() => set({ boardTheme: t.id })}
              style={{ border: `2px solid ${settings.boardTheme === t.id ? 'var(--accent)' : 'var(--line)'}`, borderRadius: 10, padding: 6, background: 'var(--bg-2)', cursor: 'pointer' }}
            >
              <div style={{ aspectRatio: '1', borderRadius: 6, backgroundImage: boardPreviewBg(t.id), backgroundSize: '200%' }} />
              <div className="tiny" style={{ marginTop: 6 }}>
                {t.name}
              </div>
            </button>
          ))}
        </div>
        <h3 style={{ margin: '20px 0 12px' }}>Figuren</h3>
        <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(110px, 1fr))', gap: 10 }}>
          {PIECE_SETS.map((p) => (
            <button
              key={p.id}
              onClick={() => set({ pieceSet: p.id })}
              style={{ border: `2px solid ${settings.pieceSet === p.id ? 'var(--accent)' : 'var(--line)'}`, borderRadius: 10, padding: 8, background: 'var(--bg-2)', cursor: 'pointer' }}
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
        <Row title="Koordinaten anzeigen">
          <Toggle on={settings.coords} onChange={(v) => set({ coords: v })} />
        </Row>
        <Row title="Mögliche Züge anzeigen" sub="Punkte auf erlaubten Zielfeldern">
          <Toggle on={settings.showDests} onChange={(v) => set({ showDests: v })} />
        </Row>
        <Row title="Animation">
          <Seg value={settings.animation} options={[{ v: 0, l: 'Aus' }, { v: 120, l: 'Schnell' }, { v: 200, l: 'Normal' }, { v: 350, l: 'Langsam' }]} onChange={(v) => set({ animation: v })} />
        </Row>
        <Row title="Notation" sub={`Beispiel: ${formatSan('Nxf7+', settings.notation)}`}>
          <Seg value={settings.notation} options={[{ v: 'figurine', l: '♘ Figuren' }, { v: 'de', l: 'Deutsch (S, L, T, D)' }, { v: 'san', l: 'Englisch (N, B, R, Q)' }]} onChange={(v) => set({ notation: v })} />
        </Row>
      </div>

      <div className="card section">
        <h3>Training</h3>
        <Row title="Name">
          <input className="input" style={{ maxWidth: 220 }} value={profile.name} placeholder="Dein Name" onChange={(e) => useStore.getState().setProfile({ name: e.target.value })} />
        </Row>
        <Row title="Tagesziel" sub="Erfahrungspunkte pro Tag">
          <Seg value={settings.dailyGoal} options={[{ v: 50, l: 'Locker · 50' }, { v: 100, l: 'Normal · 100' }, { v: 200, l: 'Ehrgeizig · 200' }, { v: 350, l: 'Intensiv · 350' }]} onChange={(v) => set({ dailyGoal: v })} />
        </Row>
        <Row title="Töne">
          <Toggle on={settings.sound} onChange={(v) => set({ sound: v })} />
        </Row>
        <Row title="Lautstärke">
          <input type="range" min={0} max={1} step={0.05} value={settings.volume} onChange={(e) => set({ volume: +e.target.value })} style={{ accentColor: 'var(--accent)', width: 200 }} />
        </Row>
        <Row title="Einstufung wiederholen" sub="Bestimmt deine Taktikwertung neu">
          <button className="btn btn-sm" onClick={() => navigate('/onboarding')}>
            <Icon name="target" /> Einstufungstest
          </button>
        </Row>
      </div>

      <div className="card section">
        <h3>Geräte-Sync</h3>
        {sync.available ? (
          <>
            <Row title="Fortschritt zwischen Geräten abgleichen" sub={`Dieses Gerät: ${deviceName()} · Status: ${sync.status}${sync.last ? ` · zuletzt ${new Date(sync.last).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}` : ''}`}>
              <Toggle on={sync.enabled} onChange={setSyncEnabled} />
            </Row>
            <Row title="Jetzt synchronisieren" sub="Passiert sonst automatisch nach jeder Änderung und beim Öffnen der App. Stände verschiedener Geräte werden zusammengeführt, nichts wird überschrieben.">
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
                        {b.file.includes('vor-') && <span className="badge gold" style={{ marginLeft: 6 }}>vor Wiederherstellung</span>}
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

      <div className="card section">
        <h3>KI-Tutor & Lichess-Server</h3>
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
        {lichessTokenConfigured !== null && (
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
        )}
      </div>

      <div className="card section">
        <h3>Daten</h3>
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
      </div>

      <p className="tiny dim section">
        Aufgaben und Eröffnungsnamen stammen aus den offenen Datenbanken von lichess.org (CC0). Engine: Stockfish 19 (GPLv3) via stockfish.js. Brett: chessground (Lichess). Figuren: Lichess-Figurensets, Töne: Lichess.
      </p>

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
                  toast({ icon: '✅', title: 'Backup geladen' });
                  setBackups(null);
                });
              }}
            >
              Wiederherstellen
            </button>
          </div>
        </Modal>
      )}

      <p className="tiny dim" style={{ textAlign: 'center', marginTop: 24 }}>
        Schachatelier {__VERSION__} · Stand {new Date(__BUILT_AT__).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' })}
      </p>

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
                navigate('/onboarding', { replace: true });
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
