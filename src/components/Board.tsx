import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Chessground } from '@lichess-org/chessground';
import type { Api } from '@lichess-org/chessground/api';
import type { Key, Color } from '@lichess-org/chessground/types';
import type { DrawShape } from '@lichess-org/chessground/draw';
import '@lichess-org/chessground/assets/chessground.base.css';
import { Chess } from 'chess.js';
import { toDests, turnColor as fenTurn } from '../lib/chess';
import { useStore } from '../lib/store';
import { pieceUrl } from '../lib/appearance';

export type { DrawShape };

export interface BoardProps {
  fen: string;
  orientation?: Color;
  turnColor?: Color;
  /** Welche Farbe der Nutzer ziehen darf (null = niemand) */
  movable?: Color | 'both' | null;
  dests?: Map<Key, Key[]>;
  lastMove?: string[] | null;
  check?: boolean;
  onMove?: (from: string, to: string, promotion?: string) => void;
  onPremove?: () => void;
  shapes?: DrawShape[];
  premovable?: boolean;
  viewOnly?: boolean;
  highlight?: Map<Key, string>;
  coords?: boolean;
  className?: string;
  children?: ReactNode;
  autoQueen?: boolean;
  /** Wischen übers Brett (Touch) bzw. Mausrad: im Zugverlauf blättern */
  onNavigate?: (dir: 'prev' | 'next') => void;
}

/** Figur auf einem Feld aus der FEN lesen, z. B. 'P' oder 'n' */
function pieceAt(fen: string, sq: string): string | null {
  const rows = fen.split(' ')[0].split('/');
  const row = rows[8 - +sq[1]];
  if (!row) return null;
  let f = 0;
  for (const ch of row) {
    if (/\d/.test(ch)) f += +ch;
    else {
      if (f === sq.charCodeAt(0) - 97) return ch;
      f++;
    }
  }
  return null;
}

const BRUSHES = {
  green: { key: 'g', color: '#15781B', opacity: 1, lineWidth: 10 },
  red: { key: 'r', color: '#882020', opacity: 1, lineWidth: 10 },
  blue: { key: 'b', color: '#003088', opacity: 1, lineWidth: 10 },
  yellow: { key: 'y', color: '#e68f00', opacity: 1, lineWidth: 10 },
  paleBlue: { key: 'pb', color: '#003088', opacity: 0.4, lineWidth: 15 },
  paleGreen: { key: 'pg', color: '#15781B', opacity: 0.4, lineWidth: 15 },
  paleRed: { key: 'pr', color: '#882020', opacity: 0.4, lineWidth: 15 },
  paleGrey: { key: 'pgr', color: '#4a4a4a', opacity: 0.35, lineWidth: 15 },
  best: { key: 'bst', color: '#81b64c', opacity: 0.85, lineWidth: 11 },
  threat: { key: 'thr', color: '#e04040', opacity: 0.75, lineWidth: 11 },
};

