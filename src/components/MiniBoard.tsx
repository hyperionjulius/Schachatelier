import { memo, useCallback } from 'react';
import { useStore } from '../lib/store';
import { boardCanvas } from '../lib/boardCanvas';

/**
 * Leichtgewichtiges, statisches Brett für Vorschauen (ohne Chessground).
 * Gezeichnet wird auf ein Canvas (siehe lib/boardCanvas) – direkt beim Einhängen, also noch vor dem
 * ersten Bild. So erscheinen die Vorschauen beim Tab-Wechsel sofort und ohne Zeichenaufwand im Browser.
 */
function MiniBoard({ fen, orientation = 'white', lastMove }: { fen: string; orientation?: 'white' | 'black'; lastMove?: string[] }) {
  const pieceSet = useStore((s) => s.settings.pieceSet);
  const theme = useStore((s) => s.settings.boardTheme);
  const last = lastMove?.join(',') ?? '';

  const attach = useCallback(
    (el: HTMLDivElement | null) => {
      const key = [fen, orientation, last, pieceSet, theme].join('|');
      // beim erneuten Einblenden (Tab-Wechsel) hängt das richtige Brett schon drin
      if (!el || el.dataset.key === key) return;
      el.dataset.key = key;
      el.replaceChildren(boardCanvas({ fen, orientation, lastMove: last ? last.split(',') : undefined, pieceSet, theme }));
    },
    [fen, orientation, last, pieceSet, theme],
  );

  return <div className="mini-board" ref={attach} />;
}

export default memo(MiniBoard);
