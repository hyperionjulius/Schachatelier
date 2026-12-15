// Automatisch kopiert aus Designregeln/kit (Version 1.1.0) – nicht hier bearbeiten
import { useEffect, useLayoutEffect, useState, useSyncExternalStore } from 'react';
import {
  applyAppearance,
  defaultAppearance,
  loadAppearance,
  prefersDark,
  sanitizeAppearance,
  saveAppearance,
  watchSystemScheme,
  type Appearance,
  type ApplyOptions,
} from '../theme/appearance.ts';
import { resolveScheme, type ColorScheme, type ThemeId } from '../theme/palette.ts';

export interface AppearanceStoreOptions {
  storageKey: string;
  brandTheme: ThemeId;
  manifestPath?: ApplyOptions['manifestPath'];
  /** Einmalige Übernahme alter Einstellungen, wenn unter `storageKey` noch nichts gespeichert ist. */
  legacy?: () => Partial<Appearance> | null;
}

export interface AppearanceStore {
  readonly storageKey: string;
  readonly brandTheme: ThemeId;
  readonly defaults: Appearance;
  get(): Appearance;
  set(patch: Partial<Appearance>): void;
  reset(): void;
  subscribe(listener: () => void): () => void;
  useAppearance(): Appearance;
  useApplyAppearance(): ColorScheme;
}

function readInitialAppearance(options: AppearanceStoreOptions, defaults: Appearance): Appearance {
  if (typeof localStorage === 'undefined') return defaults;
  try {
    const existing = localStorage.getItem(options.storageKey);
    if (existing !== null) {
      return loadAppearance(options.storageKey, defaults);
    }
    if (options.legacy) {
      const migrated = options.legacy();
      if (migrated && typeof migrated === 'object') {
        const next = sanitizeAppearance({ ...defaults, ...migrated }, defaults);
        saveAppearance(options.storageKey, next);
        return next;
      }
    }
  } catch {
    return defaults;
  }
  return defaults;
}

export function createAppearanceStore(options: AppearanceStoreOptions): AppearanceStore {
  const defaults = defaultAppearance(options.brandTheme);
  let state: Appearance = readInitialAppearance(options, defaults);
  const listeners = new Set<() => void>();

  const emit = () => {
    for (const listener of listeners) listener();
  };

  const get = (): Appearance => state;

  const set = (patch: Partial<Appearance>): void => {
    const next = sanitizeAppearance({ ...state, ...patch }, defaults);
    state = next;
    saveAppearance(options.storageKey, next);
    emit();
  };

  const reset = (): void => {
    state = { ...defaults };
    saveAppearance(options.storageKey, state);
    emit();
  };

  const subscribe = (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };

  const useAppearance = (): Appearance => useSyncExternalStore(subscribe, get, () => defaults);

  const useApplyAppearance = (): ColorScheme => {
    const appearance = useAppearance();
    const [systemDark, setSystemDark] = useState<boolean>(() => prefersDark());

    useEffect(() => watchSystemScheme(() => setSystemDark(prefersDark())), []);

    const resolved = resolveScheme(appearance.scheme, systemDark);

    useLayoutEffect(() => {
      applyAppearance(appearance, {
        manifestPath: options.manifestPath,
        prefersDark: systemDark,
      });
    }, [appearance, systemDark]);

    return resolved;
  };

  return {
    storageKey: options.storageKey,
    brandTheme: options.brandTheme,
    defaults,
    get,
    set,
    reset,
    subscribe,
    useAppearance,
    useApplyAppearance,
  };
}
