import { useEffect, useRef, useState } from 'react';
import { Button, Dialog, Icon, IconButton, Page, PageHeader, Seg, back } from '../design/react/index.ts';
import Board from '../components/Board';
import { useStore } from '../lib/store';
import { useBoardLayout } from '../lib/useBoardLayout';
import { ALL_SQUARES } from '../lib/chess';
import { playSound } from '../lib/sound';
import { checkAchievements } from '../lib/achievements';

const EMPTY = '8/8/8/8/8/8/8/8 w - - 0 1';
const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const DURATION = 30;

export default function Coordinates() {
  const best = useStore((s) => s.coordBest);
  const { panelCollapsed, togglePanel } = useBoardLayout();
  const [orientation, setOrientation] = useState<'white' | 'black'>('white');
  const [pieces, setPieces] = useState(false);
  const [running, setRunning] = useState(false);
  const [target, setTarget] = useState('');
  const [nextTarget, setNextTarget] = useState('');
  const [score, setScore] = useState(0);
  const [left, setLeft] = useState(DURATION);
  const [flash, setFlash] = useState<{ sq: string; ok: boolean } | null>(null);
  const [optsOpen, setOptsOpen] = useState(false);
  const deadline = useRef(0);
  const scoreRef = useRef(0);
  const flashTimer = useRef<number | null>(null);

  const rand = (not?: string) => {
    let s = not;
    while (s === not) s = ALL_SQUARES[Math.floor(Math.random() * 64)];
    return s!;
  };

  const start = () => {
    const t = rand();
    setTarget(t);
    setNextTarget(rand(t));
    scoreRef.current = 0;
    setScore(0);
    setLeft(DURATION);
    setOptsOpen(false);
    deadline.current = Date.now() + DURATION * 1000;
    setRunning(true);
  };

  useEffect(() => {
    return () => {
      if (flashTimer.current !== null) window.clearTimeout(flashTimer.current);
    };
  }, []);

  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => {
      const l = Math.max(0, (deadline.current - Date.now()) / 1000);
      setLeft(l);
      if (l <= 0) {
        setRunning(false);
        useStore.getState().coordResult(scoreRef.current);
        checkAchievements();
        playSound('notify');
      }
    }, 100);
    return () => clearInterval(t);
  }, [running]);

  const click = (sq: string) => {
    if (!running) return;
    const ok = sq === target;
    setFlash({ sq, ok });
    if (flashTimer.current !== null) window.clearTimeout(flashTimer.current);
    flashTimer.current = window.setTimeout(() => {
      flashTimer.current = null;
      setFlash(null);
    }, 220);
    if (ok) {
      scoreRef.current += 1;
      setScore(scoreRef.current);
      setTarget(nextTarget);
      setNextTarget(rand(nextTarget));
    } else playSound('error');
  };

  const squares = orientation === 'white' ? ALL_SQUARES : [...ALL_SQUARES].reverse();

  return (
    <Page width="wide" className="sa-board-page">
      {/* Kompakte mobile Kopfzeile (< 1024 px) */}
      <header className="sa-mobile-topbar">
        <IconButton icon="left" size="sm" label="Zurück" onClick={() => back('/puzzles')} />
        <div className="sa-mobile-top-main">
          <span className="sa-mobile-top-title">Koordinaten</span>
          <span className="badge is-accent sa-tnum">{score}</span>
          <span className="badge sa-tnum">{left.toFixed(0)} s</span>
          <span className="tiny muted sa-tnum">★ {best}</span>
        </div>
        <div className="sa-mobile-top-actions">
          <IconButton icon="settings" size="sm" label="Optionen" onClick={() => setOptsOpen(true)} />
        </div>
      </header>

      <PageHeader
        title="Koordinaten"
        back="/puzzles"
        actions={
          <IconButton
            icon="panelRight"
            size="sm"
            label={panelCollapsed ? 'Steuerleiste einblenden' : 'Steuerleiste einklappen'}
            active={!panelCollapsed}
            onClick={togglePanel}
          />
        }
      />

      <div className="board-layout" data-panel-collapsed={panelCollapsed ? '' : undefined}>
        <div className="board-col">
          <div className="sa-board-fit">
            <div className="board-row">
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
          </div>

          {panelCollapsed && (
            <div className="sa-stage-quickbar">
              <span className="badge is-accent sa-tnum">Treffer {score}</span>
              <span className="badge sa-tnum">{left.toFixed(0)} s</span>
              {!running && (
                <Button variant="primary" size="sm" icon="play" onClick={start}>
                  {score ? 'Nochmal' : 'Start'}
                </Button>
              )}
            </div>
          )}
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

      {/* Kompakte mobile Aktionsleiste unten (< 1024 px): kein Scrollen */}
      {!running && (
        <div className="sa-mobile-dock" role="toolbar" aria-label="Koordinaten-Steuerung">
          <div className="sa-dock-group">
            <button
              type="button"
              className="sa-dock-btn"
              onClick={() => setOrientation((o) => (o === 'white' ? 'black' : 'white'))}
              aria-label="Brett drehen"
              title="Perspektive wechseln"
            >
              <Icon name="flip" size={20} />
              <span className="sa-dock-label">{orientation === 'white' ? 'Weiß' : 'Schwarz'}</span>
            </button>
            <button
              type="button"
              className={`sa-dock-btn ${pieces ? 'is-active' : ''}`}
              onClick={() => setPieces((p) => !p)}
              aria-label="Figuren ein- oder ausblenden"
              title="Figuren anzeigen"
            >
              <Icon name="eye" size={20} />
              <span className="sa-dock-label">Figuren</span>
            </button>
          </div>
          <button type="button" className="sa-dock-btn is-primary" onClick={start} aria-label="Start">
            <Icon name="play" size={18} />
            <span>{score ? 'Nochmal' : 'Start'}</span>
          </button>
        </div>
      )}

      <Dialog open={optsOpen} onClose={() => setOptsOpen(false)} title="Koordinatentraining">
        <div className="col gap-12">
          <div className="spread">
            <span className="text-sm muted">Perspektive</span>
            <Seg label="Perspektive" value={orientation} options={[{ value: 'white', label: 'Weiß' }, { value: 'black', label: 'Schwarz' }]} onChange={setOrientation} />
          </div>
          <div className="spread">
            <span className="text-sm muted">Figuren anzeigen</span>
            <Seg label="Figuren anzeigen" value={pieces ? '1' : '0'} options={[{ value: '0', label: 'Nein' }, { value: '1', label: 'Ja' }]} onChange={(v) => setPieces(v === '1')} />
          </div>
        </div>
      </Dialog>
    </Page>
  );
}
