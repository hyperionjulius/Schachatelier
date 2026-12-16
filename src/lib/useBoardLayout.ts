import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react';

export type DeskFocus = 'balanced' | 'chat' | 'moves';

interface BoardLayoutState {
  /** null = automatisch (auf iPad-Querformat 1024–1359 px bei Fokus-Seiten eingeklappt) */
  sidebarPref: 'open' | 'collapsed' | null;
  tutorCollapsed: boolean;
  panelCollapsed: boolean;
  deskFocus: DeskFocus;
}

const KEYS = {
  sidebar: 'atelier-sidebar-pref',
  tutor: 'atelier-tutor-collapsed',
  panel: 'atelier-panel-collapsed',
  focus: 'atelier-desk-focus',
} as const;

function readBool(key: string): boolean {
  try {
    return localStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

function readSidebarPref(): 'open' | 'collapsed' | null {
  try {
    const v = localStorage.getItem(KEYS.sidebar);
    if (v === 'open' || v === 'collapsed') return v;
  } catch {
    // ignore storage errors
  }
  return null;
}

function readDeskFocus(): DeskFocus {
  try {
    const v = localStorage.getItem(KEYS.focus);
    if (v === 'balanced' || v === 'chat' || v === 'moves') return v;
  } catch {
    // ignore storage errors
  }
  return 'balanced';
}

let state: BoardLayoutState = {
  sidebarPref: readSidebarPref(),
  tutorCollapsed: readBool(KEYS.tutor),
  panelCollapsed: readBool(KEYS.panel),
  deskFocus: readDeskFocus(),
};

let preZenSnapshot: Pick<BoardLayoutState, 'sidebarPref' | 'tutorCollapsed' | 'panelCollapsed'> | null = null;

const listeners = new Set<() => void>();
const emit = () => listeners.forEach((fn) => fn());
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

function update(patch: Partial<BoardLayoutState>) {
  state = { ...state, ...patch };
  try {
    if (patch.sidebarPref !== undefined) {
      if (patch.sidebarPref === null) localStorage.removeItem(KEYS.sidebar);
      else localStorage.setItem(KEYS.sidebar, patch.sidebarPref);
    }
    if (patch.tutorCollapsed !== undefined) {
      localStorage.setItem(KEYS.tutor, patch.tutorCollapsed ? '1' : '0');
    }
    if (patch.panelCollapsed !== undefined) {
      localStorage.setItem(KEYS.panel, patch.panelCollapsed ? '1' : '0');
    }
    if (patch.deskFocus !== undefined) {
      localStorage.setItem(KEYS.focus, patch.deskFocus);
    }
  } catch {
    // ignore storage errors
  }
  emit();
}

export function isZenState(s: BoardLayoutState = state): boolean {
  return s.sidebarPref === 'collapsed' && s.tutorCollapsed && s.panelCollapsed;
}

export function toggleZenLayout() {
  if (isZenState()) {
    const restore = preZenSnapshot ?? { sidebarPref: 'open' as const, tutorCollapsed: false, panelCollapsed: false };
    preZenSnapshot = null;
    update(restore);
  } else {
    preZenSnapshot = {
      sidebarPref: state.sidebarPref,
      tutorCollapsed: state.tutorCollapsed,
      panelCollapsed: state.panelCollapsed,
    };
    update({ sidebarPref: 'collapsed', tutorCollapsed: true, panelCollapsed: true });
  }
}

export function useBoardLayout() {
  const snap = useSyncExternalStore(subscribe, () => state, () => state);

  const setSidebarCollapsed = useCallback((collapsed: boolean) => {
    preZenSnapshot = null;
    update({ sidebarPref: collapsed ? 'collapsed' : 'open' });
  }, []);

  const setTutorCollapsed = useCallback((collapsed: boolean) => {
    preZenSnapshot = null;
    update({ tutorCollapsed: collapsed });
  }, []);

  const toggleTutor = useCallback(() => {
    preZenSnapshot = null;
    update({ tutorCollapsed: !state.tutorCollapsed });
  }, []);

  const setPanelCollapsed = useCallback((collapsed: boolean) => {
    preZenSnapshot = null;
    update({ panelCollapsed: collapsed });
  }, []);

  const togglePanel = useCallback(() => {
    preZenSnapshot = null;
    update({ panelCollapsed: !state.panelCollapsed });
  }, []);

  const setDeskFocus = useCallback((next: DeskFocus) => {
    update({ deskFocus: next });
  }, []);

  const zenActive = isZenState(snap);
  const toggleZen = useCallback(() => {
    toggleZenLayout();
  }, []);

  return {
    ...snap,
    zenActive,
    toggleZen,
    setSidebarCollapsed,
    setTutorCollapsed,
    toggleTutor,
    setPanelCollapsed,
    togglePanel,
    setDeskFocus,
  };
}

export function isEditableTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
}

export interface BoardShortcutHandlers {
  onHint?: () => void;
  onSolution?: () => void;
  onTutor?: () => void;
  onRestart?: () => void;
  onFlip?: () => void;
}

/** Globale Tastenkürzel auf Brett- und Trainingsseiten (ignoriert Eingabefelder & offene Dialoge). */
export function useBoardShortcuts(handlers: BoardShortcutHandlers) {
  const ref = useRef(handlers);
  useEffect(() => {
    ref.current = handlers;
  });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (isEditableTarget(e.target)) return;
      if (document.querySelector('.dialog-backdrop')) return;
      const h = ref.current;
      const k = e.key.toLowerCase();
      if (k === 'h' && h.onHint) {
        e.preventDefault();
        h.onHint();
      } else if (k === 's' && h.onSolution) {
        e.preventDefault();
        h.onSolution();
      } else if (k === 't' && h.onTutor) {
        e.preventDefault();
        h.onTutor();
      } else if (k === 'r' && h.onRestart) {
        e.preventDefault();
        h.onRestart();
      } else if (k === 'f' && h.onFlip) {
        e.preventDefault();
        h.onFlip();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}

/** true auf schmalen Bildschirmen / Handys (< 600 px) */
function makeMediaHook(query: string) {
  const sub = (cb: () => void) => {
    const m = window.matchMedia?.(query);
    m?.addEventListener?.('change', cb);
    return () => m?.removeEventListener?.('change', cb);
  };
  return () => useSyncExternalStore(sub, () => !!window.matchMedia?.(query).matches, () => false);
}

export const useIsCompact = makeMediaHook('(max-width: 599.98px)');
export const useIsWideStudio = makeMediaHook('(min-width: 1360px) and (hover: hover)');
export const useIsTabletDesktop = makeMediaHook('(min-width: 1024px) and (max-width: 1359.98px) and (hover: hover)');
