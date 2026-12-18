import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Chessground } from '@lichess-org/chessground';
import type { Api } from '@lichess-org/chessground/api';
import type { Config } from '@lichess-org/chessground/config';
import type { Key, Color } from '@lichess-org/chessground/types';
import type { DrawShape } from '@lichess-org/chessground/draw';
import '@lichess-org/chessground/assets/chessground.base.css';
import { Chess } from 'chess.js';
import { toDests, turnColor as fenTurn } from '../lib/chess';
import { useStore } from '../lib/store';
import { appearanceStore } from '../app/appearance';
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
  const resyncTimer = useRef<number | null>(null);
  const prevCfg = useRef<{ coords: boolean; animation: number; premovable: boolean; viewOnly: boolean } | null>(null);
  const prevShapesKey = useRef<string | null>(null);
  const [token, setToken] = useState(0);
  const [promo, setPromo] = useState<{ from: string; to: string; color: Color } | null>(null);
  const settings = useStore((s) => s.settings);
  const { reducedMotion } = appearanceStore.useAppearance();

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
    const scheduleResync = (prevFen: string) => {
      if (resyncTimer.current !== null) window.clearTimeout(resyncTimer.current);
      resyncTimer.current = window.setTimeout(() => {
        resyncTimer.current = null;
        if (api.current && propsRef.current.fen === prevFen) {
          setToken((t) => t + 1);
        }
      }, 0);
    };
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
            const prevFen = p.fen;
            const piece = api.current?.state.pieces.get(dest);
            if (piece?.role === 'pawn' && (dest[1] === '8' || dest[1] === '1')) {
              if (p.autoQueen) {
                p.onMove?.(orig, dest, 'q');
                scheduleResync(prevFen);
              } else {
                setPromo({ from: orig, to: dest, color: piece.color });
              }
              return;
            }
            p.onMove?.(orig, dest);
            scheduleResync(prevFen);
          },
        },
      },
      draggable: { enabled: !props.viewOnly, distance: 2, autoDistance: false },
      selectable: { enabled: !props.viewOnly },
      premovable: { enabled: false },
    });
    const ro = new ResizeObserver(() => api.current?.redrawAll());
    ro.observe(el.current);
    // Chessground merkt sich die Brettposition und aktualisiert sie nur bei Scrollen/Größenänderung.
    // Verschiebt sich das Brett, weil darüber oder darunter etwas ein-/ausgeblendet wird
    // (Zugleiste, Feedback-Zeile auf dem Handy), landen Taps sonst auf falschen Feldern.
    // Deshalb vor jeder Berührung/jedem Klick die Position neu messen lassen.
    const node = el.current;
    const freshBounds = () => api.current?.state.dom.bounds.clear();
    node.addEventListener('touchstart', freshBounds, { capture: true, passive: true });
    node.addEventListener('mousedown', freshBounds, { capture: true, passive: true });
    return () => {
      node.removeEventListener('touchstart', freshBounds, { capture: true });
      node.removeEventListener('mousedown', freshBounds, { capture: true });
      if (resyncTimer.current !== null) {
        window.clearTimeout(resyncTimer.current);
        resyncTimer.current = null;
      }
      prevCfg.current = null;
      prevShapesKey.current = null;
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
    if (resyncTimer.current !== null) {
      window.clearTimeout(resyncTimer.current);
      resyncTimer.current = null;
    }
    const movableColor = props.viewOnly || promo ? undefined : (props.movable ?? undefined);
    const coords = props.coords ?? settings.coords;
    // Reduzierte Bewegung schaltet auch die Figurenbewegung ab
    const animation = reducedMotion ? 0 : settings.animation;
    const premovable = !!props.premovable;
    const viewOnly = !!props.viewOnly;
    const prev = prevCfg.current;

    const cfg: Config = {
      fen: props.fen,
      orientation: props.orientation ?? 'white',
      turnColor: turn,
      check: props.check ?? false,
      lastMove: (props.lastMove ?? undefined) as Key[] | undefined,
      highlight: { lastMove: true, check: true, custom: props.highlight },
      movable: { color: movableColor, dests, showDests: settings.showDests },
      blockTouchScroll: !!movableColor,
    };

    if (!prev || prev.coords !== coords) cfg.coordinates = coords;
    if (!prev || prev.animation !== animation) cfg.animation = animation > 0 ? { enabled: true, duration: animation } : { enabled: false, duration: 0 };
    if (!prev || prev.premovable !== premovable) cfg.premovable = { enabled: premovable, events: {} };
    if (!prev || prev.viewOnly !== viewOnly) {
      cfg.viewOnly = false;
      cfg.draggable = { enabled: !viewOnly, distance: 2, autoDistance: false };
      cfg.selectable = { enabled: !viewOnly };
    }
    prevCfg.current = { coords, animation, premovable, viewOnly };

    api.current.set(cfg);
    if (premovable && props.movable === turn) {
      const id = window.setTimeout(() => api.current?.playPremove(), 0);
      return () => window.clearTimeout(id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.fen, props.orientation, turn, props.check, props.lastMove?.join(), props.movable, dests, props.viewOnly, props.highlight, props.coords, props.premovable, settings.coords, settings.animation, reducedMotion, settings.showDests, token, promo]);

  useEffect(() => {
    const shapes = props.shapes ?? [];
    const key = shapes.length ? JSON.stringify(shapes) : '';
    if (prevShapesKey.current === key) return;
    prevShapesKey.current = key;
    api.current?.setAutoShapes(shapes);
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
