import { useSyncExternalStore } from 'react';

/*
 * Kleiner Router auf Basis der History-API (wie in Klangraum).
 * Früher lief die App über Hash-Adressen (#/aufgaben). Auf dem iPhone ist jeder Hash-Wechsel eine echte
 * Navigation, die durch die Web-App-Hülle von iOS läuft – dabei wurde der Bildschirm bei jedem Tab-Wechsel
 * kurz schwarz. pushState ändert nur die Adresse, ohne Navigation.
 * Alte Links und Lesezeichen mit #/… werden beim Start und bei Hash-Änderungen übernommen.
 */

interface NavState {
  idx: number;
}

const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function currentIdx(): number {
  return (history.state as NavState | null)?.idx ?? 0;
}

/** #/pfad?x=1 aus alten Links in eine normale Adresse umwandeln */
function adoptHash() {
  if (!location.hash.startsWith('#/')) return false;
  history.replaceState({ idx: currentIdx() } satisfies NavState, '', location.hash.slice(1));
  return true;
}

function getUrl(): string {
  return location.pathname + location.search;
}

if (typeof window !== 'undefined') {
  adoptHash();
  if (!Number.isInteger((history.state as NavState | null)?.idx)) history.replaceState({ idx: 0 } satisfies NavState, '');
  history.scrollRestoration = 'manual';
  window.addEventListener('popstate', emit);
  window.addEventListener('hashchange', () => {
    adoptHash();
    emit();
  });
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function useRoute(): { path: string; query: URLSearchParams; url: string } {
  // Hash-Adressen (z. B. aus alten Links) gelten, bis adoptHash sie umgeschrieben hat
  const url = useSyncExternalStore(subscribe, () => (location.hash.startsWith('#/') ? location.hash.slice(1) : getUrl()));
  const [path, qs] = url.split('?');
  return { path: path || '/', query: new URLSearchParams(qs ?? ''), url };
}

/** Zu einer Seite wechseln. Mit keepScroll bleibt die Scrollposition stehen (die App stellt sie für Hauptseiten selbst wieder her). */
export function navigate(to: string, opts: { replace?: boolean; keepScroll?: boolean } = {}) {
  if (to === getUrl() && !location.hash) return;
  const idx = currentIdx();
  if (opts.replace) history.replaceState({ idx } satisfies NavState, '', to);
  else history.pushState({ idx: idx + 1 } satisfies NavState, '', to);
  emit();
  if (!opts.keepScroll) window.scrollTo({ top: 0 });
}

/** Eine Seite zurück – oder zur übergeordneten Seite, wenn die App direkt hier geöffnet wurde */
export function goBack(fallback: string) {
  if (currentIdx() > 0) history.back();
  else navigate(fallback, { replace: true });
}

/** Pfadvergleich mit Parametern, z. B. match('/openings/:id', '/openings/italian') */
export function match(pattern: string, path: string): Record<string, string> | null {
  const p = pattern.split('/').filter(Boolean);
  const a = path.split('/').filter(Boolean);
  if (p.length !== a.length) return null;
  const params: Record<string, string> = {};
  for (let i = 0; i < p.length; i++) {
    if (p[i].startsWith(':')) params[p[i].slice(1)] = decodeURIComponent(a[i]);
    else if (p[i] !== a[i]) return null;
  }
  return params;
}
