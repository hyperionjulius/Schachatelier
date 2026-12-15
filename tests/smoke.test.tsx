// @vitest-environment jsdom
// Rendert jede Seite der App einmal und prüft, dass keine Laufzeitfehler auftreten.
import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Chess } from 'chess.js';

const PUBLIC = path.resolve(__dirname, '../public');

class FakeWorker {
  onmessage: ((e: { data: string }) => void) | null = null;
  private fen = new Chess().fen();
  private pending: ReturnType<typeof setTimeout> | null = null;
  postMessage(cmd: string) {
    const reply = (l: string) => setTimeout(() => this.onmessage?.({ data: l }), 0);
    if (cmd === 'uci') reply('uciok');
    else if (cmd === 'isready') reply('readyok');
    else if (cmd.startsWith('position fen ')) this.fen = cmd.slice(13);
    else if (cmd.startsWith('go')) {
      const c = new Chess(this.fen);
      const moves = c.moves({ verbose: true });
      const best = moves[0] ? moves[0].from + moves[0].to + (moves[0].promotion ?? '') : '(none)';
      this.pending = setTimeout(() => {
        this.pending = null;
        if (moves[0]) this.onmessage?.({ data: `info depth 8 seldepth 10 multipv 1 score cp 23 nodes 100 pv ${best}` });
        this.onmessage?.({ data: `bestmove ${best}` });
      }, 5);
    } else if (cmd === 'stop' && this.pending) {
      clearTimeout(this.pending);
      this.pending = null;
      reply('bestmove (none)');
    }
  }
  terminate() {}
}

const errors: string[] = [];

