// @vitest-environment jsdom
// Simuliert zwei Geräte, die über den nginx-Sync-Endpunkt denselben Stand teilen.
import { describe, it, expect, vi, beforeEach } from 'vitest';

let server: Record<string, string> = {};

function fakeFetch(url: string, init?: RequestInit): Promise<Response> {
  const json = (status: number, body?: string) =>
    Promise.resolve({ ok: status < 300, status, headers: new Headers({ 'content-type': 'application/json' }), json: async () => JSON.parse(body ?? 'null') } as Response);
  if (url.endsWith('/sync/health')) return json(200, '{"ok":true}');
  const m = url.match(/\/sync\/([\w.-]+\.json)$/);
  if (m) {
    if (init?.method === 'PUT') {
      server[m[1]] = String(init.body);
      return json(201);
    }
    return server[m[1]] ? json(200, server[m[1]]) : json(404);
  }
  return json(404);
}

const remoteState = () => JSON.parse(server['state.json']).state;

/** Lädt die Module frisch – wie ein eigenes Gerät mit eigenem localStorage */
async function device(storage: Record<string, string>) {
  vi.resetModules();
  localStorage.clear();
  for (const [k, v] of Object.entries(storage)) localStorage.setItem(k, v);
  const store = await import('../src/lib/store');
  const sync = await import('../src/lib/sync');
  return {
    store,
    sync,
    snapshot: () => {
      store.flushStorage();
      return { ...localStorage } as Record<string, string>;
    },
  };
}

const tick = () => new Promise((r) => setTimeout(r, 5));
const puzzle = (id: string, rating = 1200) => ({ id, fen: '', moves: [], rating, themes: ['fork'], openings: [] });

beforeEach(() => {
  server = {};
  globalThis.fetch = fakeFetch as typeof fetch;
});

