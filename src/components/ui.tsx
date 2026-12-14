import { useEffect, useRef, type ReactNode } from 'react';
import { create } from 'zustand';
import { formatEval, winPercent, type EngineLine } from '../lib/engine';
import { materialInfo, PIECE_GLYPH } from '../lib/chess';

// ---------- Toasts ----------
interface Toast {
  id: number;
  icon: string;
  title: string;
  text?: string;
}
export const useToasts = create<{ list: Toast[]; push: (t: Omit<Toast, 'id'>) => void }>((set, get) => ({
  list: [],
  push: (t) => {
    const id = Date.now() + Math.random();
    set({ list: [...get().list, { ...t, id }] });
    setTimeout(() => set({ list: get().list.filter((x) => x.id !== id) }), 4200);
  },
}));
export const toast = (t: Omit<Toast, 'id'>) => useToasts.getState().push(t);

export function Toasts() {
  const list = useToasts((s) => s.list);
  return (
    <div className="toasts">
      {list.map((t) => (
        <div className="toast" key={t.id}>
          <div className="t-icon">{t.icon}</div>
          <div>
            <div style={{ fontWeight: 700 }}>{t.title}</div>
            {t.text && <div className="small muted">{t.text}</div>}
          </div>
        </div>
      ))}
    </div>
  );
}

// ---------- Modal ----------
export function Modal({ children, onClose, width }: { children: ReactNode; onClose?: () => void; width?: number }) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose?.();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onClose]);
  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal" style={width ? { width: `min(${width}px, 100%)` } : undefined} onClick={(e) => e.stopPropagation()}>
        {children}
      </div>
    </div>
  );
}

// ---------- Fortschrittsring ----------
export function Ring({ value, size = 84, stroke = 9, color = 'var(--accent)', children }: { value: number; size?: number; stroke?: number; color?: string; children?: ReactNode }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const v = Math.max(0, Math.min(1, value));
  return (
    <div className="ring" style={{ width: size, height: size }}>
      <svg width={size} height={size}>
        <circle cx={size / 2} cy={size / 2} r={r} stroke="var(--panel-3)" strokeWidth={stroke} fill="none" />
        <circle cx={size / 2} cy={size / 2} r={r} stroke={color} strokeWidth={stroke} fill="none" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - v)} style={{ transition: 'stroke-dashoffset 0.6s ease' }} />
      </svg>
      <div className="inner">{children}</div>
    </div>
  );
}

// ---------- Bewertungsbalken ----------
export function EvalBar({ line, orientation, height }: { line?: Pick<EngineLine, 'cp' | 'mate'>; orientation: 'white' | 'black'; height?: number | string }) {
  let pct = 50;
  if (line) {
    if (line.mate !== undefined) pct = line.mate > 0 ? 100 : line.mate < 0 ? 0 : 50;
    else pct = winPercent(line.cp ?? 0);
  }
  const label = line ? formatEval(line).replace('+', '') : '';
  const whiteAhead = pct >= 50;
  const flipped = orientation === 'black';
  // Label sitzt auf der Seite des Führenden
  const labelAtBottom = whiteAhead !== flipped;
  return (
    <div className={`eval-bar ${flipped ? 'flipped' : ''}`} style={{ height }}>
      <div className="mid" />
      <div className="white-part" style={{ transform: `scaleY(${pct / 100})` }} />
      <div className={`label ${labelAtBottom ? 'bottom' : 'top'}`} style={{ color: whiteAhead ? '#333' : '#eee' }}>
        {label}
      </div>
    </div>
  );
}

// ---------- Geschlagene Figuren ----------
export function Captured({ fen, color }: { fen: string; color: 'white' | 'black' }) {
  const info = materialInfo(fen);
  const pieces = color === 'white' ? info.capturedByWhite : info.capturedByBlack;
  const adv = color === 'white' ? info.diff : -info.diff;
  return (
    <div className="captured">
      {pieces.map((p, i) => (
        <span key={i} style={{ marginLeft: i && pieces[i - 1] !== p ? 4 : -3 }}>
          {PIECE_GLYPH[p]}
        </span>
      ))}
      {adv > 0 && <span className="mat">+{adv}</span>}
    </div>
  );
}

