// Automatisch kopiert aus Designregeln/kit (Version 1.1.0) – nicht hier bearbeiten
import type { ReactNode } from 'react';

export type PageWidth = 'default' | 'narrow' | 'wide' | 'full';

export interface PageProps {
  width?: PageWidth;
  className?: string;
  children: ReactNode;
}

export function Page({ width = 'default', className, children }: PageProps) {
  const classes = [
    'page',
    width !== 'default' ? `page-${width}` : '',
    className ?? '',
  ]
    .filter(Boolean)
    .join(' ');

  return <div className={classes}>{children}</div>;
}
