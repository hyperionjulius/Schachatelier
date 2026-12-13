// Einfache verteilte Wiederholung (SM-2-ähnlich) für Eröffnungslinien und eigene Fehler.

export interface Card {
  due: number; // Zeitstempel
  interval: number; // Tage
  ease: number;
  reps: number;
  lapses: number;
}

const DAY = 86_400_000;

export function newCard(): Card {
  return { due: Date.now(), interval: 0, ease: 2.5, reps: 0, lapses: 0 };
}

/** grade: 0 = falsch, 1 = mit Fehlern, 2 = gut, 3 = perfekt */
export function review(card: Card, grade: 0 | 1 | 2 | 3): Card {
  const c = { ...card };
  if (grade === 0) {
    c.lapses++;
    c.reps = 0;
    c.interval = 0;
    c.ease = Math.max(1.3, c.ease - 0.2);
    c.due = Date.now() + 10 * 60_000; // in 10 Minuten nochmal
    return c;
  }
  if (grade === 1) {
    c.ease = Math.max(1.3, c.ease - 0.15);
    c.interval = Math.max(1, Math.round(c.interval * 0.5));
    c.reps = Math.max(1, c.reps);
  } else {
    c.reps++;
    if (c.reps === 1) c.interval = 1;
    else if (c.reps === 2) c.interval = grade === 3 ? 4 : 3;
    else c.interval = Math.round(c.interval * c.ease * (grade === 3 ? 1.15 : 1));
    c.ease = Math.min(3.0, c.ease + (grade === 3 ? 0.1 : 0));
  }
  c.due = startOfDay(Date.now()) + c.interval * DAY;
  return c;
}

export function isDue(card: Card | undefined, now = Date.now()): boolean {
  return !!card && card.due <= now;
}

export function startOfDay(t: number): number {
  const d = new Date(t);
  d.setHours(4, 0, 0, 0); // neuer Lerntag beginnt um 4 Uhr
  if (d.getTime() > t) d.setDate(d.getDate() - 1);
  return d.getTime();
}

export function masteryLabel(card: Card | undefined): { label: string; level: number } {
  if (!card || card.reps === 0) return { label: 'Neu', level: 0 };
  if (card.interval < 3) return { label: 'Lernend', level: 1 };
  if (card.interval < 14) return { label: 'Gefestigt', level: 2 };
  return { label: 'Gemeistert', level: 3 };
}

export function dueIn(card: Card): string {
  const diff = card.due - Date.now();
  if (diff <= 0) return 'fällig';
  const days = Math.ceil(diff / DAY);
  if (days <= 1) return 'morgen';
  return `in ${days} Tagen`;
}
