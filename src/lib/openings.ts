import { epd } from './chess';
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
    .then((r) => r.json() as Promise<[string, string, string, string, string][]>)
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
    });
  return loaded;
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
