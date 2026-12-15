// Automatisch kopiert aus Designregeln/kit (Version 1.0.0) – nicht hier bearbeiten
import { useMemo, useSyncExternalStore, type MouseEvent } from 'react';

/*
 * Museion – History-API-Router.
 * Nutzt pushState/replaceState ohne Seitenwechsel, merkt sich die Scrollposition je Verlaufseintrag
 * und übernimmt alte #/pfad-Links automatisch.
 */

interface NavState {
  idx: number;
}

export interface NavigateOptions {
  replace?: boolean;
  keepScroll?: boolean;
}

export interface RouteState {
  path: string;
  query: URLSearchParams;
  url: string;
}

const listeners = new Set<() => void>();
const scrollPositions = new Map<number, number>();

function emit(): void {
  for (const listener of listeners) listener();
}

function currentIdx(): number {
  if (typeof history === 'undefined') return 0;
  const idx = (history.state as NavState | null)?.idx;
  return typeof idx === 'number' && Number.isInteger(idx) ? idx : 0;
}

function getUrl(): string {
  if (typeof location === 'undefined') return '/';
  if (location.hash.startsWith('#/')) return location.hash.slice(1);
  return location.pathname + location.search;
}

/** Wandelt alte Hash-Adressen (#/pfad?x=1) in reguläre Pfade um. */
function adoptHash(): boolean {
  if (typeof location === 'undefined' || !location.hash.startsWith('#/')) return false;
  history.replaceState({ idx: currentIdx() } satisfies NavState, '', location.hash.slice(1));
  return true;
}

if (typeof window !== 'undefined') {
  adoptHash();
  if (!Number.isInteger((history.state as NavState | null)?.idx)) {
    history.replaceState({ idx: 0 } satisfies NavState, '');
  }
  history.scrollRestoration = 'manual';

  window.addEventListener('popstate', () => {
    emit();
    const y = scrollPositions.get(currentIdx()) ?? 0;
    // Nach dem Rendern an die gemerkte Scrollposition zurückspringen
    requestAnimationFrame(() => requestAnimationFrame(() => window.scrollTo(0, y)));
  });

  window.addEventListener('hashchange', () => {
    if (adoptHash()) emit();
  });
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Wechselt zu einer Adresse innerhalb der App. */
export function navigate(to: string, options: NavigateOptions = {}): void {
  if (typeof window === 'undefined') return;
  if (to === getUrl() && !location.hash) return;
  const idx = currentIdx();
  scrollPositions.set(idx, window.scrollY);
  const nextIdx = options.replace ? idx : idx + 1;
  const state: NavState = { idx: nextIdx };
  if (options.replace) history.replaceState(state, '', to);
  else history.pushState(state, '', to);
  emit();
  if (!options.keepScroll) window.scrollTo(0, 0);
}

/** Ob der Verlauf innerhalb dieser Sitzung einen Schritt zurück erlaubt. */
export function canGoBack(): boolean {
  return currentIdx() > 0;
}

/** Eine Seite zurückgehen oder bei Direkteinstieg zur Fallback-Adresse wechseln. */
export function back(fallback = '/'): void {
  if (typeof window === 'undefined') return;
  if (canGoBack()) history.back();
  else navigate(fallback, { replace: true });
}

/** Aktuelle Adresse mit Pfad und Query-Parametern. */
export function useRoute(): RouteState {
  const url = useSyncExternalStore(subscribe, getUrl, () => '/');
  return useMemo(() => {
    const qIndex = url.indexOf('?');
    const rawPath = qIndex >= 0 ? url.slice(0, qIndex) : url;
    const rawQuery = qIndex >= 0 ? url.slice(qIndex + 1) : '';
    return {
      path: rawPath || '/',
      query: new URLSearchParams(rawQuery),
      url,
    };
  }, [url]);
}

/** Aktueller Pfad ohne Query-Parameter. */
export function usePath(): string {
  return useRoute().path;
}

/**
 * Vergleicht ein Muster mit einem Pfad.
 * Beispiel: match('/einstellungen/:bereich', '/einstellungen/darstellung') → { bereich: 'darstellung' }
 */
export function match(pattern: string, path: string): Record<string, string> | null {
  const patternParts = pattern.split('/').filter(Boolean);
  const pathParts = path.split('/').filter(Boolean);
  if (patternParts.length !== pathParts.length) return null;
  const params: Record<string, string> = {};
  for (let i = 0; i < patternParts.length; i++) {
    const part = patternParts[i];
    if (part.startsWith(':')) {
      try {
        params[part.slice(1)] = decodeURIComponent(pathParts[i]);
      } catch {
        params[part.slice(1)] = pathParts[i];
      }
    } else if (part !== pathParts[i]) {
      return null;
    }
  }
  return params;
}

export interface LinkProps {
  href: string;
  onClick: (event: MouseEvent<HTMLAnchorElement>) => void;
}

/**
 * Props für echte <a>-Links: normaler Linksklick navigiert ohne Neuladen,
 * Mittelklick oder Strg/Cmd/Shift/Alt öffnen regulär im Browser.
 */
export function linkProps(to: string, options?: NavigateOptions): LinkProps {
  return {
    href: to,
    onClick: (event: MouseEvent<HTMLAnchorElement>) => {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      ) {
        return;
      }
      const target = event.currentTarget.getAttribute('target');
      if (target && target !== '_self') return;
      event.preventDefault();
      navigate(to, options);
    },
  };
}