// ---------- Liniendiagramm ----------
export function LineChart({ data, height = 140, color = 'var(--accent)', labels }: { data: number[]; height?: number; color?: string; labels?: string[] }) {
  if (data.length < 2) return <div className="empty small" style={{ padding: 20 }}>Noch zu wenige Daten für ein Diagramm.</div>;
  const w = 600;
  const min = Math.min(...data);
  const max = Math.max(...data);
  const pad = Math.max(20, (max - min) * 0.15);
  const lo = min - pad;
  const hi = max + pad;
  const x = (i: number) => (i / (data.length - 1)) * w;
  const y = (v: number) => height - ((v - lo) / (hi - lo)) * height;
  const d = data.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  const area = `${d} L${w},${height} L0,${height} Z`;
  const id = `lg${Math.round(Math.random() * 1e6)}`;
  return (
    <div>
      <svg viewBox={`0 0 ${w} ${height}`} preserveAspectRatio="none" style={{ width: '100%', height, display: 'block' }}>
        <defs>
          <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor={color} stopOpacity="0.35" />
            <stop offset="1" stopColor={color} stopOpacity="0" />
          </linearGradient>
        </defs>
        <path d={area} fill={`url(#${id})`} />
        <path d={d} fill="none" stroke={color} strokeWidth="2.5" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
      </svg>
      <div className="spread tiny dim" style={{ marginTop: 4 }}>
        <span>{labels?.[0] ?? Math.round(data[0])}</span>
        <span>
          min {Math.round(min)} · max {Math.round(max)}
        </span>
        <span>{labels?.[1] ?? Math.round(data[data.length - 1])}</span>
      </div>
    </div>
  );
}

// ---------- Bewertungsverlauf einer Partie ----------
export function EvalGraph({ evals, current, onSelect, marks, height = 110 }: { evals: number[]; current: number; onSelect: (ply: number) => void; marks?: { ply: number; color: string }[]; height?: number }) {
  const w = 600;
  const h = height;
  const ref = useRef<SVGSVGElement>(null);
  if (evals.length < 2) return null;
  const x = (i: number) => (i / (evals.length - 1)) * w;
  const y = (cp: number) => h - (winPercent(cp) / 100) * h;
  const pts = evals.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`);
  const area = `M0,${h} L${pts.join(' L')} L${w},${h} Z`;
  const click = (e: React.MouseEvent) => {
    const rect = ref.current!.getBoundingClientRect();
    const rel = (e.clientX - rect.left) / rect.width;
    onSelect(Math.max(0, Math.min(evals.length - 1, Math.round(rel * (evals.length - 1)))));
  };
  return (
    <svg ref={ref} viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" onClick={click} style={{ width: '100%', height: h, display: 'block', cursor: 'pointer', borderRadius: 8, background: '#3a3835' }}>
      <path d={area} fill="#e8e8e8" />
      <line x1="0" x2={w} y1={h / 2} y2={h / 2} stroke="rgba(120,120,120,0.6)" strokeWidth="1" vectorEffect="non-scaling-stroke" />
      {marks?.map((m) => (
        <circle key={m.ply} cx={x(m.ply)} cy={y(evals[m.ply])} r="3.5" fill={m.color} stroke="#222" strokeWidth="1" vectorEffect="non-scaling-stroke" />
      ))}
      <line x1={x(current)} x2={x(current)} y1="0" y2={h} stroke="var(--blue)" strokeWidth="2" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

// ---------- Konfetti ----------
export function Confetti({ run }: { run: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!run || !ref.current) return;
    const c = ref.current;
    const ctx = c.getContext('2d')!;
    c.width = window.innerWidth;
    c.height = window.innerHeight;
    const colors = ['#81c35a', '#f4b740', '#4ea1f3', '#ef5b57', '#a984f5', '#26c2a3'];
    const parts = Array.from({ length: 140 }, () => ({
      x: c.width / 2 + (Math.random() - 0.5) * 200,
      y: c.height * 0.45,
      vx: (Math.random() - 0.5) * 16,
      vy: -Math.random() * 16 - 4,
      r: Math.random() * 6 + 4,
      rot: Math.random() * 6,
      vr: (Math.random() - 0.5) * 0.3,
      col: colors[Math.floor(Math.random() * colors.length)],
    }));
    let frame = 0;
    let raf = 0;
    const tick = () => {
      frame++;
      ctx.clearRect(0, 0, c.width, c.height);
      for (const p of parts) {
        p.vy += 0.42;
        p.vx *= 0.99;
        p.x += p.vx;
        p.y += p.vy;
        p.rot += p.vr;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = p.col;
        ctx.globalAlpha = Math.max(0, 1 - frame / 140);
        ctx.fillRect(-p.r / 2, -p.r / 4, p.r, p.r / 2);
        ctx.restore();
      }
      if (frame < 140) raf = requestAnimationFrame(tick);
      else ctx.clearRect(0, 0, c.width, c.height);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, [run]);
  return <canvas ref={ref} className="confetti" />;
}

export function Toggle({ on, onChange }: { on: boolean; onChange: (v: boolean) => void }) {
  return <button className={`toggle ${on ? 'on' : ''}`} onClick={() => onChange(!on)} aria-pressed={on} />;
}

export function Seg<T extends string | number>({ value, options, onChange }: { value: T; options: { v: T; l: ReactNode }[]; onChange: (v: T) => void }) {
  return (
    <div className="seg">
      {options.map((o) => (
        <button key={String(o.v)} className={o.v === value ? 'on' : ''} onClick={() => onChange(o.v)}>
          {o.l}
        </button>
      ))}
    </div>
  );
}
