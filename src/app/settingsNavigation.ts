import { useSyncExternalStore } from 'react';
import { back, navigate } from '../design/react/index.ts';

// Der Router liest Pfad und Query. Das Fragment lässt auch Trainings- und
// Analyseansichten, die selbst useRoute() verwenden, unverändert.
const marker = '#einstellungen';

function subscribe(notify: () => void) {
  window.addEventListener('hashchange', notify);
  window.addEventListener('popstate', notify);
  return () => {
    window.removeEventListener('hashchange', notify);
    window.removeEventListener('popstate', notify);
  };
}

export function useSettingsOverlay() {
  const hash = useSyncExternalStore(subscribe, () => location.hash, () => '');
  if (hash === marker) return '';
  return hash.startsWith(marker + '/') ? hash.slice(marker.length + 1) : null;
}

function setOverlay(section: string, replace: boolean) {
  const url = location.pathname + location.search + marker + (section ? '/' + section : '');
  navigate(url, { keepScroll: true, replace });
  // pushState/replaceState lösen von sich aus kein hashchange aus.
  window.dispatchEvent(new Event('hashchange'));
}

export function openSettings() {
  setOverlay('', false);
}

export function selectSettingsSection(section: string) {
  if (location.hash.startsWith(marker)) setOverlay(section, true);
  else navigate('/einstellungen' + (section ? '/' + section : ''), { replace: true, keepScroll: true });
}

export function closeSettings() {
  if (location.hash.startsWith(marker)) back(location.pathname + location.search);
  else back('/');
  // Beim Direkteinstieg ersetzt back() synchron die URL, ohne popstate.
  if (!location.hash) window.dispatchEvent(new Event('hashchange'));
}

export function leaveSettings(path: string) {
  navigate(path, { replace: true });
  window.dispatchEvent(new Event('hashchange'));
}
