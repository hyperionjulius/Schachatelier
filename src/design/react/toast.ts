// Automatisch kopiert aus Designregeln/kit (Version 1.3.0) – nicht hier bearbeiten
import { useSyncExternalStore } from 'react';
import type { IconName } from './Icon.tsx';

export type ToastTone = 'neutral' | 'success' | 'danger';

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface ToastOptions {
  title: string;
  text?: string;
  icon?: IconName;
  tone?: ToastTone;
  action?: ToastAction;
  /** Sichtbarkeitsdauer in ms (Standard: 4000 ms, mit Aktion 6000 ms). */
  duration?: number;
}

export interface ToastItem extends ToastOptions {
  id: string;
  tone: ToastTone;
}

const MAX_TOASTS = 3;
const DEFAULT_DURATION = 4000;
const ACTION_DURATION = 6000;

let counter = 0;
let toasts: readonly ToastItem[] = [];
const listeners = new Set<() => void>();
const timers = new Map<string, ReturnType<typeof setTimeout>>();

function emit(): void {
  for (const listener of listeners) listener();
}

function clearTimer(id: string): void {
  const timer = timers.get(id);
  if (timer !== undefined) {
    clearTimeout(timer);
    timers.delete(id);
  }
}

export function dismissToast(id: string): void {
  clearTimer(id);
  const next = toasts.filter((item) => item.id !== id);
  if (next.length === toasts.length) return;
  toasts = next;
  emit();
}

export function clearToasts(): void {
  for (const id of timers.keys()) clearTimer(id);
  if (toasts.length === 0) return;
  toasts = [];
  emit();
}

export function toast(options: ToastOptions): string {
  counter += 1;
  const id = `toast-${counter}`;
  const item: ToastItem = {
    ...options,
    id,
    tone: options.tone ?? 'neutral',
  };

  const next = [...toasts, item];
  while (next.length > MAX_TOASTS) {
    const removed = next.shift();
    if (removed) clearTimer(removed.id);
  }
  toasts = next;
  emit();

  const duration = options.duration ?? (options.action ? ACTION_DURATION : DEFAULT_DURATION);
  if (duration > 0) {
    timers.set(
      id,
      setTimeout(() => {
        dismissToast(id);
      }, duration),
    );
  }
  return id;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function getSnapshot(): readonly ToastItem[] {
  return toasts;
}

export function useToasts(): readonly ToastItem[] {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
