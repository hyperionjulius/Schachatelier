// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { COURSES } from '../src/data/courses';
import { fenAfterSans } from '../src/lib/chess';
import { Chess } from 'chess.js';
import {
  analyzeOpeningTheoryWith, buildOpeningIndex, ecoTrainPath, formatMovePreview, normalizeSearch, parseMoveQuery,
  searchCourses, searchOpenings, variationsForCourse, type OpeningEntry,
} from '../src/lib/openings';
import { navigate } from '../src/design/react/index.ts';
import Openings from '../src/pages/Openings';
import CourseDetail from '../src/pages/CourseDetail';
import Explorer from '../src/pages/Explorer';
import LineTrainer from '../src/pages/LineTrainer';
import { OpeningTheoryCard } from '../src/pages/Review';
import { useStore } from '../src/lib/store';

vi.mock('../src/components/Board', () => ({ default: () => null }));
vi.mock('../src/components/MiniBoard', () => ({ default: () => null }));
vi.mock('../src/lib/engine', () => ({
  getEngine: () => ({ stop() {}, search: async () => ({ lines: [] }) }),
}));

const rows: string[][] = JSON.parse(readFileSync(resolve(__dirname, '../public/data/openings.json'), 'utf8'));
const list: OpeningEntry[] = rows.map(([eco, name, en, moves, epd]) => ({ eco, name, en, sans: moves.split(' '), epd }));
const course = (id: string) => COURSES.find((c) => c.id === id)!;

describe('Schreibweisen und Notation', () => {
  it('vereinheitlicht Satzzeichen, Akzente, Umlaute und ß', () => {
    expect(normalizeSearch('  Caro–Kann: RÉTI, Weiß! ÄÖÜ ')).toBe('caro kann reti weiss aou');
    expect(normalizeSearch("King’s Indian")).toBe('kings indian');
  });

  it('liest nummerierte Züge, deutsche Figuren, Schlagzüge und Rochaden', () => {
    expect(parseMoveQuery('1.d4 d5 2.c4')).toEqual(['d4', 'd5', 'c4']);
    expect(parseMoveQuery('1. e4 e5 2. Sf3 Sc6 3.Lc4')).toEqual(['e4', 'e5', 'Nf3', 'Nc6', 'Bc4']);
    expect(parseMoveQuery('Sbd2 Txe1+ Df3 Kd7 0-0-0 bxc6')).toEqual(['Nbd2', 'Rxe1+', 'Qf3', 'Kd7', 'O-O-O', 'bxc6']);
    expect(formatMovePreview(['e4', 'e5', 'Nf3', 'Nc6'], 'de', 3)).toBe('1.e4 e5 2.Sf3 …');
    for (const q of ['', 'C50', 'B12', 'e4 Najdorf', 'e9']) expect(parseMoveQuery(q)).toBeNull();
  });

  it('erkennt alle ausgelieferten Zugfolgen verlustfrei', () => {
    const invalid = list.filter((entry) => parseMoveQuery(entry.sans.join(' '))?.join(' ') !== entry.sans.join(' '));
    expect(invalid).toEqual([]);
  });
});

describe('Gewichtete Suche', () => {
  it.each([
    ['italienisch evans', 'C51'], ['evans italian', 'C51'], ['sizilianisch najdorf', 'B90'],
    ['sicilian najdorf', 'B90'], ['caro kann', 'B10'], ['c50', 'C50'], ['B19 klassisch', 'B19'],
  ])('findet %s', (q, eco) => {
    expect(searchOpenings(list, q, 1)[0]?.eco).toBe(eco);
  });

  it('akzeptiert beide Umschriften von Königsindisch und verlangt jedes Suchwort', () => {
    const expected = searchOpenings(list, 'königsindisch');
    expect(expected.length).toBeGreaterThan(50);
    for (const q of ['konigsindisch', 'koenigsindisch']) expect(searchOpenings(list, q)).toEqual(expected);
    expect(searchOpenings(list, 'italienisch najdorf')).toEqual([]);
  });

  it('priorisiert Code, Grundname, Präfix, Grundnamen-Tokens, dann Varianten nach Tiefe und Name', () => {
    const make = (name: string, depth: number, eco = 'A00') =>
      ({ ...list[0], name, en: name, eco, sans: Array(depth).fill('e4') });
    const ranked = [make('Andere', 9, 'C50'), make('C50', 8), make('C50 Test', 7),
      make('Test C50', 6), make('A: C50', 2), make('B: C50', 2), make('C: C50', 3)];
    expect(searchOpenings([...ranked].reverse(), 'c50')).toEqual(ranked);
  });

  it('vergleicht vollständige Zugpräfixe und begrenzt erst nach dem Sortieren', () => {
    const hits = searchOpenings(list, '1. e4 c5 2. Nf3 d6', 40);
    expect(hits).toHaveLength(40);
    expect(hits.every((e) => e.sans.slice(0, 4).join(' ') === 'e4 c5 Nf3 d6')).toBe(true);
    expect(searchOpenings(list, 'e4 e5 Sf3 Sc6 Lc4')[0].name).toBe('Italienische Partie');
    expect(searchOpenings(list, 'e4 e4')).toEqual([]);
  });

  it('findet Kurse nach Linienname, englischem Namen, ECO-Bereich und Zugfolge', () => {
    expect(searchCourses(COURSES, 'italienisch evans')).toEqual([course('italienisch')]);
    expect(searchCourses(COURSES, 'sicilian najdorf')).toContain(course('najdorf'));
    expect(searchCourses(COURSES, 'b15')).toEqual([course('caro-kann')]);
    expect(searchCourses(COURSES, '1.e4 c5 2.Sf3 d6')).toEqual([course('najdorf')]);
    expect(searchCourses(COURSES, 'koenigsindisch')[0]).toBe(course('koenigsindisch'));
  });
});

