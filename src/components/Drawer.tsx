import { useEffect, type ReactNode } from 'react';
import { Dialog } from '../design/react/index.ts';
import { useIsMobile } from '../lib/useMedia';
import { drawer, registerDrawer, useDrawerState } from '../lib/drawer';

/**
 * Werkzeug-Bereich auf Brett-Seiten.
 * Auf dem Handy/Tablet (< 1024 px) als Museion-Dialog/Sheet über die Kopfzeile erreichbar,
 * am Desktop steht der Inhalt direkt in der rechten Spalte.
 */
export default function Drawer({ title, children }: { title: string; children: ReactNode }) {
  const mobile = useIsMobile();
  const state = useDrawerState();

  useEffect(() => (mobile ? registerDrawer() : undefined), [mobile]);

  if (!mobile) return <>{children}</>;
  return (
    <Dialog open={state === 2} onClose={drawer.close} title={title}>
      {children}
    </Dialog>
  );
}
