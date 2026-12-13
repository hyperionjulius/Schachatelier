import { useCallback, useEffect, useRef, useState } from 'react';
import Board from '../components/Board';
import Icon from '../components/Icon';
import { usePuzzle } from '../components/usePuzzle';
import { loadBand, pickPuzzle } from '../lib/puzzles';
import { useStore } from '../lib/store';
import type { Puzzle } from '../lib/types';
import { navigate } from '../lib/router';
import { playSound } from '../lib/sound';
import { checkAchievements } from '../lib/achievements';

const DURATION = 180;
const COMBO_BONUS: [number, number][] = [
  [5, 3],
  [12, 5],
  [20, 7],
  [30, 10],
];

function comboProgress(c: number) {
  const steps = [0, 5, 12, 20, 30];
  if (c >= 30) return ((c - 30) % 10) / 10;
  const i = steps.findIndex((s) => s > c);
  return (c - steps[i - 1]) / (steps[i] - steps[i - 1]);
}

export default function Storm() {
  const rating = useStore((s) => s.puzzleRating.r);
  const best = useStore((s) => s.storm.best);
  const [phase, setPhase] = useState<'intro' | 'run' | 'end'>('intro');
  const [puzzle, setPuzzle] = useState<Puzzle | null>(null);
  const [timeLeft, setTimeLeft] = useState(DURATION);
  const [score, setScore] = useState(0);
  const [combo, setCombo] = useState(0);
  const [results, setResults] = useState<{ p: Puzzle; win: boolean }[]>([]);
  const [bonus, setBonus] = useState<string | null>(null);
  const count = useRef(0);
  const used = useRef(new Set<string>());
  const deadline = useRef(0);
  const start = Math.max(500, Math.min(1600, Math.round(rating - 450)));

  const next = useCallback(async () => {
    const target = start + count.current * 55;
    count.current++;
    const p = await pickPuzzle({ rating: target, exclude: used.current, spread: 60 });
    if (p) {
      used.current.add(p.id);
      setPuzzle(p);
      void loadBand(target + 200);
    }
  }, [start]);

  const begin = async () => {
    count.current = 0;
    used.current = new Set();
    setScore(0);
    setCombo(0);
    setResults([]);
    setTimeLeft(DURATION);
    await loadBand(start);
    deadline.current = Date.now() + DURATION * 1000;
    setPhase('run');
    void next();
  };

  useEffect(() => {
    if (phase !== 'run') return;
    const t = setInterval(() => {
      const left = Math.max(0, (deadline.current - Date.now()) / 1000);
      setTimeLeft(left);
      if (left <= 0) {
        setPhase('end');
      }
    }, 100);
    return () => clearInterval(t);
  }, [phase]);

  useEffect(() => {
    if (phase === 'end') {
      const prevBest = useStore.getState().storm.best;
      useStore.getState().stormResult(score);
      if (score > prevBest && score > 0) {
        playSound('victory');
      }
      checkAchievements();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  const addTime = (s: number) => {
    deadline.current += s * 1000;
    setBonus(`${s > 0 ? '+' : ''}${s}s`);
    setTimeout(() => setBonus(null), 900);
  };

  const pz = usePuzzle(phase === 'run' ? puzzle : null, {
    startDelay: 180,
    replyDelay: 120,
    // Kombo zählt jeden richtigen eigenen Zug
    onCorrectMove: () => {
      const n = combo + 1;
      const b = COMBO_BONUS.find(([at]) => at === n)?.[1] ?? (n > 30 && n % 10 === 0 ? 10 : 0);
      if (b) addTime(b);
      setCombo(n);
    },
    onResult: (win) => {
      if (!puzzle) return;
      setResults((r) => [...r, { p: puzzle, win }]);
      if (win) {
        setScore((s) => s + 1);
        setTimeout(() => void next(), 250);
      } else {
        setCombo(0);
        addTime(-10);
        setTimeout(() => void next(), 350);
      }
    },
  });

  const mm = Math.floor(timeLeft / 60);
  const ss = Math.floor(timeLeft % 60);

  if (phase === 'intro') {
    return (
      <div className="page" style={{ maxWidth: 720 }}>
        <div className="hero" style={{ textAlign: 'center', padding: 40 }}>
          <div
            style={{
              width: 56,
              height: 56,
              borderRadius: 14,
              background: 'var(--panel-2)',
              border: '1px solid var(--line-2)',
              display: 'grid',
              placeItems: 'center',
              margin: '0 auto',
              color: 'var(--accent)',
            }}
          >
            <Icon name="zap" size={26} />
          </div>
          <h1 style={{ marginTop: 14 }}>Aufgaben-Sturm</h1>
          <p className="muted" style={{ maxWidth: 480, margin: '10px auto 22px' }}>
            Löse in 3 Minuten so viele Aufgaben wie möglich. Sie starten leicht und werden immer schwerer. Ein Fehler kostet 10 Sekunden – richtige Züge in Folge bringen Bonuszeit.
          </p>
          <div className="row" style={{ justifyContent: 'center', gap: 30, marginBottom: 24 }}>
            <div className="stat">
              <span className="v">{best}</span>
              <span className="l">Rekord</span>
            </div>
            <div className="stat">
              <span className="v">{start}</span>
              <span className="l">Startniveau</span>
            </div>
          </div>
          <button className="btn btn-primary btn-lg" onClick={() => void begin()}>
            <Icon name="zap" /> Sturm starten
          </button>
        </div>
      </div>
    );
  }

  if (phase === 'end') {
    const wins = results.filter((r) => r.win);
    const highest = wins.reduce((m, r) => Math.max(m, r.p.rating), 0);
    return (
      <div className="page" style={{ maxWidth: 820 }}>
        <div className="hero" style={{ textAlign: 'center', padding: 36 }}>
          <div className="small muted">Dein Ergebnis</div>
          <div style={{ fontSize: 76, fontWeight: 850, lineHeight: 1.05, fontFamily: 'var(--font-display)' }}>{score}</div>
          {score >= best && score > 0 ? <div className="badge gold">Neuer Rekord!</div> : <div className="small muted">Rekord: {best}</div>}
          <div className="row" style={{ justifyContent: 'center', gap: 34, margin: '22px 0' }}>
            <div className="stat">
              <span className="v">{results.length}</span>
              <span className="l">Versucht</span>
            </div>
            <div className="stat">
              <span className="v">{results.length ? Math.round((wins.length / results.length) * 100) : 0}%</span>
              <span className="l">Genauigkeit</span>
            </div>
            <div className="stat">
              <span className="v">{highest || '–'}</span>
              <span className="l">Schwerste gelöst</span>
            </div>
          </div>
          <div className="row" style={{ justifyContent: 'center' }}>
            <button className="btn btn-primary btn-lg" onClick={() => void begin()}>
              <Icon name="refresh" /> Nochmal
            </button>
            <button className="btn btn-lg" onClick={() => navigate('/puzzles')}>
              Zur Übersicht
            </button>
          </div>
        </div>
        <div className="card section">
          <h3 style={{ marginBottom: 10 }}>Alle Aufgaben dieses Laufs</h3>
          <div className="row wrap" style={{ gap: 6 }}>
            {results.map((r, i) => (
              <button
                key={i}
                className="chip"
                style={{ color: r.win ? 'var(--accent)' : 'var(--red)' }}
                onClick={() => navigate(`/analysis?fen=${encodeURIComponent(r.p.fen)}&moves=${r.p.moves.join(',')}`)}
              >
                {r.win ? '✓' : '✕'} {r.p.rating}
              </button>
            ))}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="page page-wide">
      <div className="board-layout">
        <div className="board-col">
          <div className="board-size no-eval">
            <Board fen={pz.fen} orientation={pz.userColor} movable={pz.movable} lastMove={pz.lastMove} check={pz.check} onMove={pz.onMove} className={pz.status === 'wrong' ? 'shake' : ''} />
          </div>
        </div>
        <div className="side-panel">
          <div className="card" style={{ textAlign: 'center' }}>
            <div className={`storm-timer ${timeLeft < 20 ? 'down pulse' : ''}`}>
              {mm}:{String(ss).padStart(2, '0')}
              {bonus && (
                <span className={`small ${bonus.startsWith('-') ? 'down' : 'up'}`} style={{ marginLeft: 10, fontSize: 18 }}>
                  {bonus}
                </span>
              )}
            </div>
            <div className="row" style={{ justifyContent: 'center', gap: 30, marginTop: 8 }}>
              <div className="stat">
                <span className="v">{score}</span>
                <span className="l">Gelöst</span>
              </div>
              <div className="stat">
                <span className="v" style={{ color: 'var(--gold)' }}>{combo}</span>
                <span className="l">Kombo</span>
              </div>
            </div>
            <div className="progress gold" style={{ marginTop: 12 }}>
              <div style={{ width: `${comboProgress(combo) * 100}%` }} />
            </div>
            <div className="tiny dim" style={{ marginTop: 6 }}>Bonuszeit bei 5 · 12 · 20 · 30 Zügen in Folge</div>
          </div>
          <div className="card">
            <div className="small muted" style={{ marginBottom: 6 }}>
              Du spielst <b style={{ color: 'var(--text)' }}>{pz.userColor === 'white' ? 'Weiß' : 'Schwarz'}</b> · Aufgabe {puzzle?.rating}
            </div>
            <div className="row wrap" style={{ gap: 3 }}>
              {results.slice(-40).map((r, i) => (
                <div key={i} style={{ width: 12, height: 12, borderRadius: 3, background: r.win ? 'var(--accent)' : 'var(--red)' }} />
              ))}
            </div>
          </div>
          <button className="btn btn-ghost" onClick={() => setPhase('end')}>
            <Icon name="flag" /> Lauf beenden
          </button>
        </div>
      </div>
    </div>
  );
}
