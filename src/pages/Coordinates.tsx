import { useEffect, useRef, useState } from 'react';
import Board from '../components/Board';
import Icon from '../components/Icon';
import { Seg } from '../components/ui';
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
    <div className="page page-wide">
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
                  <div style={{ fontSize: 'clamp(60px, 14vw, 140px)', fontWeight: 900, color: 'rgba(255,255,255,0.9)', textShadow: '0 4px 24px rgba(0,0,0,0.6)', fontFamily: 'var(--font-display)' }}>
                    {target}
                    <span style={{ fontSize: '0.35em', opacity: 0.45, marginLeft: 12 }}>{nextTarget}</span>
                  </div>
                </div>
              )}
            </Board>
          </div>
        </div>
        <div className="side-panel">
          <div className="card">
            <h2>🗺️ Koordinatentraining</h2>
            <p className="small muted" style={{ marginTop: 6 }}>
              Klicke so schnell wie möglich auf das angezeigte Feld. Wer die Felder blind kennt, liest Notation flüssiger und rechnet Varianten sicherer.
            </p>
          </div>
          <div className="card" style={{ textAlign: 'center' }}>
            <div className="row" style={{ justifyContent: 'center', gap: 34 }}>
              <div className="stat">
                <span className="v">{score}</span>
                <span className="l">Treffer</span>
              </div>
              <div className="stat">
                <span className="v">{left.toFixed(0)}s</span>
                <span className="l">Zeit</span>
              </div>
              <div className="stat">
                <span className="v">{best}</span>
                <span className="l">Rekord</span>
              </div>
            </div>
          </div>
          {!running && (
            <>
              <div className="card col">
                <div className="spread">
                  <span className="small muted">Perspektive</span>
                  <Seg value={orientation} options={[{ v: 'white', l: 'Weiß' }, { v: 'black', l: 'Schwarz' }]} onChange={setOrientation} />
                </div>
                <div className="spread">
                  <span className="small muted">Figuren anzeigen</span>
                  <Seg value={pieces ? 1 : 0} options={[{ v: 0, l: 'Nein' }, { v: 1, l: 'Ja' }]} onChange={(v) => setPieces(!!v)} />
                </div>
              </div>
              <button className="btn btn-primary btn-lg" onClick={start}>
                <Icon name="play" /> {score ? 'Nochmal' : 'Start'}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
