// Automatisch kopiert aus Designregeln/kit (Version 1.3.1) – nicht hier bearbeiten
import { useSyncExternalStore } from 'react';

/**
 * Museion – Layout-Klassen als Media Queries (ein Ort für die Grenzen).
 *
 * Touch-Hülle  = Handy, Tablet und jedes Gerät ohne Maus-Hover (iPad auch im Querformat):
 *                untere Tab-Leiste, kompakte Kopfzeilen, Aktionsleisten unten.
 * Desktop-Hülle = ab 1024 px UND Maus/Trackpad (hover: hover): Top-Leiste oder Seitenleiste.
 *
 * Dieselben Bedingungen stehen in kit/css/*.css. CSS kann keine Variablen in Media Queries nutzen,
 * daher hier als Text-Konstanten für JavaScript.
 */
export const TOUCH_UI_QUERY = '(max-width: 1023.98px), (hover: none)';
export const DESKTOP_UI_QUERY = '(min-width: 1024px) and (hover: hover)';
export const COMPACT_QUERY = '(max-width: 599.98px)';

function subscribe(query: string) {
  return (cb: () => void) => {
    const m = typeof window !== 'undefined' ? window.matchMedia?.(query) : undefined;
    m?.addEventListener?.('change', cb);
    return () => m?.removeEventListener?.('change', cb);
  };
}

/** Reagiert auf eine beliebige Media Query (SSR-sicher, false ohne window). */
export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    subscribe(query),
    () => typeof window !== 'undefined' && !!window.matchMedia?.(query).matches,
    () => false,
  );
}

/** true, wenn die Touch-Hülle aktiv ist (Handy, Tablet, iPad – auch im Querformat). */
export function useTouchUi(): boolean {
  return useMediaQuery(TOUCH_UI_QUERY);
}

/** Einmalige Abfrage ohne Hook (z. B. in Ereignis-Handlern). */
export function isTouchUi(): boolean {
  return typeof window !== 'undefined' && !!window.matchMedia?.(TOUCH_UI_QUERY).matches;
}
