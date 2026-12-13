import { useEffect, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import Icon from './Icon';
import { useIsMobile } from '../lib/useMedia';
import { drawer, registerDrawer, useDrawerState } from '../lib/drawer';

/**
 * Seitenleiste für Nebensächliches auf Brett-Seiten (Schwierigkeit, Sitzung, Werkzeuge …).
 * Auf dem Handy fährt sie von rechts herein und wird über die Kopfzeile geöffnet,
 * am PC steht ihr Inhalt ganz normal in der rechten Spalte.
 */
export default function Drawer({ title, children }: { title: string; children: ReactNode }) {
  const mobile = useIsMobile();
  const state = useDrawerState();

  useEffect(() => (mobile ? registerDrawer() : undefined), [mobile]);

  useEffect(() => {
    if (state !== 2) return;
    const h = (e: KeyboardEvent) => e.key === 'Escape' && drawer.close();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [state]);

  if (!mobile) return <>{children}</>;
  if (state !== 2) return null;
  return createPortal(
    <>
      <div className="drawer-back" onClick={drawer.close} />
      <aside className="drawer" role="dialog" aria-label={title}>
        <header className="drawer-head">
          <b>{title}</b>
          <button className="topbar-btn" onClick={drawer.close} aria-label="Schließen">
            <Icon name="x" />
          </button>
        </header>
        <div className="drawer-body">{children}</div>
      </aside>
    </>,
    document.body,
  );
}