describe('ECO-Zuordnung', () => {
  it('vereint Zugpräfix und ECO-Bereich, dedupliziert und sortiert nach Tiefe', () => {
    const hits = variationsForCourse([...list, ...list], course('italienisch'));
    expect(hits.length).toBeGreaterThan(150);
    expect(hits[0].name).toBe('Italienische Partie');
    expect(hits.some((e) => e.eco === 'C54')).toBe(true);
    expect(hits.some((e) => e.eco === 'C57')).toBe(true);
    expect(hits.every((e, i) => !i || e.sans.length >= hits[i - 1].sans.length)).toBe(true);
    expect(new Set(hits.map((e) => e.epd + e.name)).size).toBe(hits.length);
    const rangeOnly = variationsForCourse(list, { ...course('caro-kann'), lines: [] });
    expect(rangeOnly).toHaveLength(list.filter((e) => /^B1\d$/.test(e.eco)).length);
    expect(variationsForCourse(list, { ...course('caro-kann'), eco: '' }).length).toBeGreaterThan(40);
  });

  it('vermeidet fremde Familien bei mehrdeutigen Codes und kurzen Präfixen', () => {
    const london = variationsForCourse(list, course('london'));
    expect(london.length).toBeGreaterThan(15);
    expect(london.every((e) => e.en.includes('London System'))).toBe(true);
    expect(variationsForCourse(list, course('ponziani')).every((e) => e.en.includes('Ponziani'))).toBe(true);
    expect(variationsForCourse(list, course('najdorf')).length).toBeGreaterThan(300);
    expect(variationsForCourse(list, course('spanisch')).length).toBeGreaterThan(150);
  });
});