describe('Geräte-Sync', () => {
  it('PC lädt hoch, Handy übernimmt, Handy-Änderung kommt zurück', async () => {
    const pc = await device({});
    pc.store.useStore.getState().placement(1500, 2);
    await pc.sync.startSync();
    await pc.sync.syncNow();
    expect(remoteState().puzzleRating.r).toBe(1500);
    const pcStorage = pc.snapshot();

    const phone = await device({});
    await phone.sync.startSync();
    expect(phone.store.useStore.getState().profile.onboarded).toBe(true);
    expect(phone.store.useStore.getState().puzzleRating.r).toBe(1500);

    await tick();
    phone.store.useStore.getState().setProfile({ name: 'Handy-Test' });
    await phone.sync.syncNow();
    expect(remoteState().profile.name).toBe('Handy-Test');

    const pc2 = await device(pcStorage);
    await pc2.sync.startSync();
    expect(pc2.store.useStore.getState().profile.name).toBe('Handy-Test');
    expect(pc2.store.useStore.getState().puzzleRating.r).toBe(1500);
  });

  it('ein frisches Gerät überschreibt den Server-Stand nie', async () => {
    const pc = await device({});
    pc.store.useStore.getState().placement(1700, 3);
    pc.store.useStore.getState().recordPuzzle(puzzle('a1'), true, true);
    await pc.sync.startSync();
    await pc.sync.syncNow();

    // Handy ändert etwas, bevor der erste Abgleich durch ist (z. B. Name im Onboarding)
    const phone = await device({});
    phone.store.useStore.getState().setProfile({ name: 'Neu' });
    await tick();
    await phone.sync.startSync();
    const st = phone.store.useStore.getState();
    expect(st.profile.onboarded).toBe(true);
    expect(st.puzzleLog.map((p) => p.id)).toContain('a1');
    expect(remoteState().puzzleLog.length).toBe(1);
    expect(remoteState().profile.onboarded).toBe(true);
  });

  it('Fortschritt von zwei Geräten wird zusammengeführt', async () => {
    const pc = await device({});
    pc.store.useStore.getState().placement(1400, 2);
    await pc.sync.startSync();
    await pc.sync.syncNow();
    const pcStorage = pc.snapshot();

    const phone = await device({});
    await phone.sync.startSync();
    // beide Geräte trainieren getrennt (z. B. offline)
    await tick();
    phone.store.useStore.getState().recordPuzzle(puzzle('handy1'), true, true);
    await phone.sync.syncNow();

    const pc2 = await device(pcStorage);
    pc2.store.useStore.getState().recordPuzzle(puzzle('pc1'), false, true);
    await tick();
    await pc2.sync.startSync();
    const ids = pc2.store.useStore.getState().puzzleLog.map((p) => p.id);
    expect(ids).toContain('handy1');
    expect(ids).toContain('pc1');
    expect(remoteState().puzzleLog.length).toBe(2);
  });

  it('Zurücksetzen gilt auch für andere Geräte', async () => {
    const pc = await device({});
    pc.store.useStore.getState().placement(1400, 2);
    pc.store.useStore.getState().recordPuzzle(puzzle('x'), true, true);
    await pc.sync.startSync();
    await pc.sync.syncNow();
    const pcStorage = pc.snapshot();

    const phone = await device({});
    await phone.sync.startSync();
    await tick();
    phone.store.useStore.getState().reset();
    await phone.sync.syncNow();
    expect(remoteState().puzzleLog.length).toBe(0);

    const pc2 = await device(pcStorage);
    await pc2.sync.startSync();
    expect(pc2.store.useStore.getState().puzzleLog.length).toBe(0);
    expect(pc2.store.useStore.getState().profile.onboarded).toBe(false);
  });

  it('legt ein tägliches Backup an und kann es wiederherstellen', async () => {
    const pc = await device({});
    pc.store.useStore.getState().placement(1600, 2);
    pc.store.useStore.getState().recordPuzzle(puzzle('b1'), true, true);
    await pc.sync.startSync();
    await pc.sync.syncNow();
    expect(Object.keys(server).some((k) => /^backup-\d\.json$/.test(k))).toBe(true);

    await tick();
    pc.store.useStore.getState().reset();
    await pc.sync.syncNow();
    const list = await pc.sync.listBackups();
    const withData = list.find((b) => b.puzzles === 1)!;
    expect(withData).toBeTruthy();
    await pc.sync.restoreBackup(withData);
    expect(pc.store.useStore.getState().puzzleLog.length).toBe(1);
    expect(remoteState().puzzleLog.length).toBe(1);
  });

  it('alte gespeicherte Stände behalten ihre Daten und bekommen neue Felder', async () => {
    const old = { state: { profile: { name: 'Alt', onboarded: true, createdAt: 1, selfLevel: 2 }, settings: { boardTheme: 'green' }, puzzleRating: { r: 1800, rd: 80, vol: 0.06 } }, version: 1 };
    const d = await device({ 'selfchess-v1': JSON.stringify(old) });
    const st = d.store.useStore.getState();
    expect(st.profile.name).toBe('Alt');
    expect(st.puzzleRating.r).toBe(1800);
    expect(st.settings.boardTheme).toBe('green');
    expect(st.settings.pieceSet).toBe('cburnett');
    expect(st.activeGame).toBeNull();
    expect(Array.isArray(st.games)).toBe(true);
  });

  it('ohne Server bleibt der Sync aus', async () => {
    globalThis.fetch = (() => Promise.reject(new Error('offline'))) as typeof fetch;
    const d = await device({});
    await d.sync.startSync();
    expect(d.sync.useSync.getState().available).toBe(false);
  });

  it('ausgeblendete Partie wandert in unterbrochene Partien, kommt beim Sync nicht zurück und endgültiges Löschen bleibt bestehen', async () => {
    const pc = await device({});
    const g = {
      id: 'gpaused1',
      botId: 'lina',
      botElo: 950,
      userColor: 'white' as const,
      tc: 'none',
      assist: true,
      startFen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
      sans: ['e4', 'e5'],
      updatedAt: Date.now(),
    };
    pc.store.useStore.getState().setActiveGame(g);
    await pc.sync.startSync();
    await pc.sync.syncNow();
    const pcStorage = pc.snapshot();

    // Handy blendet die Partie über × aus
    const phone = await device({});
    await phone.sync.startSync();
    expect(phone.store.useStore.getState().activeGame?.id).toBe('gpaused1');
    await tick();
    phone.store.useStore.getState().dismissActiveGame();
    expect(phone.store.useStore.getState().activeGame).toBeNull();
    expect(phone.store.useStore.getState().pausedGames.map((p) => p.id)).toContain('gpaused1');
    await phone.sync.syncNow();

    // PC synchronisiert: Banner bleibt weg, Partie ist unter pausierten Partien
    const pc2 = await device(pcStorage);
    await pc2.sync.startSync();
    expect(pc2.store.useStore.getState().activeGame).toBeNull();
    expect(pc2.store.useStore.getState().pausedGames.map((p) => p.id)).toContain('gpaused1');

    // Endgültiges Löschen unter „Meine Partien“ entfernt sie dauerhaft
    await tick();
    pc2.store.useStore.getState().deletePausedGame('gpaused1');
    expect(pc2.store.useStore.getState().pausedGames.map((p) => p.id)).not.toContain('gpaused1');
    await pc2.sync.syncNow();

    await phone.sync.syncNow();
    expect(phone.store.useStore.getState().activeGame).toBeNull();
    expect(phone.store.useStore.getState().pausedGames.map((p) => p.id)).not.toContain('gpaused1');
  });

  it('Eröffnungs-Schnellzugriff merkt Kurse vor und entfernt sie per × dauerhaft über Sync', async () => {
    const pc = await device({});
    pc.store.useStore.getState().markCourseLearning('italienisch');
    expect(pc.store.useStore.getState().learningCourseIds).toContain('italienisch');
    await pc.sync.startSync();
    await pc.sync.syncNow();

    const phone = await device({});
    await phone.sync.startSync();
    expect(phone.store.useStore.getState().learningCourseIds).toContain('italienisch');
    await tick();
    phone.store.useStore.getState().dismissLearningCourse('italienisch');
    expect(phone.store.useStore.getState().dismissedLearningCourseIds).toContain('italienisch');
    await phone.sync.syncNow();

    await pc.sync.syncNow();
    expect(pc.store.useStore.getState().dismissedLearningCourseIds).toContain('italienisch');
  });
});
