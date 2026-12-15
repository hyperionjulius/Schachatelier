import { useCallback, useEffect, useRef, useState } from 'react';
import { Button, Icon, Page, PageHeader, navigate } from '../design/react/index.ts';
import Board from '../components/Board';
import { usePuzzle } from '../components/usePuzzle';
import { loadBand, pickPuzzle } from '../lib/puzzles';
import { useStore } from '../lib/store';
import type { Puzzle } from '../lib/types';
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
      <Page width="narrow">
        <PageHeader title="Sturm" back="/puzzles" />
        <div className="hero sa-center-hero">
          <div className="list-lead is-accent sa-hero-icon">
            <Icon name="zap" size={26} />
          </div>
          <h2 className="sa-hero-title">Aufgaben-Sturm</h2>
          <p className="muted sa-hero-desc">
            Löse in 3 Minuten so viele Aufgaben wie möglich. Sie starten leicht und werden immer schwerer. Ein Fehler kostet 10 Sekunden – richtige Züge in Folge bringen Bonuszeit.
          </p>
          <div className="cluster sa-center-row sa-mb-16">
            <div className="stat">
              <span className="stat-label">Rekord</span>
              <span className="stat-value">{best}</span>
            </div>
            <div className="stat">
              <span className="stat-label">Startniveau</span>
              <span className="stat-value">{start}</span>
            </div>
          </div>
          <Button variant="primary" size="lg" icon="zap" onClick={() => void begin()}>
            Sturm starten
          </Button>
        </div>
      </Page>
    );
  }

  if (phase === 'end') {
    const wins = results.filter((r) => r.win);
    const highest = wins.reduce((m, r) => Math.max(m, r.p.rating), 0);
    return (
      <Page width="narrow">
        <PageHeader title="Sturm-Ergebnis" back="/puzzles" />
        <div className="hero sa-center-hero">
          <div className="text-sm muted">Dein Ergebnis</div>
          <div className="sa-big-score num">{score}</div>
          {score >= best && score > 0 ? <span className="badge is-warning">Neuer Rekord!</span> : <div className="text-sm muted">Rekord: {best}</div>}
          <div className="stat-grid sa-my-16">
            <div className="stat">
              <span className="stat-label">Versucht</span>
              <span className="stat-value">{results.length}</span>
            </div>
            <div className="stat">
              <span className="stat-label">Genauigkeit</span>
              <span className="stat-value">{results.length ? Math.round((wins.length / results.length) * 100) : 0} %</span>
            </div>
            <div className="stat">
              <span className="stat-label">Schwerste gelöst</span>
              <span className="stat-value">{highest || '–'}</span>
            </div>
          </div>
          <div className="btn-row sa-center-row">
            <Button variant="primary" size="lg" icon="refresh" onClick={() => void begin()}>
              Nochmal
            </Button>
            <Button size="lg" onClick={() => navigate('/puzzles')}>
              Zur Übersicht
            </Button>
          </div>
        </div>
        <div className="card section stack">
          <h3>Alle Aufgaben dieses Laufs</h3>
          <div className="cluster">
            {results.map((r, i) => (
              <button
                key={i}
                type="button"
                className={`chip ${r.win ? 'sa-chip-win' : 'sa-chip-loss'}`}
                onClick={() => navigate(`/analysis?fen=${encodeURIComponent(r.p.fen)}&moves=${r.p.moves.join(',')}`)}
              >
                <Icon name={r.win ? 'check' : 'x'} size={14} /> {r.p.rating}
              </button>
            ))}
          </div>
        </div>
      </Page>
    );
  }

  return (
    <Page width="wide">
      <PageHeader title="Sturm" back="/puzzles" />
      <div className="board-layout">
        <div className="board-col">
          <div className="board-size no-eval">
            <Board fen={pz.fen} orientation={pz.userColor} movable={pz.movable} lastMove={pz.lastMove} check={pz.check} onMove={pz.onMove} className={pz.status === 'wrong' ? 'shake' : ''} />
          </div>
        </div>
        <div className="side-panel">
          <div className="card stack sa-text-center">
            <div className={`storm-timer num ${timeLeft < 20 ? 'down pulse' : ''}`}>
              {mm}:{String(ss).padStart(2, '0')}
              {bonus ? (
                <span className={`sa-storm-bonus ${bonus.startsWith('-') ? 'down' : 'up'}`}>
                  {bonus}
                </span>
              ) : null}
            </div>
            <div className="stat-grid">
              <div className="stat">
                <span className="stat-label">Gelöst</span>
                <span className="stat-value">{score}</span>
              </div>
              <div className="stat">
                <span className="stat-label">Kombo</span>
                <span className="stat-value text-warning">{combo}</span>
              </div>
            </div>
            <div className="progress">
              <span style={{ width: `${comboProgress(combo) * 100}%`, background: 'var(--sa-gold)' }} />
            </div>
            <div className="text-xs muted">Bonuszeit bei 5 · 12 · 20 · 30 Zügen in Folge</div>
          </div>
          <div className="card stack">
            <div className="text-sm muted">
              Du spielst <strong className="sa-strong">{pz.userColor === 'white' ? 'Weiß' : 'Schwarz'}</strong> · Aufgabe {puzzle?.rating}
            </div>
            <div className="cluster">
              {results.slice(-40).map((r, i) => (
                <div key={i} className={`sa-mini-dot ${r.win ? 'is-win' : 'is-loss'}`} />
              ))}
            </div>
          </div>
          <Button variant="ghost" icon="flag" onClick={() => setPhase('end')}>
            Lauf beenden
          </Button>
        </div>
      </div>
    </Page>
  );
}
