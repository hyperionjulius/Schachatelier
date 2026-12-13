import { useEffect, useRef } from 'react';
import Icon from './Icon';
import { formatSan } from '../lib/chess';
import { useStore } from '../lib/store';

/**
 * Kompakte, horizontal scrollbare Zugleiste unter dem Brett (wie in der Lichess-App).
 * Index 0 = Ausgangsstellung, Index i = Stellung nach dem i-ten Zug.
 */
export default function MoveStrip({
  startFen,
  sans,
  shown,
  onSelect,
  live = true,
  arrows = true,
  className = '',
}: {
  startFen: string;
  sans: string[];
  shown: number;
  onSelect: (i: number) => void;
  live?: boolean;
  /** false, wenn die Seite eigene Vor/Zurück-Knöpfe hat (Handy-Steuerleiste) */
  arrows?: boolean;
  className?: string;
}) {
  const notation = useStore((s) => s.settings.notation);
  const ref = useRef<HTMLDivElement>(null);
  const [, side, , , , full] = startFen.split(' ');
  const startNo = +full || 1;
  const blackFirst = side === 'b';

  useEffect(() => {
    // nur waagerecht scrollen – scrollIntoView würde auf dem Handy die ganze Seite verschieben
    const list = ref.current;
    const a = list?.querySelector<HTMLElement>('.active');
    if (list && a) list.scrollTo?.({ left: a.offsetLeft - list.clientWidth / 2 + a.offsetWidth / 2, behavior: 'smooth' });
  }, [shown, sans.length]);

  const last = sans.length;
  return (
    <div className={`move-strip ${className}`}>
      {arrows && (
        <button className="btn btn-sm btn-icon" onClick={() => onSelect(shown - 1)} disabled={shown <= 0} aria-label="Zurück">
          <Icon name="left" />
        </button>
      )}
      <div className="move-strip-list" ref={ref}>
        {sans.map((s, i) => {
          const ply = i + (blackFirst ? 1 : 0);
          const no = startNo + Math.floor(ply / 2);
          const num = ply % 2 === 0 ? `${no}.` : i === 0 ? `${no}…` : '';
          return (
            <span key={i} className={`mv-inline ${shown === i + 1 ? 'active' : ''}`} onClick={() => onSelect(i + 1)}>
              {num && <span className="dim">{num}</span>}
              {formatSan(s, notation)}
            </span>
          );
        })}
        {!sans.length && <span className="tiny dim">Noch keine Züge</span>}
      </div>
      {arrows && (
        <button className="btn btn-sm btn-icon" onClick={() => onSelect(shown + 1)} disabled={shown >= last} aria-label="Vor">
          <Icon name="right" />
        </button>
      )}
      {live && shown < last && (
        <button className="btn btn-sm btn-blue" onClick={() => onSelect(last)}>
          Live
        </button>
      )}
    </div>
  );
}