describe('Theorie-Abgleich einer Partie', () => {
  const index = buildOpeningIndex(rows as [string, string, string, string, string][]);
  const game = (moves: string) => {
    const chess = new Chess();
    const sans = moves.split(' ');
    const fens = [chess.fen()];
    for (const san of sans) {
      chess.move(san);
      fens.push(chess.fen());
    }
    return { sans, fens };
  };

  it('findet Buchende, Abweichung und Theoriefortsetzungen nach 1.e4 e5 2.Sf3 Sc6 3.Lc4 Sf6 4.d3 d6', () => {
    const { sans, fens } = game('e4 e5 Nf3 Nc6 Bc4 Nf6 d3 d6');
    const theory = analyzeOpeningTheoryWith(index, sans, fens, { courses: COURSES });
    expect(theory.lastTheoryPly).toBe(7);
    expect(theory.deviatedMove).toBe('d6');
    expect(theory.opening?.eco).toBe('C55');
    expect(theory.opening?.name).toContain('Italienische Partie');
    const moves = theory.continuations.map((c) => c.san);
    expect(moves).toEqual(expect.arrayContaining(['Bc5', 'Be7', 'h6']));
    expect(moves).not.toContain('d6');
    for (const c of theory.continuations) {
      // Jede Variante setzt die gespielte Buchstrecke fort und ist auf dem Brett spielbar.
      expect(c.moves.slice(0, 8)).toEqual([...sans.slice(0, 7), c.san]);
      expect(() => game(c.moves.join(' '))).not.toThrow();
      expect(c.name).toBeTruthy();
      expect(c.variantsCount).toBeGreaterThan(0);
    }
    expect(theory.continuations.find((c) => c.san === 'Bc5')?.name).toContain('Giuoco Pianissimo');
  });

  it('wählt den passenden Kurs samt Linie und bevorzugt bei Gleichstand die eigene Seite', () => {
    const { sans, fens } = game('e4 e5 Nf3 Nc6 Bc4 Nf6 d3 d6');
    const white = analyzeOpeningTheoryWith(index, sans, fens, { courses: COURSES, side: 'white' });
    expect(white.matchingCourse).not.toBeNull();
    expect(white.matchingCourse!.eco).toMatch(/C5|C20/);
    expect(white.matchingCourse!.lines.some((l) => l.id === white.matchingLineId)).toBe(true);
    const offBook = analyzeOpeningTheoryWith(index, ['a3', 'h6'], game('a3 h6').fens, { courses: COURSES });
    expect(offBook.matchingCourse).toBeNull();
  });

  it('bleibt bei einer reinen Buchpartie ohne Abweichung und baut Trainer-Links', () => {
    const { sans, fens } = game('e4 e5 Nf3 Nc6 Bc4');
    const theory = analyzeOpeningTheoryWith(index, sans, fens, { courses: COURSES });
    expect(theory.lastTheoryPly).toBe(5);
    expect(theory.deviatedMove).toBeNull();
    expect(theory.opening?.name).toBe('Italienische Partie');
    expect(theory.continuations.length).toBeGreaterThanOrEqual(3);
    expect(theory.continuations.length).toBeLessThanOrEqual(6);
    const path = ecoTrainPath(['e4', 'e5', 'O-O'], 'Test: A', 'black', 'C50');
    const query = new URLSearchParams(path.split('?')[1]);
    expect(query.get('ecoMoves')).toBe('e4 e5 O-O');
    expect(query.get('ecoName')).toBe('Test: A');
    expect(query.get('side')).toBe('black');
    expect(query.get('eco')).toBe('C50');
  });
});

