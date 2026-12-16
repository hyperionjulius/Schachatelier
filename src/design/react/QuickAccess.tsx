// Automatisch kopiert aus Designregeln/kit (Version 1.3.0) – nicht hier bearbeiten
import type { ReactNode } from 'react';
import { Button, IconButton } from './Button.tsx';
import { Icon, type IconName } from './Icon.tsx';

export interface QuickItem {
  /** Symbol oder eigenes Element (z. B. Avatar) links */
  icon?: IconName;
  lead?: ReactNode;
  title: ReactNode;
  meta?: ReactNode;
  /** Rechts vor dem Pfeil, z. B. ein Abzeichen „3 fällig“ */
  trail?: ReactNode;
  onSelect: () => void;
  label?: string;
  /** Optional: Eintrag aus dem Schnellzugriff entfernen (eigener Knopf rechts) */
  onDismiss?: () => void;
  dismissLabel?: string;
}

export interface QuickAccessProps {
  /** Kleine Überschrift über dem Titel, Standard „Schnellzugriff“ */
  eyebrow?: string;
  icon?: IconName;
  lead?: ReactNode;
  title: ReactNode;
  meta?: ReactNode;
  /** Hauptaktion (Akzentfarbe) – genau eine pro Schnellzugriff */
  action: { label: string; icon?: IconName; onClick: () => void; disabled?: boolean };
  /** Höchstens drei weitere direkte Einstiege */
  items?: QuickItem[];
  className?: string;
  'aria-label'?: string;
}

/**
 * Museion-Muster „Schnellzugriff“: oben auf einer Tab-Startseite die eine wichtigste Aktion
 * plus wenige direkte Einstiege. Ersetzt Kachelwände („jede Möglichkeit ein Kasten“).
 */
export function QuickAccess({ eyebrow = 'Schnellzugriff', icon, lead, title, meta, action, items = [], className, ...rest }: QuickAccessProps) {
  return (
    <section className={`quick${className ? ` ${className}` : ''}`} aria-label={rest['aria-label'] ?? eyebrow}>
      <div className="quick-main">
        {lead ?? (icon ? <span className="quick-lead"><Icon name={icon} /></span> : null)}
        <div className="quick-body">
          {eyebrow ? <span className="quick-eyebrow">{eyebrow}</span> : null}
          <span className="quick-title">{title}</span>
          {meta ? <span className="quick-meta">{meta}</span> : null}
        </div>
        <div className="quick-action">
          <Button variant="primary" icon={action.icon} onClick={action.onClick} disabled={action.disabled}>
            {action.label}
          </Button>
        </div>
      </div>
      {items.length > 0 && (
        <div className="quick-list">
          {items.slice(0, 3).map((it, i) => {
            const row = (
              <button key={i} type="button" className="list-row" onClick={it.onSelect} aria-label={it.label}>
                {it.lead ?? (it.icon ? <span className="list-lead"><Icon name={it.icon} /></span> : null)}
                <span className="list-body">
                  <span className="list-title">{it.title}</span>
                  {it.meta ? <span className="list-meta">{it.meta}</span> : null}
                </span>
                <span className="list-trail">
                  {it.trail}
                  {it.onDismiss ? null : <Icon name="right" />}
                </span>
              </button>
            );
            if (!it.onDismiss) return row;
            return (
              <div key={i} className="quick-row">
                {row}
                <IconButton icon="x" size="sm" label={it.dismissLabel ?? 'Aus dem Schnellzugriff entfernen'} onClick={it.onDismiss} />
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

export interface StatLineItem {
  label: ReactNode;
  value: ReactNode;
  tone?: 'up' | 'down' | 'warn';
  onClick?: () => void;
  title?: string;
}

/** Museion-Muster „Kennzahlenzeile“: Kennzahlen als ruhige Textzeile statt großer Kästen. */
export function StatLine({ items, className }: { items: (StatLineItem | null | false | undefined)[]; className?: string }) {
  const list = items.filter(Boolean) as StatLineItem[];
  if (!list.length) return null;
  return (
    <ul className={`stat-line${className ? ` ${className}` : ''}`}>
      {list.map((it, i) => {
        const body = (
          <>
            <b className={it.tone ? `is-${it.tone}` : undefined}>{it.value}</b>
            <span>{it.label}</span>
          </>
        );
        return (
          <li key={i} title={it.title}>
            {it.onClick ? (
              <button type="button" className="stat-item" onClick={it.onClick}>
                {body}
              </button>
            ) : (
              body
            )}
          </li>
        );
      })}
    </ul>
  );
}
