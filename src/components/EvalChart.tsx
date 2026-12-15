import { useEffect, useId, useRef, useState } from 'react';
import { lineToCp, winPercent } from '../lib/engine';

/** Ein Punkt im Bewertungsverlauf: Index 0 = Ausgangsstellung, danach je ein Halbzug. */
export interface EvalChartPoint {
  /** Halbzug-Nummer der Stellung (für die Zugnummer im Tooltip) */
  ply: number;
  /** Bereits formatierter Zug, der zu dieser Stellung geführt hat ('' = Ausgangsstellung) */
  san: string;
  /** Bewertung aus Sicht von Weiß; undefined = noch nicht berechnet */
  cp?: number;
  mate?: number;
}

export interface EvalChartProgress {
  done: number;
  total: number;
}

export interface EvalChartProps {
  points: EvalChartPoint[];
  currentIndex: number;
  onSelect: (index: number) => void;
  /** Startet die schnelle Hintergrund-Berechnung aller Stellungen der Linie */
  onComputeAll?: () => void;
  onCancelCompute?: () => void;
  progress?: EvalChartProgress | null;
  /** Gesamthöhe inkl. Kopfzeile in px */
  height?: number;
}

const HEADER_H = 20;
const PAD_X = 6;
const PAD_Y = 4;

function hasEval(p: EvalChartPoint): boolean {
  return p.cp !== undefined || p.mate !== undefined;
}

/** Gewinnchance für Weiß in Prozent (0–100); Partieende (±10000 cp) wird auf 0/100 gekappt. */
function whiteWin(p: EvalChartPoint): number {
  const cp = lineToCp(p);
  if (cp >= 9000) return 100;
  if (cp <= -9000) return 0;
  return winPercent(cp);
}

function formatChartEval(p: EvalChartPoint): string {
  if (p.mate !== undefined) return p.mate === 0 ? '#' : `${p.mate > 0 ? '+' : '-'}M${Math.abs(p.mate)}`;
  if (p.cp === undefined) return '–';
  if (p.cp >= 10000) return '1-0 #';
  if (p.cp <= -10000) return '0-1 #';
  const v = p.cp / 100;
  return `${v > 0 ? '+' : ''}${v.toFixed(1)}`;
}

function moveLabel(p: EvalChartPoint): string {
  if (!p.san) return 'Ausgangsstellung';
  const num = Math.ceil(p.ply / 2);
  return `${num}${p.ply % 2 === 1 ? '.' : '…'} ${p.san}`;
}

/**
 * Kompakter Bewertungsverlauf wie in der Lichess-Analyse: Vorteil Weiß oberhalb der Nulllinie,
 * Vorteil Schwarz darunter. Klick springt zum Zug, Hover zeigt Zug und Bewertung.
 */
