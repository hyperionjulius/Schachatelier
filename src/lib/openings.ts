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

export interface OpeningIndex {
  byEpd: Map<string, OpeningEntry>;
  root: TrieNode;
  list: OpeningEntry[];
}

/** Baut Stellungsindex und Zugbaum aus den Rohzeilen von openings.json. */
export function buildOpeningIndex(raw: [string, string, string, string, string][]): OpeningIndex {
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
}

let loaded: Promise<OpeningIndex> | null = null;

export function loadOpenings() {
  loaded ??= fetch(`${import.meta.env.BASE_URL}data/openings.json`)
    .then((r) => {
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.json() as Promise<[string, string, string, string, string][]>;
    })
    .then(buildOpeningIndex)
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

// ---------- Theorie-Abgleich einer Partie ----------

export interface TheoryContinuation {
  /** Theoriezug an der Abweichungsstelle */
  san: string;
  /** Name der Variante, die diesen Zug am besten vertritt */
  name: string;
  eco: string;
  /** Vollständige Zugfolge der Variante ab der Grundstellung (zum Drillen) */
  moves: string[];
  /** Anzahl benannter ECO-Varianten hinter diesem Zug */
  variantsCount: number;
}

export interface OpeningTheory {
  /** Letzter Halbzug, der noch im ECO-Buch steht (0 = Grundstellung) */
  lastTheoryPly: number;
  /** Tiefste benannte Eröffnung bis zu diesem Halbzug */
  opening: OpeningEntry | null;
  /** Erster Partiezug außerhalb des Buchs, falls die Partie weiterging */
  deviatedMove: string | null;
  /** Theoriefortsetzungen ab der Abweichungsstelle, häufigste zuerst */
  continuations: TheoryContinuation[];
  /** Passender kuratierter Kurs (mit der am besten passenden Linie) */
  matchingCourse: Course | null;
  matchingLineId: string | null;
}

const stripCheck = (san: string) => san.replace(/[+#]$/, '');

function trieChild(node: TrieNode, san: string): TrieNode | undefined {
  return node.children.get(san) ?? node.children.get(stripCheck(san)) ??
    [...node.children.values()].find((c) => stripCheck(c.san) === stripCheck(san));
}

function walk(root: TrieNode, sans: string[]): TrieNode | undefined {
  let node: TrieNode | undefined = root;
  for (const san of sans) {
    node = node && trieChild(node, san);
    if (!node) return undefined;
  }
  return node;
}

const DRILL_PLIES = 16;

/** Hauptlinie hinter einem Zug: folgt jeweils dem Ast mit den meisten Varianten. */
function representative(child: TrieNode): { named: OpeningEntry; drill: OpeningEntry } | null {
  let named: OpeningEntry | undefined;
  let drill: OpeningEntry | undefined;
  for (let node: TrieNode | undefined = child; node;) {
    if (node.entry) {
      named ??= node.entry;
      if (!drill || node.entry.sans.length <= DRILL_PLIES) drill = node.entry;
      if (node.entry.sans.length >= DRILL_PLIES) break;
    }
    let next: TrieNode | undefined;
    for (const c of node.children.values()) if (!next || c.count > next.count) next = c;
    node = next;
  }
  return named && drill ? { named, drill } : null;
}

function sharedPlies(a: string[], b: string[]) {
  let n = 0;
  while (n < a.length && n < b.length && stripCheck(a[n]) === stripCheck(b[n])) n++;
  return n;
}

/** Kuratierter Kurs mit der längsten gemeinsamen Zugfolge; ECO-Bereich und Seite entscheiden Gleichstände. */
export function matchCourse(courses: Course[], sans: string[], eco?: string, side?: Course['side']):
  { course: Course; lineId: string; plies: number } | null {
  let best: { course: Course; lineId: string; plies: number; score: number } | null = null;
  for (const course of courses) {
    const ecoHit = !!eco && ecoCodes(course.eco).includes(eco);
    for (const line of course.lines) {
      let lineMoves: string[];
      try {
        lineMoves = lineSans(line.pgn);
      } catch {
        continue;
      }
      const plies = sharedPlies(sans, lineMoves);
      // Zwei gemeinsame Züge reichen nur, wenn auch der ECO-Code passt.
      if (plies < (ecoHit ? 2 : 4)) continue;
      const score = plies + (ecoHit ? 0.5 : 0) + (side && course.side === side ? 0.25 : 0);
      if (!best || score > best.score) best = { course, lineId: line.id, plies, score };
    }
  }
  return best && { course: best.course, lineId: best.lineId, plies: best.plies };
}

/** Rein rechnender Kern von analyzeOpeningTheory (testbar ohne Netz). */
export function analyzeOpeningTheoryWith(
  index: OpeningIndex,
  sans: string[],
  fens: string[],
  options: { side?: Course['side']; courses?: Course[]; limit?: number } = {},
): OpeningTheory {
  const { byEpd, root } = index;
  const plies = Math.min(sans.length, Math.max(0, fens.length - 1));
  let trieDepth = 0;
  for (let node: TrieNode | undefined = root; trieDepth < plies;) {
    node = trieChild(node, sans[trieDepth]);
    if (!node) break;
    trieDepth++;
  }
  // Zugumstellungen: eine spätere bekannte Stellung zählt ebenfalls als Theorie.
  let lastTheoryPly = trieDepth;
  for (let k = plies; k > trieDepth; k--) {
    if (byEpd.has(epd(fens[k]))) {
      lastTheoryPly = k;
      break;
    }
  }

  let opening: OpeningEntry | null = null;
  for (let k = lastTheoryPly; k >= 0 && !opening; k--) {
    opening = (fens[k] && byEpd.get(epd(fens[k]))) || walk(root, sans.slice(0, k))?.entry || null;
  }

  const atEpd = lastTheoryPly > trieDepth ? byEpd.get(epd(fens[lastTheoryPly])) : undefined;
  const node = atEpd ? walk(root, atEpd.sans) : walk(root, sans.slice(0, lastTheoryPly));
  const prefix = sans.slice(0, lastTheoryPly);
  const continuations: TheoryContinuation[] = [];
  for (const child of [...(node?.children.values() ?? [])].sort((a, b) => b.count - a.count)) {
    const rep = representative(child);
    if (!rep) continue;
    // Bei Zugumstellung die Partiezüge behalten und nur die Theorie anhängen.
    const tail = rep.drill.sans.slice(atEpd ? atEpd.sans.length : lastTheoryPly);
    continuations.push({
      san: child.san,
      name: rep.named.name,
      eco: rep.named.eco,
      moves: [...prefix, ...tail],
      variantsCount: child.count,
    });
    if (continuations.length >= (options.limit ?? 6)) break;
  }

  const match = matchCourse(options.courses ?? allCourses(), sans.slice(0, Math.max(lastTheoryPly + 1, 2)),
    opening?.eco, options.side);
  return {
    lastTheoryPly,
    opening,
    deviatedMove: lastTheoryPly < plies ? sans[lastTheoryPly] : null,
    continuations,
    matchingCourse: match?.course ?? null,
    matchingLineId: match?.lineId ?? null,
  };
}

/**
 * Gleicht eine Partie mit dem ECO-Buch ab: wie weit sie Theorie war, wo sie abwich
 * und welche Theorievarianten an dieser Stelle möglich gewesen wären.
 * `fens` beginnt mit der Grundstellung (Länge = sans.length + 1).
 */
export async function analyzeOpeningTheory(
  sans: string[],
  fens: string[],
  options: { side?: Course['side']; courses?: Course[]; limit?: number } = {},
): Promise<OpeningTheory> {
  return analyzeOpeningTheoryWith(await loadOpenings(), sans, fens, options);
}

/** Link in den Linientrainer für eine beliebige ECO-Variante. */
export function ecoTrainPath(moves: string[], name: string, side: Course['side'], eco?: string, mode: 'learn' | 'review' = 'learn') {
  const params = new URLSearchParams({ ecoMoves: moves.join(' '), ecoName: name, side, mode });
  if (eco) params.set('eco', eco);
  return `/openings-train?${params}`;
}

export function allCourses(): Course[] {
  return [...COURSES, ...useStore.getState().customCourses];
}

export function findCourse(id: string): Course | undefined {
  return allCourses().find((c) => c.id === id);
}