beforeAll(() => {
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  (globalThis as Record<string, unknown>).Worker = FakeWorker;
  (globalThis as Record<string, unknown>).ResizeObserver = class {
    observe() {}
    disconnect() {}
    unobserve() {}
  };
  globalThis.fetch = (async (url: string) => {
    const s = String(url);
    if (s.startsWith('/api/') || s.startsWith('/sync/')) {
      return { ok: false, status: 404, headers: new Headers(), json: async () => ({}), text: async () => '' } as Response;
    }
    const file = path.join(PUBLIC, s.replace(/^\//, ''));
    const body = fs.readFileSync(file, 'utf8');
    return { ok: true, headers: new Headers(), json: async () => JSON.parse(body), text: async () => body } as Response;
  }) as typeof fetch;
  window.HTMLMediaElement.prototype.play = () => Promise.resolve();
  // jsdom kann kein Canvas – Vorschau-Bretter bleiben dann einfach leer
  window.HTMLCanvasElement.prototype.getContext = (() => null) as typeof HTMLCanvasElement.prototype.getContext;
  window.scrollTo = () => {};
  vi.spyOn(console, 'error').mockImplementation((...a: unknown[]) => {
    errors.push(a.map(String).join(' '));
  });
  window.addEventListener('error', (e) => errors.push(String(e.error ?? e.message)));
});

let root: Root | null = null;
afterEach(async () => {
  await act(async () => root?.unmount());
  root = null;
  document.body.innerHTML = '';
});

async function visit(route: string, ms = 400) {
  const { navigate } = await import('../src/design/react/index.ts');
  navigate(route, { replace: true });
  const { default: App } = await import('../src/App');
  const el = document.createElement('div');
  document.body.appendChild(el);
  await act(async () => {
    root = createRoot(el);
    root.render(<App />);
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });
  return el;
}

const ROUTES = [
  '/', '/puzzles', '/puzzles/train', '/puzzles/train?mode=theme&theme=fork', '/puzzles/train?mode=daily',
  '/puzzles/train?mode=opening&opening=Caro-Kann_Defense', '/storm', '/mistakes', '/coordinates', '/openings',
  '/openings/italienisch', '/openings/ponziani', '/openings/najdorf', '/openings-train?course=italienisch&mode=learn&line=pianissimo',
  '/openings-train?course=caro-kann&mode=review', '/explorer', '/repertoire/new', '/play',
  '/play/coach?color=white&tc=5+3&assist=1', '/play/lina?color=black&tc=none&assist=0', '/play/coach?course=london',
  '/games', '/analysis', '/analysis?fen=r1bqkbnr%2Fpppp1ppp%2F2n5%2F4p3%2F4P3%2F5N2%2FPPPP1PPP%2FRNBQKB1R%20w%20KQkq%20-%202%203',
  '/endgames', '/endgames/kq-k', '/endgames/square', '/profile', '/path', '/mehr',
  '/einstellungen', '/einstellungen/darstellung', '/einstellungen/schachbrett', '/settings',
  '/local', '/clock', '/import', '/blindfold', '/play/lina?color=white&tc=5%2B3&assist=1',
  '/lichess', '/lichess/tv', '/lichess/game/abcdefgh',
];

describe('SelfChess Rauchtest', () => {
  it('Onboarding rendert', async () => {
    const el = await visit('/onboarding');
    expect(el.textContent).toContain('Willkommen');
    expect(errors).toEqual([]);
  });

  it('Einstufung setzt Profil', async () => {
    const { useStore } = await import('../src/lib/store');
    useStore.getState().placement(1300, 2);
    expect(useStore.getState().profile.onboarded).toBe(true);
    expect(useStore.getState().puzzleRating.r).toBe(1300);
  });

  for (const r of ROUTES) {
    it(`Seite ${r}`, async () => {
      const el = await visit(r);
      expect(el.textContent?.length ?? 0).toBeGreaterThan(20);
      expect(errors).toEqual([]);
    });
  }

  it('Partie wird gespeichert und analysiert', async () => {
    const { useStore } = await import('../src/lib/store');
    useStore.getState().saveGame({
      id: 'gtest', date: Date.now(), botId: 'lina', botName: 'Lina', botElo: 950, userColor: 'white', result: '1-0', reason: 'Schachmatt',
      startFen: new Chess().fen(), sans: ['e4', 'e5', 'Bc4', 'Nc6', 'Qh5', 'Nf6', 'Qxf7#'], timeControl: 'none',
    });
    const el = await visit('/review/gtest', 1500);
    expect(el.textContent).toContain('Genauigkeit');
    expect(useStore.getState().games.find((g) => g.id === 'gtest')?.review?.moves.length).toBe(7);
    expect(errors).toEqual([]);
  });

  it('laufende Partie wird gespeichert und fortgesetzt', async () => {
    const { useStore } = await import('../src/lib/store');
    useStore.getState().setActiveGame({
      id: 'gres', botId: 'lina', botElo: 950, userColor: 'white', tc: '5+3', assist: true, startFen: new Chess().fen(),
      sans: ['e4', 'e5', 'Nf3'], clocks: { white: 200_000, black: 250_000 }, updatedAt: Date.now(),
    });
    const el = await visit('/play/lina?color=white&tc=5%2B3&assist=1&resume=1', 600);
    expect(el.textContent).toContain('3:20');
    expect(el.textContent).not.toContain('NaN');
    expect(errors).toEqual([]);
  });

  it('PGN-Import liest Partien und Farbe', async () => {
    const { parsePgnGames, playable } = await import('../src/lib/importGames');
    const pgn = `[Event "Test"]
[White "Anna"]
[Black "Ich"]
[Result "0-1"]

1. f3 e5 2. g4 Qh4# 0-1

[Event "Zwei"]
[White "Ich"]
[Black "Bert"]
[Result "1-0"]

1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7# 1-0`;
    const list = parsePgnGames(pgn, 'auto', 'Ich');
    expect(list.length).toBe(2);
    expect(list[0].game.userColor).toBe('black');
    expect(list[0].game.botName).toBe('Anna');
    expect(list[1].game.userColor).toBe('white');
    expect(list.every((c) => playable(c.game))).toBe(true);
  });

  it('Sprachzüge und Repertoire-Abgleich', async () => {
    const { spokenToMove } = await import('../src/lib/voiceMoves');
    expect(spokenToMove('Springer f drei')).toBe('Sf3');
    expect(spokenToMove('e vier')).toBe('e4');
    expect(spokenToMove('Läufer schlägt c sechs')).toBe('Lxc6');
    expect(spokenToMove('kurze Rochade')).toBe('O-O');
    expect(spokenToMove('e acht Dame')).toBe('e8=D');
    const { checkRepertoire } = await import('../src/lib/repertoireCheck');
    const { useStore } = await import('../src/lib/store');
    useStore.getState().saveCourse({
      id: 'rep-test', name: 'Mein Italienisch', side: 'white', level: 1, eco: 'C50', emoji: '', color: '#888', tagline: '', description: '', ideas: [], custom: true,
      lines: [{ id: 'l1', name: 'Giuoco', pgn: 'e4 e5 Nf3 Nc6 Bc4 Bc5' }],
    });
    const dev = checkRepertoire(new Chess().fen(), ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5'], 'white');
    expect(dev.deviation?.byUser).toBe(true);
    expect(dev.deviation?.expected).toEqual(['Bc4']);
    expect(dev.inBook).toBe(4);
    const opp = checkRepertoire(new Chess().fen(), ['e4', 'c5'], 'white');
    expect(opp.deviation?.byUser).toBe(false);
  });

  it('Kurs wird als Lichess-Studie in Kapitel zerlegt', async () => {
    const { courseChapters } = await import('../src/components/LichessStudyExport');
    const { findCourse } = await import('../src/lib/openings');
    const c = findCourse('italienisch')!;
    const all = courseChapters(c, false, () => false);
    expect(all.length).toBe(c.lines.length);
    expect(all[0].pgn).toMatch(/^\[Event "/);
    expect(all[0].pgn).toMatch(/1\. e4/);
    expect(all[0].orientation).toBe(c.side);
    expect(courseChapters(c, true, () => false)).toHaveLength(0);
    expect(courseChapters(c, true, (id) => id === c.lines[0].id)).toHaveLength(1);
  });

  it('Aufgabe wird gewertet', async () => {
    const { useStore } = await import('../src/lib/store');
    const before = useStore.getState().puzzleRating.r;
    const res = useStore.getState().recordPuzzle({ id: 'x1', fen: '', moves: [], rating: 1500, themes: ['fork'], openings: [] }, true, true);
    expect(res.after).toBeGreaterThan(before);
    expect(useStore.getState().themeStats.fork.win).toBe(1);
  });

  it('Alte Darstellungs-Einstellungen werden nach Museion migriert', async () => {
    const { migrateLegacyAppearance } = await import('../src/app/appearance');
    expect(migrateLegacyAppearance(null)).toBeNull();
    expect(
      migrateLegacyAppearance({
        uiTheme: 'paper',
        accent: 'ocean',
        uiFont: 'serif',
        uiScale: 108,
        density: 'spacious',
        radius: 'sharp',
        reducedMotion: true,
      }),
    ).toEqual({
      theme: 'papier',
      scheme: 'light',
      accent: 'ozean',
      font: 'serif',
      textSize: 'large',
      density: 'comfortable',
      corners: 'sharp',
      reducedMotion: true,
    });
    expect(migrateLegacyAppearance({ uiTheme: 'atelier', accent: 'sage' })).toEqual({
      theme: 'atelier',
      scheme: 'dark',
      accent: 'theme',
    });
  });

  it('Seitenleiste und Studio-Panels lassen sich einklappen und mobil gibt es eine feste Aktionsleiste', async () => {
    const el = await visit('/puzzles/train');
    const shell = el.querySelector('.app-shell');
    expect(shell).not.toBeNull();
    const collapseSidebarBtn = el.querySelector<HTMLButtonElement>('button[aria-label="Seitenleiste einklappen"]');
    expect(collapseSidebarBtn).not.toBeNull();
    await act(async () => {
      collapseSidebarBtn!.click();
    });
    expect(shell!.hasAttribute('data-sidebar-collapsed')).toBe(true);
    const reopenSidebarBtn = el.querySelector<HTMLButtonElement>('button[aria-label="Seitenleiste einblenden"]');
    expect(reopenSidebarBtn).not.toBeNull();
    await act(async () => {
      reopenSidebarBtn!.click();
    });
    expect(shell!.hasAttribute('data-sidebar-collapsed')).toBe(false);

    const desk = el.querySelector('.desk');
    expect(desk).not.toBeNull();
    const collapsePanelBtn = el.querySelector<HTMLButtonElement>('button[aria-label="Steuerleiste einklappen"]');
    expect(collapsePanelBtn).not.toBeNull();
    await act(async () => {
      collapsePanelBtn!.click();
    });
    expect(desk!.hasAttribute('data-panel-collapsed')).toBe(true);

    const dock = el.querySelector('.sa-mobile-dock');
    expect(dock).not.toBeNull();
    expect(dock!.querySelector('button[aria-label="Hinweis"]')).not.toBeNull();
    expect(dock!.querySelector('button[aria-label="Lösung zeigen"]')).not.toBeNull();
    expect(errors).toEqual([]);
  });

  it('usePuzzle behält usedHint über mehrzügige Aufgaben bei', async () => {
    const { usePuzzle } = await import('../src/components/usePuzzle');
    const results: { win: boolean; usedHint: boolean }[] = [];
    let latest: ReturnType<typeof usePuzzle> | null = null;
    const multiMovePuzzle = {
      id: 'multi-hint-test',
      fen: '6k1/5ppp/8/8/8/8/5PPP/3R2K1 b - - 0 1',
      // Schwarz spielt h7-h6, Weiß spielt d1-d8+, Schwarz spielt g8-h7, Weiß spielt d8-h8#? Nein, nehmen wir eine echte 2-Zug-Folge:
      // g8h7 ist legal, dann d8d7 etc.
      moves: ['h7h6', 'd1d8', 'g8h7', 'd8d7'],
      rating: 1200,
      themes: ['fork'],
      openings: [],
    };
    function Harness() {
      latest = usePuzzle(multiMovePuzzle, {
        startDelay: 10,
        replyDelay: 10,
        onResult: (win, usedHint) => results.push({ win, usedHint }),
      });
      return null;
    }
    const el = document.createElement('div');
    document.body.appendChild(el);
    await act(async () => {
      root = createRoot(el);
      root.render(<Harness />);
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 40));
    });
    expect(latest!.status).toBe('playing');
    await act(async () => {
      latest!.hint();
    });
    await act(async () => {
      latest!.onMove('d1', 'd8');
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 40));
    });
    await act(async () => {
      latest!.onMove('d8', 'd7');
    });
    expect(latest!.status).toBe('solved');
    expect(results).toEqual([{ win: true, usedHint: true }]);
    expect(errors).toEqual([]);
  });

  it('Verlassen von Taktik entfernt Fokus-Lock und ausgeblendete Partie bleibt in Meine Partien', async () => {
    const { navigate } = await import('../src/design/react/index.ts');
    const { useStore } = await import('../src/lib/store');
    const el = await visit('/puzzles/train', 300);
    expect(el.querySelector('.app-shell')?.hasAttribute('data-focus')).toBe(true);
    expect(el.querySelector('.page-studio')).not.toBeNull();

    // Wechsel zurück auf Startseite: Fokus und preserved .page-studio müssen sauber weg sein
    await act(async () => {
      navigate('/');
      await new Promise((r) => setTimeout(r, 150));
    });
    expect(el.querySelector('.app-shell')?.hasAttribute('data-focus')).toBe(false);
    expect(el.querySelector('.page-studio')).toBeNull();

    // Ausgeblendete Partie verschwindet aus dem Banner und taucht unter /games auf
    await act(async () => {
      useStore.getState().setActiveGame({
        id: 'gdismiss',
        botId: 'lina',
        botElo: 950,
        userColor: 'white',
        tc: 'none',
        assist: true,
        startFen: new Chess().fen(),
        sans: ['e4', 'e5'],
        updatedAt: Date.now(),
      });
      useStore.getState().dismissActiveGame();
      navigate('/games');
      await new Promise((r) => setTimeout(r, 150));
    });
    expect(useStore.getState().activeGame).toBeNull();
    expect(el.textContent).toContain('Unterbrochene Partien');
    expect(el.textContent).toContain('Lina');

    // Endgültig löschen entfernt sie vollständig
    await act(async () => {
      useStore.getState().deletePausedGame('gdismiss');
      await new Promise((r) => setTimeout(r, 100));
    });
    expect(useStore.getState().pausedGames.some((g) => g.id === 'gdismiss')).toBe(false);
    expect(errors).toEqual([]);
  });

  it('Zen-Modus klappt alle Leisten ein und stellt vorherigen Stand wieder her', async () => {
    const layout = await import('../src/lib/useBoardLayout');
    if (layout.isZenState()) layout.toggleZenLayout();
    expect(layout.isZenState()).toBe(false);
    layout.toggleZenLayout();
    expect(layout.isZenState()).toBe(true);
    layout.toggleZenLayout();
    expect(layout.isZenState()).toBe(false);
  });
});
