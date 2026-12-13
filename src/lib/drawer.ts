import { useSyncExternalStore } from 'react';

// Zustand der Seitenleiste (siehe components/Drawer.tsx): wie viele Seiten eine anbieten und ob sie offen ist
let users = 0;
let open = false;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());
const subscribe = (f: () => void) => {
  subs.add(f);
  return () => subs.delete(f);
};

export const drawer = {
  toggle() {
    open = !open;
    emit();
  },
  close() {
    if (!open) return;
    open = false;
    emit();
  },
};

/** 0 = keine Seitenleiste, 1 = vorhanden, 2 = geöffnet */
export function useDrawerState(): 0 | 1 | 2 {
  return useSyncExternalStore(subscribe, () => (users > 0 ? (open ? 2 : 1) : 0));
}

export function registerDrawer() {
  users++;
  emit();
  return () => {
    users--;
    open = false;
    emit();
  };
}
