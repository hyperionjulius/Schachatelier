import { useEffect, useState } from 'react';
import { epd, formatSan, type Notation } from './chess';
import { lineSans } from './coursePgn';
import { COURSES } from '../data/courses';
import { useStore } from './store';
import type { Course } from './types';

export interface OpeningEntry {
  eco: string;
  name: string;
  en: string;
  sans: string[];
  epd: string;
}

export interface TrieNode {
  san: string;
  children: Map<string, TrieNode>;
  entry?: OpeningEntry;
  count: number; // Anzahl benannter Varianten darunter
}

let loaded: Promise<{ byEpd: Map<string, OpeningEntry>; root: TrieNode; list: OpeningEntry[] }> | null = null;

export function loadOpenings() {
  loaded ??= fetch(`${import.meta.env.BASE_URL}data/openings.json`)
    .then((r) => {
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.json() as Promise<[string, string, string, string, string][]>;
    })
    .then((raw) => {
      const byEpd = new Map<string, OpeningEntry>();
      const root: TrieNode = { san: '', children: new Map(), count: 0 };
      const list: OpeningEntry[] = [];
      for (const [eco, name, en, sanStr, e] of raw) {
        const entry: OpeningEntry = { eco, name, en, sans: sanStr.split(' '), epd: e };
        list.push(entry);
        const prev = byEpd.get(e);
        if (!prev || prev.sans.length > entry.sans.length) byEpd.set(e, entry);
        let node = root;
        node.count++;
        for (const s of entry.sans) {
          let child = node.children.get(s);
          if (!child) {
            child = { san: s, children: new Map(), count: 0 };
            node.children.set(s, child);
          }
          child.count++;
          node = child;
        }
        if (!node.entry || node.entry.name.length > entry.name.length) node.entry = entry;
      }
      return { byEpd, root, list };
    })
    .catch((error) => {
      loaded = null;
      throw error;
    });
  return loaded;
}

export function useOpeningData() {
  const [data, setData] = useState<Awaited<ReturnType<typeof loadOpenings>> | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    void loadOpenings().then(
      (value) => { if (active) setData(value); },
      () => { if (active) setFailed(true); },
    );
    return () => { active = false; };
  }, []);
  return { data, failed };
}

