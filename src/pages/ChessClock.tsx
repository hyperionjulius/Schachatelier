import { useEffect, useRef, useState } from 'react';
import { Button, Icon, Page, PageHeader, Seg } from '../design/react/index.ts';
import { playSound } from '../lib/sound';

// Schachuhr fürs echte Brett: Handy zwischen die Spieler legen, jeder tippt nach seinem Zug auf seine Hälfte.

const PRESETS = [
  { value: '1+0', label: '1+0' },
  { value: '3+0', label: '3+0' },
  { value: '3+2', label: '3+2' },
  { value: '5+0', label: '5+0' },
  { value: '5+3', label: '5+3' },
  { value: '10+0', label: '10+0' },
  { value: '10+5', label: '10+5' },
  { value: '15+10', label: '15+10' },
  { value: '30+0', label: '30+0' },
  { value: '90+30', label: '90+30' },
];

type Side = 'top' | 'bottom';
const PREF_KEY = 'selfchess-clock';

function loadPref(): { tc: string; custom: [number, number] } {
  try {
    const p = JSON.parse(localStorage.getItem(PREF_KEY) ?? '');
    if (p?.tc) return p;
  } catch {
    /* Standardwerte */
  }
  return { tc: '5+3', custom: [12, 3] };
}

export function fmtClock(ms: number) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  if (ms < 10_000) return `0:${(Math.max(0, ms) / 1000).toFixed(1).padStart(4, '0')}`;
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}` : `${m}:${String(s % 60).padStart(2, '0')}`;
}

export default function ChessClock() {
  const [pref, setPref] = useState(loadPref);
  const [running, setRunning] = useState(false);
  const tcStr = pref.tc === 'custom' ? `${pref.custom[0]}+${pref.custom[1]}` : pref.tc;

  const save = (p: typeof pref) => {
    setPref(p);
    try {
      localStorage.setItem(PREF_KEY, JSON.stringify(p));
    } catch {
      /* egal */
    }
  };

  if (running) return <ClockFace tc={tcStr} onExit={() => setRunning(false)} />;

  return (
    <Page width="narrow">
      <PageHeader
        title="Schachuhr"
        subtitle="Für Partien am echten Brett: Lege das Handy zwischen euch. Wer gezogen hat, tippt auf seine Hälfte."
        back="/play"
      />
      <div className="card stack">
        <div className="field">
          <span className="field-label">Bedenkzeit (Minuten + Sekunden pro Zug)</span>
          <Seg label="Bedenkzeit" value={pref.tc} options={[...PRESETS, { value: 'custom', label: 'Eigene' }]} onChange={(tc) => save({ ...pref, tc })} />
        </div>
        {pref.tc === 'custom' && (
          <div className="grid grid-2">
            <label className="field">
              <span className="field-label">Minuten</span>
              <input className="input" type="number" min={1} max={300} value={pref.custom[0]} onChange={(e) => save({ ...pref, custom: [Math.max(1, Math.min(300, +e.target.value || 1)), pref.custom[1]] })} />
            </label>
            <label className="field">
              <span className="field-label">Sekunden Zuschlag</span>
              <input className="input" type="number" min={0} max={120} value={pref.custom[1]} onChange={(e) => save({ ...pref, custom: [pref.custom[0], Math.max(0, Math.min(120, +e.target.value || 0))] })} />
            </label>
          </div>
        )}
        <Button variant="primary" size="lg" block icon="clock" onClick={() => setRunning(true)}>
          Uhr starten ({tcStr})
        </Button>
        <p className="text-xs muted">Der Bildschirm bleibt an, solange die Uhr läuft. Schwarz tippt zuerst – dann läuft die Zeit von Weiß.</p>
      </div>
    </Page>
  );
}

function ClockFace({ tc, onExit }: { tc: string; onExit: () => void }) {
  const [base, inc] = tc.split('+').map(Number);
  const [times, setTimes] = useState<Record<Side, number>>({ top: base * 60_000, bottom: base * 60_000 });
  const timesRef = useRef(times);
  timesRef.current = times;
  const [moves, setMoves] = useState<Record<Side, number>>({ top: 0, bottom: 0 });
  const [active, setActive] = useState<Side | null>(null);
  const [paused, setPaused] = useState(false);
  const [flag, setFlag] = useState<Side | null>(null);
  const last = useRef(Date.now());
  const warned = useRef<Record<Side, boolean>>({ top: false, bottom: false });

  // Bildschirm anlassen
  useEffect(() => {
    let lock: { release: () => Promise<void> } | null = null;
    const req = () =>
      (navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<{ release: () => Promise<void> }> } }).wakeLock
        ?.request('screen')
        .then((l) => (lock = l))
        .catch(() => undefined);
    void req();
    const onVis = () => document.visibilityState === 'visible' && void req();
    document.addEventListener('visibilitychange', onVis);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      void lock?.release().catch(() => undefined);
    };
  }, []);

  useEffect(() => {
    if (!active || paused || flag) return;
    last.current = Date.now();
    const t = setInterval(() => {
      const now = Date.now();
      const left = timesRef.current[active] - (now - last.current);
      last.current = now;
      if (left <= 0) {
        setFlag(active);
        playSound('defeat');
        navigator.vibrate?.([200, 100, 200]);
      } else if (left < 10_000 && !warned.current[active]) {
        warned.current[active] = true;
        playSound('lowtime');
      }
      timesRef.current = { ...timesRef.current, [active]: Math.max(0, left) };
      setTimes(timesRef.current);
    }, 50);
    return () => clearInterval(t);
  }, [active, paused, flag]);

  const press = (side: Side) => {
    if (flag || paused) return;
    if (active && active !== side) return; // nur die laufende Seite darf drücken
    const other: Side = side === 'top' ? 'bottom' : 'top';
    if (active === side) {
      setTimes((cur) => ({ ...cur, [side]: cur[side] + inc * 1000 }));
      setMoves((m) => ({ ...m, [side]: m[side] + 1 }));
    }
    setActive(other);
    playSound('move');
    navigator.vibrate?.(15);
  };

  const reset = () => {
    setTimes({ top: base * 60_000, bottom: base * 60_000 });
    setMoves({ top: 0, bottom: 0 });
    setActive(null);
    setPaused(false);
    setFlag(null);
    warned.current = { top: false, bottom: false };
  };

  const face = (side: Side) => (
    <button
      className={`clock-side ${side} ${active === side && !paused ? 'active' : ''} ${times[side] < 20_000 ? 'low' : ''} ${flag === side ? 'flagged' : ''}`}
      onPointerDown={(e) => {
        e.preventDefault();
        press(side);
      }}
    >
      {fmtClock(times[side])}
      <span className="moves-count">{flag === side ? 'Zeit abgelaufen' : !active ? (side === 'top' ? 'Schwarz tippt zum Start' : 'Weiß') : `${moves[side]} Züge`}</span>
    </button>
  );

  return (
    <div className="chess-clock">
      {face('top')}
      <div className="clock-controls">
        <button className="btn" onClick={onExit} aria-label="Beenden">
          <Icon name="x" />
        </button>
        <button className="btn" onClick={() => setPaused((p) => !p)} disabled={!active || !!flag} aria-label={paused ? 'Weiter' : 'Pause'}>
          <Icon name={paused ? 'play' : 'pause'} />
        </button>
        <button className="btn" onClick={reset} aria-label="Zurücksetzen">
          <Icon name="refresh" />
        </button>
        <span className="badge sa-self-center">{tc}</span>
      </div>
      {face('bottom')}
    </div>
  );
}
