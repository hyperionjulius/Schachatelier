// Geräte-Sync über den eigenen Server (nginx im Docker-Container speichert eine JSON-Datei).
// Läuft nur, wenn der Server /sync/health beantwortet – im Entwicklungsmodus bleibt er aus.
// Beide Stände werden zusammengeführt (nicht überschrieben), dazu legt der Server tägliche Backups an.
import { create } from 'zustand';
import { flushStorage, normalizeState, snapshot, todayKey, useStore, type StoreData } from './store';
import { navigate, toast } from '../design/react/index.ts';
import { hasProgress, mergeStates } from './merge';

const BASE = import.meta.env.BASE_URL;
const META_KEY = 'selfchess-sync';

interface Meta {
  enabled: boolean;
  localAt: number; // letzte lokale Änderung
  remoteAt: number; // Stand des Servers beim letzten Abgleich
  device: string;
  backupDay?: string;
}

interface Remote {
  updatedAt: number;
  device: string;
  state: Partial<StoreData>;
}

export interface BackupInfo {
  file: string;
  updatedAt: number;
  device: string;
  puzzles: number;
  games: number;
  lines: number;
  rating: number;
  state: Partial<StoreData>;
}

export const useSync = create<{ available: boolean; status: 'aus' | 'bereit' | 'läuft' | 'fehler'; last: number; enabled: boolean }>(() => ({
  available: false,
  status: 'aus',
  last: 0,
  enabled: true,
}));

function loadMeta(): Meta {
  try {
    const m = JSON.parse(localStorage.getItem(META_KEY) ?? '');
    if (m && typeof m.localAt === 'number') return m;
  } catch {
    /* noch keine Metadaten */
  }
  return { enabled: true, localAt: 0, remoteAt: 0, device: `${/Mobi|Android|iPhone/i.test(navigator.userAgent) ? 'Handy' : 'PC'}-${Math.random().toString(36).slice(2, 6)}` };
}

let meta = loadMeta();
const saveMeta = () => {
  try {
    localStorage.setItem(META_KEY, JSON.stringify(meta));
  } catch {
    /* ignorieren */
  }
};
let applying = false;
let pushTimer: number | undefined;
let busy = false;
let again = false;
let started = false;

/** JSON mit sortierten Schlüsseln – Vergleich unabhängig von der Reihenfolge */
function stable(v: unknown): string {
  return JSON.stringify(v, (_k, val) => (val && typeof val === 'object' && !Array.isArray(val) ? Object.fromEntries(Object.entries(val).sort(([a], [b]) => (a < b ? -1 : 1))) : val));
}

async function available(): Promise<boolean> {
  try {
    const r = await fetch(`${BASE}sync/health`, { cache: 'no-store' });
    return r.ok && (r.headers.get('content-type') ?? '').includes('json');
  } catch {
    return false;
  }
}

async function getJson(file: string): Promise<Remote | null> {
  const r = await fetch(`${BASE}sync/${file}`, { cache: 'no-store' });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return (await r.json()) as Remote;
}

