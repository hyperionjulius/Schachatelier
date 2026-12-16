// Automatisch kopiert aus Designregeln/kit (Version 1.3.0) – nicht hier bearbeiten
import type { ReactNode } from 'react';
import { IconButton } from './Button.tsx';
import { back as navigateBack } from './router.ts';

export interface PageHeaderProps {
  title: ReactNode;
  subtitle?: ReactNode;
  /** Fallback-Pfad für den Zurück-Knopf; markiert die Seite als Unterseite (is-sub). */
  back?: string;
  actions?: ReactNode;
  className?: string;
}

export function PageHeader({ title, subtitle, back, actions, className }: PageHeaderProps) {
  const isSub = back !== undefined;
  const classes = ['page-header', isSub ? 'is-sub' : '', className ?? ''].filter(Boolean).join(' ');

  return (
    <header className={classes}>
      {isSub ? (
        <IconButton
          icon="left"
          label="Zurück"
          className="page-back"
          onClick={() => navigateBack(back)}
        />
      ) : null}
      <div className="page-heading">
        <h1 className="page-title">{title}</h1>
        {subtitle ? <p className="page-subtitle">{subtitle}</p> : null}
      </div>
      {actions ? <div className="page-actions">{actions}</div> : null}
    </header>
  );
}
