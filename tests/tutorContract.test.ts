// Prüft die Tutor-Schnittstelle zwischen App (src/lib/tutorClient.ts) und echtem Node-Server.
// Früher passten Feldnamen nicht zusammen: Cloud-Antworten wurden verworfen und alle Partien teilten einen Verlauf.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
// @ts-expect-error – Server ist reines JavaScript ohne Typen
import { createAppServer } from '../server/index.mjs';
import { askTutor, clearTutorHistory, getTutorHistory, getTutorStatus } from '../src/lib/tutorClient';

const lines = [{ uci: ['e2e4', 'e7e5'], san: ['e4', 'e5'], scoreText: '+0.3', cp: 30 }];
const cloudAnswer = () =>
  new Response(
    JSON.stringify({ choices: [{ message: { content: JSON.stringify({ text: 'e4 besetzt das Zentrum.', citedMoves: ['e4'] }) } }] }),
    { status: 200, headers: { 'Content-Type': 'application/json' } },
  );

async function start(env: Record<string, string>) {
  const dataDir = mkdtempSync(path.join(os.tmpdir(), 'tutor-contract-'));
  const distDir = mkdtempSync(path.join(os.tmpdir(), 'tutor-dist-'));
  mkdirSync(distDir, { recursive: true });
  writeFileSync(path.join(distDir, 'index.html'), '<!doctype html>');
  const app = createAppServer({ dataDir, distDir, env, fetchImpl: async () => cloudAnswer() });
  await new Promise<void>((r) => app.server.listen(0, '127.0.0.1', () => r()));
  const base = `http://127.0.0.1:${app.server.address().port}`;
  return {
    base,
    async stop() {
      await app.close();
      rmSync(dataDir, { recursive: true, force: true });
      rmSync(distDir, { recursive: true, force: true });
    },
  };
}

/** Die App ruft relative Adressen auf – im Test auf den laufenden Server umleiten */
function useServer(base: string) {
  const real = globalThis.fetch;
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => real(url.startsWith('/') ? base + url : url, init));
}

describe('Tutor-Schnittstelle App ↔ Server', () => {
  describe('mit Cloud-Schlüssel', () => {
    let srv: Awaited<ReturnType<typeof start>>;
    beforeAll(async () => {
      srv = await start({ OPENAI_API_KEY: 'sk-test', OPENAI_BASE_URL: 'https://mock.local/v1', OPENAI_MODEL: 'gpt-test' });
      useServer(srv.base);
    });
    afterAll(async () => {
      vi.unstubAllGlobals();
      await srv.stop();
    });

    it('erkennt den Cloud-Modus', async () => {
      const st = await getTutorStatus();
      expect(st.mode).toBe('cloud');
      expect(st.label).toContain('gpt-test');
    });

    it('zeigt die Cloud-Antwort an und behält klickbare Varianten', async () => {
      const r = await askTutor({ sessionKey: 'partie-1', question: 'Plan?', fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', lines });
      expect(r.source).toBe('cloud');
      expect(r.reply).toContain('Zentrum');
      expect(r.evidence.some((e) => e.uci.length > 0)).toBe(true);
    });

    it('trennt den Verlauf je Partie und löscht nur die eigene', async () => {
      await askTutor({ sessionKey: 'partie-2', question: 'Andere Partie?', fen: '', lines });
      const h1 = await getTutorHistory('partie-1');
      const h2 = await getTutorHistory('partie-2');
      expect(h1.map((m) => m.text)).toContain('Plan?');
      expect(h1.map((m) => m.text)).not.toContain('Andere Partie?');
      expect(h2.map((m) => m.text)).toContain('Andere Partie?');
      expect(typeof h1[0].createdAt).toBe('number');

      await clearTutorHistory('partie-1');
      expect(await getTutorHistory('partie-1')).toEqual([]);
      expect((await getTutorHistory('partie-2')).length).toBeGreaterThan(0);
    });
  });

  describe('ohne Cloud-Schlüssel', () => {
    let srv: Awaited<ReturnType<typeof start>>;
    beforeAll(async () => {
      srv = await start({});
      useServer(srv.base);
    });
    afterAll(async () => {
      vi.unstubAllGlobals();
      await srv.stop();
    });

    it('bleibt beim lokalen Stockfish-Tutor', async () => {
      expect((await getTutorStatus()).mode).toBe('local');
      const r = await askTutor({ sessionKey: 'lokal', question: 'Plan?', fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', lines });
      expect(r.source).toBe('local');
      expect(r.reply.length).toBeGreaterThan(0);
    });
  });
});