export default function Board(props: BoardProps) {
  const el = useRef<HTMLDivElement>(null);
  const api = useRef<Api | null>(null);
  const propsRef = useRef(props);
  propsRef.current = props;
  const [token, setToken] = useState(0);
  const [promo, setPromo] = useState<{ from: string; to: string; color: Color } | null>(null);
  const settings = useStore((s) => s.settings);

  const turn = props.turnColor ?? fenTurn(props.fen);
  const dests = useMemo(() => {
    if (props.dests) return props.dests;
    if (!props.movable) return new Map<Key, Key[]>();
    try {
      return toDests(new Chess(props.fen));
    } catch {
      return new Map<Key, Key[]>();
    }
  }, [props.dests, props.fen, props.movable]);

  useEffect(() => {
    if (!el.current) return;
    api.current = Chessground(el.current, {
      fen: props.fen,
      orientation: props.orientation ?? 'white',
      disableContextMenu: true,
      drawable: { brushes: BRUSHES as never, defaultSnapToValidMove: true },
      movable: {
        free: false,
        events: {
          after: (orig, dest) => {
            const p = propsRef.current;
            const piece = api.current?.state.pieces.get(dest);
            if (piece?.role === 'pawn' && (dest[1] === '8' || dest[1] === '1')) {
              if (p.autoQueen) p.onMove?.(orig, dest, 'q');
              else setPromo({ from: orig, to: dest, color: piece.color });
              setToken((t) => t + 1);
              return;
            }
            p.onMove?.(orig, dest);
            setToken((t) => t + 1);
          },
        },
      },
      premovable: { enabled: false },
    });
    const ro = new ResizeObserver(() => api.current?.redrawAll());
    ro.observe(el.current);
    return () => {
      ro.disconnect();
      api.current?.destroy();
      api.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Wischgesten und Mausrad für den Zugverlauf
  useEffect(() => {
    const node = el.current;
    if (!node) return;
    let start: { x: number; y: number; t: number; blocked: boolean } | null = null;
    const onStart = (e: TouchEvent) => {
      const p = propsRef.current;
      if (!p.onNavigate || e.touches.length !== 1) return;
      const t = e.touches[0];
      const rect = node.getBoundingClientRect();
      let file = Math.floor(((t.clientX - rect.left) / rect.width) * 8);
      let rank = 7 - Math.floor(((t.clientY - rect.top) / rect.height) * 8);
      if ((p.orientation ?? 'white') === 'black') {
        file = 7 - file;
        rank = 7 - rank;
      }
      const piece = pieceAt(p.fen, String.fromCharCode(97 + file) + (rank + 1));
      // Startet die Geste auf einer ziehbaren Figur, ist es ein Zug – keine Wischgeste
      const own = piece && (p.movable === 'both' || (p.movable === 'white' && piece === piece.toUpperCase()) || (p.movable === 'black' && piece === piece.toLowerCase()));
      start = { x: t.clientX, y: t.clientY, t: Date.now(), blocked: !!own };
    };
    const onEnd = (e: TouchEvent) => {
      const s = start;
      start = null;
      const p = propsRef.current;
      if (!s || s.blocked || !p.onNavigate) return;
      const t = e.changedTouches[0];
      const dx = t.clientX - s.x;
      const dy = t.clientY - s.y;
      if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.6 && Date.now() - s.t < 700) p.onNavigate(dx > 0 ? 'prev' : 'next');
    };
    let wheelLock = 0;
    const onWheel = (e: WheelEvent) => {
      const p = propsRef.current;
      if (!p.onNavigate || Math.abs(e.deltaY) < 4) return;
      e.preventDefault();
      const now = Date.now();
      if (now - wheelLock < 90) return;
      wheelLock = now;
      p.onNavigate(e.deltaY > 0 ? 'next' : 'prev');
    };
    node.addEventListener('touchstart', onStart, { passive: true });
    node.addEventListener('touchend', onEnd, { passive: true });
    node.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      node.removeEventListener('touchstart', onStart);
      node.removeEventListener('touchend', onEnd);
      node.removeEventListener('wheel', onWheel);
    };
  }, []);

  useEffect(() => {
    if (!api.current) return;
    const movableColor = props.viewOnly || promo ? undefined : (props.movable ?? undefined);
    api.current.set({
      fen: props.fen,
      orientation: props.orientation ?? 'white',
      turnColor: turn,
      check: props.check ?? false,
      lastMove: (props.lastMove ?? undefined) as Key[] | undefined,
      viewOnly: false,
      coordinates: props.coords ?? settings.coords,
      animation: { enabled: settings.animation > 0, duration: settings.animation },
      highlight: { lastMove: true, check: true, custom: props.highlight },
      movable: { color: movableColor, dests, showDests: settings.showDests },
      premovable: { enabled: !!props.premovable, events: {} },
      draggable: { enabled: !props.viewOnly },
      blockTouchScroll: !!movableColor,
      selectable: { enabled: !props.viewOnly },
    });
    if (props.premovable && props.movable === turn) {
      setTimeout(() => api.current?.playPremove(), 0);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.fen, props.orientation, turn, props.check, props.lastMove?.join(), props.movable, dests, props.viewOnly, props.highlight, props.coords, settings.coords, settings.animation, settings.showDests, token, promo]);

  useEffect(() => {
    api.current?.setAutoShapes(props.shapes ?? []);
  }, [props.shapes, token]);

  const orientation = props.orientation ?? 'white';
  let promoStyle: React.CSSProperties = {};
  if (promo) {
    const file = promo.to.charCodeAt(0) - 97;
    const col = orientation === 'white' ? file : 7 - file;
    const top = (promo.color === 'white') === (orientation === 'white');
    promoStyle = { left: `${col * 12.5}%`, [top ? 'top' : 'bottom']: 0, flexDirection: top ? 'column' : 'column-reverse' };
  }

  return (
    <div className={`board-shell ${props.className ?? ''}`}>
      <div ref={el} style={{ width: '100%', height: '100%' }} />
      {promo && (
        <div className="promo-overlay" onClick={() => setPromo(null)}>
          <div className="promo-col" style={promoStyle}>
            {(['q', 'n', 'r', 'b'] as const).map((r) => (
              <button
                key={r}
                onClick={(e) => {
                  e.stopPropagation();
                  const p = promo;
                  setPromo(null);
                  propsRef.current.onMove?.(p.from, p.to, r);
                }}
              >
                <span style={{ backgroundImage: `url(${pieceUrl(settings.pieceSet, promo.color === 'white' ? 'w' : 'b', r)})` }} />
              </button>
            ))}
          </div>
        </div>
      )}
      {props.children}
    </div>
  );
}
