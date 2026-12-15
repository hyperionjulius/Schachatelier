import { useEffect, useRef, useState } from 'react';
import { Button, Page, PageHeader, Seg } from '../design/react/index.ts';
import Board from '../components/Board';
import { useStore } from '../lib/store';
import { ALL_SQUARES } from '../lib/chess';
import { playSound } from '../lib/sound';
import { checkAchievements } from '../lib/achievements';

const EMPTY = '8/8/8/8/8/8/8/8 w - - 0 1';
const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const DURATION = 30;

export default function Coordinates() {
  const best = useStore((s) => s.coordBest);
  const [orientation, setOrientation] = useState<'white' | 'black'>('white');
  const [pieces, setPieces] = useState(false);
  const [running, setRunning] = useState(false);
  const [target, setTarget] = useState('');
  const [nextTarget, setNextTarget] = useState('');
  const [score, setScore] = useState(0);
  const [left, setLeft] = useState(DURATION);
  const [flash, setFlash] = useState<{ sq: string; ok: boolean } | null>(null);
  const deadline = useRef(0);

  const rand = (not?: string) => {
    let s = not;
    while (s === not) s = ALL_SQUARES[Math.floor(Math.random() * 64)];
    return s!;
  };

  const start = () => {
    const t = rand();
    setTarget(t);
    setNextTarget(rand(t));
    setScore(0);
    setLeft(DURATION);
    deadline.current = Date.now() + DURATION * 1000;
    setRunning(true);
  };

  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => {
      const l = Math.max(0, (deadline.current - Date.now()) / 1000);
      setLeft(l);
      if (l <= 0) {
        setRunning(false);
        useStore.getState().coordResult(score);
        checkAchievements();
        playSound('notify');
      }
    }, 100);
    return () => clearInterval(t);
  }, [running, score]);

  const click = (sq: string) => {
    if (!running) return;
    const ok = sq === target;
    setFlash({ sq, ok });
    setTimeout(() => setFlash(null), 220);
    if (ok) {
      setScore((s) => s + 1);
      setTarget(nextTarget);
      setNextTarget(rand(nextTarget));
    } else playSound('error');
  };

  const squares = orientation === 'white' ? ALL_SQUARES : [...ALL_SQUARES].reverse();

  return (
    <Page width="wide">
      <PageHeader title="Koordinaten" back="/puzzles" />
      <div className="board-layout">
        <div className="board-col">
          <div className="board-size no-eval">
            <Board fen={pieces ? START : EMPTY} orientation={orientation} viewOnly coords={!running}>
              <div className="coord-grid">
                {squares.map((sq) => (
                  <div key={sq} onClick={() => click(sq)} className={flash?.sq === sq ? (flash.ok ? 'flash-good' : 'flash-bad') : ''} />
                ))}
              </div>
              {running && (
                <div className="board-overlay-msg">
                  <div className="sa-coord-target">
                    {target}
                    <span className="sa-coord-next">{nextTarget}</span>
                  </div>
                </div>
              )}
            </Board>
          </div>
        </div>
        <div className="side-panel">
          <div className="card stack">
            <h2>Koordinatentraining</h2>
            <p className="text-sm muted">
              Klicke so schnell wie möglich auf das angezeigte Feld. Wer die Felder blind kennt, liest Notation flüssiger und rechnet Varianten sicherer.
            </p>
          </div>
          <div className="card">
            <div className="stat-grid">
              <div className="stat">
                <span className="stat-label">Treffer</span>
                <span className="stat-value">{score}</span>
              </div>
              <div className="stat">
                <span className="stat-label">Zeit</span>
                <span className="stat-value">{left.toFixed(0)} s</span>
              </div>
              <div className="stat">
                <span className="stat-label">Rekord</span>
                <span className="stat-value">{best}</span>
              </div>
            </div>
          </div>
          {!running && (
            <>
              <div className="card stack">
                <div className="spread">
                  <span className="text-sm muted">Perspektive</span>
                  <Seg label="Perspektive" value={orientation} options={[{ value: 'white', label: 'Weiß' }, { value: 'black', label: 'Schwarz' }]} onChange={setOrientation} />
                </div>
                <div className="spread">
                  <span className="text-sm muted">Figuren anzeigen</span>
                  <Seg label="Figuren anzeigen" value={pieces ? '1' : '0'} options={[{ value: '0', label: 'Nein' }, { value: '1', label: 'Ja' }]} onChange={(v) => setPieces(v === '1')} />
                </div>
              </div>
              <Button variant="primary" size="lg" block icon="play" onClick={start}>
                {score ? 'Nochmal' : 'Start'}
              </Button>
            </>
          )}
        </div>
      </div>
    </Page>
  );
}