describe('Varianten öffnen', () => {
  const host = document.createElement('div');
  let root: ReturnType<typeof createRoot>;
  function setup() {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.stubGlobal('scrollTo', vi.fn());
    const fetch = vi.fn(async (url: string) => ({
      ok: true,
      json: async () => url.includes('openings.json') ? rows : {
        data: { moves: [{ uci: 'f1c4', san: 'Bc4', white: 6, draws: 2, black: 2 }] },
      },
    }));
    vi.stubGlobal('fetch', fetch);
    root = createRoot(host);
    return fetch;
  }
  afterEach(async () => {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  });
  async function type(text: string) {
    const input = (host.querySelector('input[type="search"]') ?? host.querySelector('input')) as HTMLInputElement;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, text);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
  }
  async function click(label: string) {
    const target = [...host.querySelectorAll('button, label')].find((b) => b.textContent?.trim() === label) as HTMLElement | undefined;
    expect(target, label).toBeDefined();
    await act(async () => target!.click());
  }

  it('öffnet Suchtreffer im Baum, reagiert auf ECO-Links und liest beide Serverquellen', async () => {
    const fetch = setup();
    await act(async () => root.render(createElement(Openings)));
    await type('e4 c5');
    expect(host.querySelectorAll('.eco-row')).toHaveLength(40);
    await type('italienisch evans');
    await click('Im Baum');
    expect(new URLSearchParams(location.search).get('moves')).toBe('e4 e5 Nf3 Nc6 Bc4 Bc5 b4');
    await act(async () => root.render(createElement(Explorer)));
    expect(host.querySelector('h3')?.textContent).toContain('Evans');
    await act(async () => navigate('/explorer?eco=C50'));
    expect(host.querySelector('h3')?.textContent).toBe('Italienische Partie');
    await act(async () => navigate('/explorer?moves=e4%20e4'));
    expect(host.querySelector('h3')?.textContent).toBe('Ausgangsstellung');
    await act(async () => navigate('/explorer?moves=e4%20e5%20Sf3%20Sc6'));
    for (const label of ['Masters', 'Lichess']) {
      await click(label);
      expect(fetch.mock.calls.at(-1)?.[0]).toContain('&db=' + label.toLowerCase());
      expect(host.querySelector('.opening-outcomes')?.getAttribute('aria-label')).toContain('Weiß 60 %');
    }
  });

  it('filtert im Kurs und startet die exakte Stellung mit gewählter Farbe', async () => {
    setup();
    await act(async () => root.render(createElement(CourseDetail, { id: 'italienisch' })));
    expect(host.querySelectorAll('.eco-row')).toHaveLength(25);
    await click('Weitere anzeigen');
    expect(host.querySelectorAll('.eco-row')).toHaveLength(50);
    await click('♚ Schwarz');
    await type('evans');
    await click('Gegen Bot');
    const query = new URLSearchParams(location.search);
    expect(location.pathname).toBe('/play/coach');
    expect(query.get('color')).toBe('black');
    expect(query.get('fen')).toBe(fenAfterSans(['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'b4']));
  });

  it('übt eine ECO-Variante direkt im Linientrainer, ohne den Kursfortschritt zu verändern', async () => {
    setup();
    await act(async () => root.render(createElement(CourseDetail, { id: 'italienisch' })));
    await click('♚ Schwarz');
    await type('evans');
    const train = [...host.querySelectorAll('.eco-row button')].find((b) => b.textContent?.trim() === 'Üben') as HTMLElement;
    await act(async () => train.click());
    const query = new URLSearchParams(location.search);
    expect(location.pathname).toBe('/openings-train');
    expect(query.get('ecoMoves')).toBe('e4 e5 Nf3 Nc6 Bc4 Bc5 b4');
    expect(query.get('side')).toBe('black');
    expect(query.get('ecoName')).toContain('Evans');
    const before = useStore.getState().lines;
    await act(async () => root.render(createElement(LineTrainer)));
    expect(host.textContent).toContain('Evans');
    expect(host.textContent).toContain(query.get('eco'));
    expect(host.textContent).not.toContain('Variante nicht lesbar');
    expect(useStore.getState().lines).toBe(before);
    // Unlesbare Züge kürzen die Linie; ganz ohne gültigen Zug erscheint ein Hinweis statt eines fremden Kurses.
    const open = async (url: string) => {
      await act(async () => navigate(url));
      await act(async () => root.render(createElement('div')));
      await act(async () => root.render(createElement(LineTrainer)));
    };
    await open('/openings-train?ecoMoves=1.e4%20e5%202.Sf3%20Zz9&ecoName=Kurz&side=white');
    expect(host.textContent).toContain('Kurz');
    expect(host.textContent).toContain('0/2');
    await open('/openings-train?ecoMoves=Zz9&ecoName=Kaputt&side=white');
    expect(host.textContent).toContain('Variante nicht lesbar');
    expect(host.textContent).not.toContain('Eröffnungs-Grundlagen');
  });

  it('zeigt in der Partieanalyse Buchende, Abweichung und übbare Theorievarianten', async () => {
    setup();
    const chess = new Chess();
    const sans = 'e4 e5 Nf3 Nc6 Bc4 Nf6 d3 d6'.split(' ');
    const fens = [chess.fen(), ...sans.map((san) => (chess.move(san), chess.fen()))];
    const theory = analyzeOpeningTheoryWith(buildOpeningIndex(rows as [string, string, string, string, string][]), sans, fens, { courses: COURSES, side: 'black' });
    const onJump = vi.fn();
    await act(async () => root.render(createElement(OpeningTheoryCard, { theory, side: 'black', notation: 'de', onJump })));
    expect(host.textContent).toContain('Theorie bis Zug 4');
    expect(host.textContent).toContain('4…Lc5');
    await click('Abweichung: 4…d6');
    expect(onJump).toHaveBeenCalledWith(7);
    const rows3 = host.querySelectorAll('[role="group"]');
    expect(rows3.length).toBe(3);
    await act(async () => (rows3[0].querySelector('button') as HTMLElement).click());
    const query = new URLSearchParams(location.search);
    expect(location.pathname).toBe('/openings-train');
    expect(query.get('ecoMoves')?.startsWith('e4 e5 Nf3 Nc6 Bc4 Nf6 d3 ')).toBe(true);
    expect(query.get('side')).toBe('black');
    await click(`Kurs „${theory.matchingCourse!.name}“ üben`);
    expect(new URLSearchParams(location.search).get('course')).toBe(theory.matchingCourse!.id);
    expect(new URLSearchParams(location.search).get('line')).toBe(theory.matchingLineId);
  });

  it('grenzt Sizilianisch auf die benannten Najdorf-Varianten ein', async () => {
    setup();
    await act(async () => root.render(createElement(CourseDetail, { id: 'najdorf' })));
    await click('Nur Najdorf');
    await click('Alle anzeigen');
    const hits = [...host.querySelectorAll('.eco-row')];
    expect(hits.length).toBeGreaterThan(25);
    expect(hits.every((row) => row.textContent?.includes('Najdorf'))).toBe(true);
  });
});
