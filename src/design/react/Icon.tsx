// Automatisch kopiert aus Designregeln/kit (Version 1.3.0) – nicht hier bearbeiten
import type { CSSProperties } from 'react';
import { PATHS, type IconName } from './iconPaths.ts';

export type { IconName } from './iconPaths.ts';

/*
 * Museion – Einheitliches Linien-Icon-Set (24×24).
 * Führt die Icons von Kalliope und Schachatelier zusammen.
 */

/** Icons, die standardmäßig gefüllt statt nur gestrichen gezeichnet werden. */
const FILLED = new Set<IconName>(['play', 'pause', 'next', 'prev', 'star', 'zap']);

/** Punkt-Icons mit etwas kräftigerer Linie für bessere Sichtbarkeit. */
const DOTTED = new Set<IconName>(['more', 'grip']);

export interface IconProps {
  name: IconName;
  size?: number;
  className?: string;
  title?: string;
  filled?: boolean;
  style?: CSSProperties;
}

export function Icon({ name, size = 20, className, title, filled, style }: IconProps) {
  const isFilled = filled ?? FILLED.has(name);
  const strokeWidth = DOTTED.has(name) ? 2.75 : 2;
  return (
    <svg
      className={className}
      style={style}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={isFilled ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
    >
      {title ? <title>{title}</title> : null}
      <path d={PATHS[name]} />
    </svg>
  );
}