async function putJson(file: string, state: Partial<StoreData>, at: number) {
  const body: Remote = { updatedAt: at, device: meta.device, state };
  const r = await fetch(`${BASE}sync/${file}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
}

function apply(state: StoreData) {
  applying = true;
  try {
    useStore.getState().replaceState(state);
    flushStorage();
  } finally {
    applying = false;
  }
  if (window.location.pathname === '/onboarding' && useStore.getState().profile.onboarded) navigate('/', { replace: true });
}

/** Einmal am Tag eine Kopie auf dem Server ablegen (7 Tage rollierend) */
async function dailyBackup(state: StoreData) {
  const day = todayKey();
  if (meta.backupDay === day || !hasProgress(state)) return;
  await putJson(`backup-${new Date().getDay()}.json`, state, Date.now());
  meta.backupDay = day;
  saveMeta();
}

/** Gleicht lokalen Stand und Server ab: beide Stände werden zusammengeführt. */
export async function syncNow(notify = false): Promise<void> {
  if (!meta.enabled || !useSync.getState().available) return;
  if (busy) {
    again = true;
    return;
  }
  busy = true;
  useSync.setState({ status: 'läuft' });
  try {
    const remote = await getJson('state.json');
    const local = snapshot();
    let result: StoreData = local;
    if (!remote) {
      if (hasProgress(local)) {
        const at = meta.localAt || Date.now();
        await putJson('state.json', local, at);
        meta.localAt = at;
        meta.remoteAt = at;
      }
    } else {
      const remoteState = normalizeState(remote.state);
      const merged = mergeStates(local, remoteState, meta.localAt, remote.updatedAt);
      const key = stable(merged);
      if (key !== stable(local)) {
        apply(merged);
        if (remote.device !== meta.device && hasProgress(remoteState)) toast({ icon: 'repeat', title: 'Fortschritt abgeglichen', text: `Stand vom Gerät „${remote.device}“ übernommen.` });
      }
      meta.localAt = Math.max(meta.localAt, remote.updatedAt);
      if (key !== stable(remoteState)) {
        const at = Math.max(Date.now(), remote.updatedAt + 1);
        await putJson('state.json', merged, at);
        meta.localAt = at;
        meta.remoteAt = at;
      } else meta.remoteAt = remote.updatedAt;
      result = merged;
    }
    saveMeta();
    await dailyBackup(result).catch(() => undefined);
    useSync.setState({ status: 'bereit', last: Date.now() });
    if (notify) toast({ icon: 'checkCircle', title: 'Synchronisiert' });
  } catch {
    useSync.setState({ status: 'fehler' });
    if (notify) toast({ icon: 'alert', tone: 'danger', title: 'Sync fehlgeschlagen', text: 'Der Server ist gerade nicht erreichbar.' });
  } finally {
    busy = false;
    if (again) {
      again = false;
      void syncNow();
    }
  }
}

export function setSyncEnabled(on: boolean) {
  meta.enabled = on;
  saveMeta();
  useSync.setState({ enabled: on, status: on && useSync.getState().available ? 'bereit' : 'aus' });
  if (on) void syncNow(true);
}

export async function startSync() {
  if (started) return;
  started = true;
  // Browser bitten, die Daten nicht bei Speicherknappheit zu löschen
  void navigator.storage?.persist?.().catch(() => undefined);
  useSync.setState({ enabled: meta.enabled });

  // Änderungen werden schon vor dem ersten Abgleich mitgezählt
  useStore.subscribe(() => {
    if (applying) return;
    meta.localAt = Date.now();
    saveMeta();
    if (!meta.enabled || !useSync.getState().available) return;
    clearTimeout(pushTimer);
    pushTimer = window.setTimeout(() => void syncNow(), 3000);
  });

  if (!(await available())) return;
  useSync.setState({ available: true, status: meta.enabled ? 'bereit' : 'aus' });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void syncNow();
    else if (meta.localAt > meta.remoteAt) {
      clearTimeout(pushTimer);
      void syncNow();
    }
  });
  window.addEventListener('online', () => void syncNow());
  await syncNow();
}

export function deviceName() {
  return meta.device;
}

/** Tägliche Server-Backups der letzten Woche */
export async function listBackups(): Promise<BackupInfo[]> {
  const files = [...Array.from({ length: 7 }, (_, i) => `backup-${i}.json`), 'backup-vor-wiederherstellung.json'];
  const res = await Promise.all(
    files.map(async (file) => {
      try {
        const r = await getJson(file);
        if (!r?.state) return null;
        const s = normalizeState(r.state);
        return {
          file,
          updatedAt: r.updatedAt,
          device: r.device,
          puzzles: s.puzzleLog.length,
          games: s.games.length,
          lines: Object.values(s.lines).filter((l) => l.learned).length,
          rating: Math.round(s.puzzleRating.r),
          state: r.state,
        } satisfies BackupInfo;
      } catch {
        return null;
      }
    }),
  );
  return res.filter((x): x is BackupInfo => !!x).sort((a, b) => b.updatedAt - a.updatedAt);
}

/** Spielt ein Backup ein; der aktuelle Stand wird vorher noch einmal gesichert. */
export async function restoreBackup(b: BackupInfo) {
  await putJson('backup-vor-wiederherstellung.json', snapshot(), Date.now()).catch(() => undefined);
  useStore.getState().importData(b.state);
  flushStorage();
  await syncNow();
}
