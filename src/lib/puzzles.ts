import type { Puzzle } from './types';

type Raw = [string, string, string, number, string, string?];

const cache = new Map<number, Promise<Puzzle[]>>();
let indexPromise: Promise<{ bands: Record<string, number>; themes: Record<string, number>; total: number }> | null = null;

const BASE = import.meta.env.BASE_URL;

export function bandOf(r: number) {
  return Math.max(400, Math.min(2900, Math.floor(r / 100) * 100));
}

function parse(r: Raw): Puzzle {
  return { id: r[0], fen: r[1], moves: r[2].split(' '), rating: r[3], themes: r[4].split(' '), openings: r[5] ? r[5].split(' ') : [] };
}

export function loadBand(band: number): Promise<Puzzle[]> {
  const b = bandOf(band);
  if (!cache.has(b)) {
    const p = fetch(`${BASE}puzzles/r${b}.json`)
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json() as Promise<Raw[]>;
      })
      .then((list) => list.map(parse))
      .catch((err) => {
        cache.delete(b);
        throw err;
      });
    cache.set(b, p);
  }
  return cache.get(b)!;
}

export function loadIndex() {
  if (!indexPromise) {
    indexPromise = fetch(`${BASE}puzzles/index.json`)
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .catch((err) => {
        indexPromise = null;
        throw err;
      });
  }
  return indexPromise;
}

export interface PickOptions {
  rating: number;
  theme?: string;
  opening?: string;
  exclude: Set<string>;
  spread?: number;
}

/** Wählt eine passende Aufgabe nahe der Zielwertung, optional nach Thema/Eröffnung gefiltert. */
export async function pickPuzzle(o: PickOptions): Promise<Puzzle | null> {
  const spread = o.spread ?? 100;
  const center = bandOf(o.rating);
  const prefixes = o.opening ? o.opening.split('|') : [];
  const order = [0, -100, 100, -200, 200, -300, 300, -400, 400, -600, 600, -800, 800, -1000, 1000];
  for (const off of order) {
    const band = center + off;
    if (band < 400 || band > 2900) continue;
    const list = await loadBand(band);
    const filtered = list.filter(
      (p) => !o.exclude.has(p.id) && (!o.theme || p.themes.includes(o.theme)) && (!prefixes.length || p.openings.some((t) => prefixes.some((pre) => t.startsWith(pre)))),
    );
    if (!filtered.length) continue;
    const near = filtered.filter((p) => Math.abs(p.rating - o.rating) <= spread + Math.abs(off));
    const pool = near.length ? near : filtered;
    // Bänder sind nach Nähe sortiert – das erste mit Treffern gewinnt
    return pool[Math.floor(Math.random() * pool.length)];
  }
  return null;
}

/** Deterministische Tagesaufgabe */
export async function dailyPuzzle(rating: number): Promise<Puzzle> {
  const d = new Date();
  const seed = d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();
  const band = bandOf(Math.max(800, Math.min(2200, rating + 100)));
  const list = await loadBand(band);
  const good = list.filter((p) => p.themes.some((t) => ['sacrifice', 'mateIn2', 'mateIn3', 'quietMove', 'deflection', 'attraction', 'discoveredAttack', 'fork'].includes(t)));
  const pool = good.length ? good : list;
  return pool[(seed * 2654435761) % pool.length];
}

/** Lädt mehrere Bänder (z. B. für Eröffnungs- oder Sturm-Sitzungen) */
export async function loadRange(from: number, to: number): Promise<Puzzle[]> {
  const out: Puzzle[] = [];
  for (let b = bandOf(from); b <= bandOf(to); b += 100) out.push(...(await loadBand(b)));
  return out;
}