export default function EvalChart({
  points,
  currentIndex,
  onSelect,
  onComputeAll,
  onCancelCompute,
  progress,
  height = 84,
}: EvalChartProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [hover, setHover] = useState<number | null>(null);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const update = () => setWidth(Math.round(el.getBoundingClientRect().width));
    update();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', update);
      return () => window.removeEventListener('resize', update);
    }
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const chartH = Math.max(28, height - HEADER_H - 2);
  const n = points.length;
  const innerW = Math.max(1, width - PAD_X * 2);
  const innerH = chartH - PAD_Y * 2;
  const midY = PAD_Y + innerH / 2;

  const xAt = (i: number) => (n <= 1 ? PAD_X + innerW / 2 : PAD_X + (i * innerW) / (n - 1));
  const yAt = (p: EvalChartPoint) => PAD_Y + innerH * (1 - whiteWin(p) / 100);

  const known = points.reduce((acc, p) => acc + (hasEval(p) ? 1 : 0), 0);
  const missing = n - known;

  // Zusammenhängende Abschnitte mit Bewertung → Linie + Fläche zur Nulllinie
  const segments: { i: number; x: number; y: number }[][] = [];
  let curSeg: { i: number; x: number; y: number }[] = [];
  points.forEach((p, i) => {
    if (hasEval(p)) {
      curSeg.push({ i, x: xAt(i), y: yAt(p) });
    } else if (curSeg.length) {
      segments.push(curSeg);
      curSeg = [];
    }
  });
  if (curSeg.length) segments.push(curSeg);

  const linePath = segments
    .filter((s) => s.length > 1)
    .map((s) => s.map((pt, k) => `${k ? 'L' : 'M'}${pt.x.toFixed(1)},${pt.y.toFixed(1)}`).join(''))
    .join('');
  const areaPath = segments
    .filter((s) => s.length > 1)
    .map(
      (s) =>
        `M${s[0].x.toFixed(1)},${midY.toFixed(1)}` +
        s.map((pt) => `L${pt.x.toFixed(1)},${pt.y.toFixed(1)}`).join('') +
        `L${s[s.length - 1].x.toFixed(1)},${midY.toFixed(1)}Z`,
    )
    .join('');
  const dots = segments.filter((s) => s.length === 1).map((s) => s[0]);

  const indexFromClientX = (clientX: number): number | null => {
    const el = wrapRef.current;
    if (!el || n === 0) return null;
    const rect = el.getBoundingClientRect();
    const x = clientX - rect.left;
    if (n === 1) return 0;
    const raw = ((x - PAD_X) / innerW) * (n - 1);
    return Math.max(0, Math.min(n - 1, Math.round(raw)));
  };

  const cur = Math.max(0, Math.min(n - 1, currentIndex));
  const hoverPoint = hover !== null && points[hover] ? points[hover] : null;
  const curPoint = points[cur];
  const computing = Boolean(progress && progress.done < progress.total);
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');

  // Tooltip-Position: über dem Hover-Punkt, an den Rändern eingeklemmt
  const tipX = hover !== null ? Math.max(48, Math.min(width - 48, xAt(hover))) : 0;

  return (
    <div className="eval-chart" style={{ width: '100%', height, display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
      <div className="row tiny" style={{ height: HEADER_H, justifyContent: 'space-between', gap: 8, minWidth: 0 }}>
        <span className="muted" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
          Bewertungsverlauf
          {curPoint && hasEval(curPoint) ? ` · ${moveLabel(curPoint)} ${formatChartEval(curPoint)}` : ''}
        </span>
        {computing && progress ? (
          <span className="row" style={{ gap: 6, flexShrink: 0 }}>
            <span className="dim" style={{ fontVariantNumeric: 'tabular-nums' }}>
              {progress.done}/{progress.total}
            </span>
            {onCancelCompute && (
              <button type="button" className="btn btn-ghost btn-sm" style={{ padding: '0 6px', fontSize: 11 }} onClick={onCancelCompute}>
                Abbrechen
              </button>
            )}
          </span>
        ) : (
          onComputeAll &&
          n > 1 && (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              style={{ padding: '0 6px', fontSize: 11, flexShrink: 0 }}
              disabled={missing === 0}
              onClick={onComputeAll}
              title={missing === 0 ? 'Alle Stellungen dieser Linie sind bewertet' : `Stockfish (Tiefe 12) bewertet ${missing} Stellungen im Hintergrund`}
            >
              {missing === 0 ? 'Verlauf vollständig' : 'Verlauf berechnen'}
            </button>
          )
        )}
      </div>

      <div
        ref={wrapRef}
        style={{
          position: 'relative',
          height: chartH,
          borderRadius: 6,
          overflow: 'visible',
          cursor: n > 1 ? 'pointer' : 'default',
          background: 'var(--bg-2, rgba(0,0,0,0.25))',
          border: '1px solid var(--line)',
        }}
        role="group"
        aria-label="Bewertungsverlauf – klicke auf einen Punkt, um zum Zug zu springen"
        onMouseMove={(e) => setHover(indexFromClientX(e.clientX))}
        onMouseLeave={() => setHover(null)}
        onClick={(e) => {
          const idx = indexFromClientX(e.clientX);
          if (idx !== null) onSelect(idx);
        }}
      >
        {width > 0 && (
          <svg width={width} height={chartH} style={{ display: 'block' }} aria-hidden>
            <defs>
              <clipPath id={`ec-top-${uid}`}>
                <rect x={0} y={0} width={width} height={midY} />
              </clipPath>
              <clipPath id={`ec-bot-${uid}`}>
                <rect x={0} y={midY} width={width} height={chartH - midY} />
              </clipPath>
            </defs>
            {areaPath && (
              <>
                <path d={areaPath} fill="#f0eee8" fillOpacity={0.85} clipPath={`url(#ec-top-${uid})`} />
                <path d={areaPath} fill="#0b0c10" fillOpacity={0.75} clipPath={`url(#ec-bot-${uid})`} />
              </>
            )}
            <line x1={0} x2={width} y1={midY} y2={midY} stroke="var(--line-2, rgba(255,255,255,0.25))" strokeWidth={1} />
            {linePath && <path d={linePath} fill="none" stroke="var(--accent, #81b64c)" strokeWidth={1.6} strokeLinejoin="round" />}
            {dots.map((d) => (
              <circle key={d.i} cx={d.x} cy={d.y} r={1.8} fill="var(--accent, #81b64c)" />
            ))}
            {/* Aktueller Halbzug */}
            {n > 0 && (
              <>
                <line x1={xAt(cur)} x2={xAt(cur)} y1={0} y2={chartH} stroke="var(--accent, #81b64c)" strokeOpacity={0.7} strokeWidth={1.5} />
                {curPoint && hasEval(curPoint) && (
                  <circle cx={xAt(cur)} cy={yAt(curPoint)} r={3.4} fill="var(--accent, #81b64c)" stroke="var(--panel, #111)" strokeWidth={1.2} />
                )}
              </>
            )}
            {/* Hover */}
            {hover !== null && hover !== cur && (
              <line x1={xAt(hover)} x2={xAt(hover)} y1={0} y2={chartH} stroke="var(--text-2, #aaa)" strokeOpacity={0.5} strokeWidth={1} strokeDasharray="2 2" />
            )}
            {hoverPoint && hasEval(hoverPoint) && hover !== cur && (
              <circle cx={xAt(hover!)} cy={yAt(hoverPoint)} r={2.8} fill="var(--text, #eee)" />
            )}
          </svg>
        )}

        {n <= 1 && (
          <div className="tiny dim" style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', pointerEvents: 'none' }}>
            Ziehe, um den Verlauf zu füllen
          </div>
        )}

        {hoverPoint && (
          <div
            className="tiny"
            style={{
              position: 'absolute',
              left: tipX,
              bottom: chartH + 2,
              transform: 'translateX(-50%)',
              padding: '2px 7px',
              borderRadius: 5,
              background: 'var(--panel-3, #222)',
              border: '1px solid var(--line-2, #444)',
              color: 'var(--text)',
              whiteSpace: 'nowrap',
              pointerEvents: 'none',
              fontVariantNumeric: 'tabular-nums',
              zIndex: 5,
              boxShadow: '0 2px 8px rgba(0,0,0,0.35)',
            }}
          >
            {moveLabel(hoverPoint)} · <b>{formatChartEval(hoverPoint)}</b>
          </div>
        )}
      </div>
    </div>
  );
}
