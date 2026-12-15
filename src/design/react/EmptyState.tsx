// Automatisch kopiert aus Designregeln/kit (Version 1.1.0) – nicht hier bearbeiten
import type { ReactNode } from 'react';
import { Icon, type IconName } from './Icon.tsx';

export interface EmptyStateProps {
  icon: IconName;
  title: ReactNode;
  text?: ReactNode;
  action?: ReactNode;
  className?: string;
}

export function EmptyState({ icon, title, text, action, className }: EmptyStateProps) {
  const classes = ['empty-state', className ?? ''].filter(Boolean).join(' ');
  return (
    <div className={classes}>
      <Icon name={icon} size={40} />
      <div className="empty-title">{title}</div>
      {text ? <p>{text}</p> : null}
      {action}
    </div>
  );
}

export interface SpinnerProps {
  label?: string;
  size?: 'sm' | 'md';
  className?: string;
}

export function Spinner({ label = 'Wird geladen …', size = 'md', className }: SpinnerProps) {
  const classes = ['spinner', size === 'sm' ? 'spinner-sm' : '', className ?? ''].filter(Boolean).join(' ');
  return (
    <span className={classes} role="status" aria-label={label} />
  );
}

export interface PageLoadingProps {
  label?: string;
  className?: string;
}

export function PageLoading({ label = 'Wird geladen …', className }: PageLoadingProps) {
  const classes = ['page-loading', className ?? ''].filter(Boolean).join(' ');
  return (
    <div className={classes}>
      <Spinner label={label} />
    </div>
  );
}
