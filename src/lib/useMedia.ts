import { useSyncExternalStore } from 'react';

const QUERY = '(max-width: 1023.98px)';

function subscribe(cb: () => void) {
  const m = window.matchMedia?.(QUERY);
  m?.addEventListener?.('change', cb);
  return () => m?.removeEventListener?.('change', cb);
}

/** true auf dem Handy (gleiche Grenze wie im CSS) */
export function useIsMobile(): boolean {
  return useSyncExternalStore(subscribe, () => !!window.matchMedia?.(QUERY).matches, () => false);
}