export function normalizeSearch(text: string): string {
  return text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/ß/g, 'ss')
    .replace(/['’]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

function spellings(text: string): string[] {
  const plain = normalizeSearch(text);
  const expanded = normalizeSearch(text.replace(/ä/gi, 'ae').replace(/ö/gi, 'oe').replace(/ü/gi, 'ue'));
  return plain === expanded ? [plain] : [plain, expanded];
}

const pieces: Record<string, string> = { S: 'N', L: 'B', T: 'R', D: 'Q' };

/** Prüft die Schreibweise. Der Explorer prüft verlinkte Züge zusätzlich auf dem Brett. */
export function parseMoveQuery(query: string): string[] | null {
  const tokens = query.replace(/\b\d+\.+/g, ' ').trim().split(/\s+/);
  const moves: string[] = [];
  for (const token of tokens) {
    let san = token.replace(/[!?]+$/, '').replace(/0/g, 'O');
    if (/^o-o(-o)?[+#]?$/i.test(san)) san = san.toUpperCase();
    else if (/^(?:[a-h]x)?[a-h][1-8](?:=[QRBNDTLS])?[+#]?$/.test(san)) {
      san = san.replace(/[DTLS]/, (p) => pieces[p]);
    } else if (/^[KQRBNDTLS][a-h]?[1-8]?x?[a-h][1-8][+#]?$/i.test(san)) {
      const piece = san[0].toUpperCase();
      san = (pieces[piece] ?? piece) + san.slice(1).toLowerCase();
    } else return null;
    moves.push(san);
  }
  return moves;
}

export function formatMovePreview(sans: string[], notation: Notation, maxPlies = sans.length): string {
  const moves = sans.slice(0, maxPlies).map((san, i) =>
    (i % 2 ? '' : `${i / 2 + 1}.`) + formatSan(san, notation));
  return moves.join(' ') + (sans.length > maxPlies ? ' …' : '');
}

function startsWithMoves(sans: string[], prefix: string[]) {
  return prefix.length <= sans.length && prefix.every((move, i) =>
    move === sans[i] || move === sans[i].replace(/[+#]$/, ''));
}

interface SearchFields {
  bases: string[];
  full: string;
  codes: string[];
}

function fields(names: string[], codes: string[], extra: string): SearchFields {
  return {
    bases: names.flatMap((name) => spellings(name.split(':')[0])),
    full: spellings([...names, ...codes, extra].join(' ')).join(' '),
    codes,
  };
}

function textScore({ bases, full, codes }: SearchFields, q: string, tokens: string[]) {
  if (codes.includes(q.toUpperCase())) return 1000;
  if (bases.includes(q)) return 900;
  if (bases.some((base) => base.startsWith(q))) return 700;
  if (bases.some((base) => tokens.every((t) => base.includes(t)))) return 500;
  return tokens.every((t) => full.includes(t)) ? 300 : 0;
}

const collator = new Intl.Collator('de');
function byDepth(a: OpeningEntry, b: OpeningEntry) {
  return a.sans.length - b.sans.length || collator.compare(a.name, b.name);
}

const entryFields = new WeakMap<OpeningEntry, SearchFields>();

export function searchOpenings(list: OpeningEntry[], query: string, limit = list.length): OpeningEntry[] {
  const moves = parseMoveQuery(query);
  const q = normalizeSearch(query);
  if (!q) return query.trim() ? [] : list.slice(0, limit);
  if (moves) return list.filter((entry) => startsWithMoves(entry.sans, moves)).sort(byDepth).slice(0, limit);
  const tokens = q.split(' ');
  const hits: { entry: OpeningEntry; score: number }[] = [];
  for (const entry of list) {
    let index = entryFields.get(entry);
    if (!index) {
      index = fields([entry.name, entry.en], [entry.eco], moveTerms(entry.sans));
      entryFields.set(entry, index);
    }
    const score = textScore(index, q, tokens);
    if (score) hits.push({ entry, score });
  }
  return hits.sort((a, b) => b.score - a.score || byDepth(a.entry, b.entry))
    .slice(0, limit).map(({ entry }) => entry);
}

function ecoCodes(eco: string): string[] {
  const codes: string[] = [];
  for (const [, letter, first, last] of eco.toUpperCase().matchAll(/([A-E])(\d\d)(?:\s*[-–—]\s*\1?(\d\d))?/g)) {
    for (let i = Number(first); i <= Number(last ?? first); i++) codes.push(letter + String(i).padStart(2, '0'));
  }
  return codes;
}

function moveTerms(sans: string[]) {
  const moves = sans.join(' ');
  return moves + ' ' + formatSan(moves, 'de');
}

const courseFields = new WeakMap<Course, { sans: string[]; index: SearchFields }[]>();

function indexCourse(course: Course) {
  const cached = courseFields.get(course);
  if (cached) return cached;
  const codes = ecoCodes(course.eco);
  const names = [course.name, ...(course.puzzleTag?.split('|') ?? [])];
  const lines = course.lines.map((line) => {
    const sans = lineSans(line.pgn);
    return { sans, index: fields(names, codes, line.name + ' ' + moveTerms(sans)) };
  });
  if (!lines.length) lines.push({ sans: [], index: fields(names, codes, '') });
  courseFields.set(course, lines);
  return lines;
}

export function searchCourses(courses: Course[], query: string): Course[] {
  const q = normalizeSearch(query);
  if (!q) return query.trim() ? [] : courses;
  const moves = parseMoveQuery(query);
  const tokens = q.split(' ');
  return courses.map((course) => {
    let score = 0;
    let depth = Infinity;
    // Suchwörter aus verschiedenen Linien dürfen keinen gemeinsamen Treffer ergeben.
    for (const { sans, index } of indexCourse(course)) {
      const rank = moves ? Number(startsWithMoves(sans, moves)) : textScore(index, q, tokens);
      if (rank > score || (rank === score && sans.length < depth)) {
        score = rank;
        depth = sans.length;
      }
    }
    return { course, score, depth };
  }).filter((hit) => hit.score).sort((a, b) =>
    b.score - a.score || a.depth - b.depth || collator.compare(a.course.name, b.course.name))
    .map(({ course }) => course);
}

export function coursePrefix(course: Course): string[] {
  const lines = course.lines.map((line) => lineSans(line.pgn));
  const first = lines[0] ?? [];
  let length = 0;
  while (length < first.length && lines.every((line) => line[length] === first[length])) length++;
  return first.slice(0, length);
}

export function variationsForCourse(list: OpeningEntry[], course: Course): OpeningEntry[] {
  const codes = new Set(ecoCodes(course.eco));
  const common = coursePrefix(course);
  const prefixes = common.length >= 2 ? [common] :
    course.lines.map((line) => lineSans(line.pgn).slice(0, 5)).filter((line) => line.length >= 2);
  const seen = new Set<string>();
  return list.filter((entry) => {
    // Diese Kurse teilen ihren ECO-Code oder Zuganfang mit anderen Eröffnungsfamilien.
    let matches = codes.has(entry.eco) || prefixes.some((prefix) => startsWithMoves(entry.sans, prefix));
    if (!course.custom) {
      if (course.id === 'london') matches = entry.en.includes('London System');
      if (course.id === 'ponziani') matches = entry.en.startsWith('Ponziani Opening');
      if (course.id === 'slawisch-schwarz') matches = codes.has(entry.eco) || startsWithMoves(entry.sans, ['d4', 'd5', 'c4', 'c6']);
      if (course.id === 'koenigsindisch') matches = codes.has(entry.eco) || entry.en.startsWith("King's Indian Defense");
    }
    const key = entry.epd + '|' + entry.name;
    if (!matches || seen.has(key)) return false;
    seen.add(key);
    return true;
  }).sort(byDepth);
}

/** Name der Eröffnung für eine Zugfolge (sucht die tiefste bekannte Stellung) */
export async function identifyOpening(fens: string[]): Promise<OpeningEntry | null> {
  const { byEpd } = await loadOpenings();
  for (let i = fens.length - 1; i >= 0; i--) {
    const hit = byEpd.get(epd(fens[i]));
    if (hit) return hit;
  }
  return null;
}

export function allCourses(): Course[] {
  return [...COURSES, ...useStore.getState().customCourses];
}

export function findCourse(id: string): Course | undefined {
  return allCourses().find((c) => c.id === id);
}
