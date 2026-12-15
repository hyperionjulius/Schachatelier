import { useMemo, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import type { Key } from '@lichess-org/chessground/types';
import { Button, Dialog, EmptyState, Icon, IconButton, Page, PageHeader, Spinner, back, navigate } from '../design/react/index.ts';
import Board, { type DrawShape } from '../components/Board';
import { useStore } from '../lib/store';
import { isDue } from '../lib/srs';
import { getEngine, lineToCp, winPercent } from '../lib/engine';
import { formatSan, moveToUci, turnColor } from '../lib/chess';
import { playSound } from '../lib/sound';
import { CLS } from '../lib/review';
import { useBoardLayout } from '../lib/useBoardLayout';
import type { MistakeCard } from '../lib/types';

export default function Mistakes() {
  const all = useStore((s) => s.mistakes);
  const notation = useStore((s) => s.settings.notation);
  const { panelCollapsed, togglePanel } = useBoardLayout();
  const [queue] = useState<MistakeCard[]>(() => {
    const due = all.filter((m) => isDue(m.card));
    return (due.length ? due : [...all].sort((a, b) => a.card.due - b.card.due).slice(0, 10)).slice(0, 25);
  });
  const [i, setI] = useState(0);
  const [status, setStatus] = useState<'try' | 'wrong' | 'right' | 'shown'>('try');
  const [tried, setTried] = useState('');
  const [wasExactBest, setWasExactBest] = useState(false);
  const [fen, setFen] = useState(queue[0]?.fen ?? '');
  const [checking, setChecking] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const [score, setScore] = useState({ ok: 0, total: 0 });
  const moveSeq = useRef(0);
  const item = queue[i];
  const color = item ? turnColor(item.fen) : 'white';

  const shapes = useMemo<DrawShape[]>(() => (item && status === 'shown' ? [{ orig: item.best.slice(0, 2) as Key, dest: item.best.slice(2, 4) as Key, brush: 'best' }] : []), [item, status]);

  if (!all.length || !item) {
    return (
      <Page width="narrow">
        <PageHeader title="Fehler" back="/puzzles" />
        <div className="card">
          <EmptyState
            icon="refresh"
            title={all.length ? 'Sitzung beendet' : 'Noch keine Partiefehler gesammelt'}
            text={
              all.length
                ? `Du hast ${score.ok} von ${score.total} Stellungen richtig gelöst.`
                : 'Spiele Partien gegen Bots und lass sie analysieren. Jeder Fehler, Patzer und jede verpasste Chance landet hier – als Aufgabe mit verteilter Wiederholung.'
            }
            action={
              <Button variant="primary" onClick={() => navigate(all.length ? '/puzzles' : '/play')}>
                {all.length ? 'Zurück' : 'Partie spielen'}
              </Button>
            }
          />
        </div>
      </Page>
    );
  }

  const record = (ok: boolean) => {
    useStore.getState().reviewMistake(item.id, ok);
    setScore((s) => ({ ok: s.ok + (ok ? 1 : 0), total: s.total + 1 }));
  };

  const onMove = async (from: string, to: string, promotion?: string) => {
    if (status === 'right' || status === 'shown' || checking) return;
    const c = new Chess(item.fen);
    let mv;
    try {
      mv = c.move({ from, to, promotion });
    } catch {
      return;
    }
    const uci = moveToUci(mv);
    const exactBest = uci === item.best;
    let ok = exactBest;
    const mySeq = ++moveSeq.current;
    if (!ok && mv.san !== item.played) {
      setChecking(true);
      const [b, a] = await Promise.all([getEngine('analysis').search(item.fen, { depth: 12 }), getEngine('analysis').search(c.fen(), { depth: 12 })]);
      if (moveSeq.current !== mySeq) return;
      setChecking(false);
      const pov = (cp: number) => (color === 'white' ? winPercent(cp) : 100 - winPercent(cp));
      const after = a.lines[0] ? lineToCp(a.lines[0]) : c.isCheckmate() ? (c.turn() === 'w' ? -10000 : 10000) : 0;
      ok = pov(lineToCp(b.lines[0])) - pov(after) < 5;
    }
    setTried(mv.san);
    setWasExactBest(exactBest);
    if (ok) {
      playSound('success');
      setFen(c.fen());
      setStatus('right');
      if (status === 'try') record(true);
    } else {
      playSound('error');
      if (status === 'try') record(false);
      setStatus('wrong');
    }
  };

  const showSolution = () => {
    moveSeq.current++;
    setChecking(false);
    if (status === 'try') record(false);
    setStatus('shown');
  };

  const next = () => {
    moveSeq.current++;
    setChecking(false);
    const n = i + 1;
    setI(n);
    setStatus('try');
    setTried('');
    setWasExactBest(false);
    setFen(queue[n]?.fen ?? '');
  };

  const done = status === 'right' || status === 'shown';

  return (
    <Page width="wide" className="sa-board-page">
      {/* Kompakte mobile Kopfzeile (< 1024 px) */}
      <header className="sa-mobile-topbar">
        <IconButton icon="left" size="sm" label="Zurück" onClick={() => back('/puzzles')} />
        <div className="sa-mobile-top-main">
          <span aria-hidden className={`sa-turn-dot ${color === 'white' ? 'is-white' : 'is-black'}`} />
          <span className="sa-mobile-top-title sa-tnum">
            {i + 1}/{queue.length}
          </span>
          <span className="badge" style={{ color: CLS[item.cls].color }}>
            {formatSan(item.played, notation)} ({CLS[item.cls].sym})
          </span>
        </div>
        <div className="sa-mobile-top-actions">
          <IconButton icon="info" size="sm" label="Details zur Stellung" onClick={() => setInfoOpen(true)} />
        </div>
      </header>

      <PageHeader
        title="Fehler"
        back="/puzzles"
        actions={
          <IconButton
            icon="panelRight"
            size="sm"
            label={panelCollapsed ? 'Info-Leiste einblenden' : 'Info-Leiste einklappen'}
            active={!panelCollapsed}
            onClick={togglePanel}
          />
        }
      />

      <div className="board-layout" data-panel-collapsed={panelCollapsed ? '' : undefined}>
        <div className="board-col">
          {(status !== 'try' || checking) && (
            <div className={`only-mobile sa-inline-bar ${status === 'right' ? 'is-good' : status === 'wrong' ? 'is-bad' : status === 'shown' ? 'is-warn' : ''}`}>
              <span className="sa-semibold sa-ellipsis">
                {checking
                  ? 'Prüfe Zug …'
                  : status === 'right'
                    ? wasExactBest
                      ? 'Richtig – bester Zug!'
                      : `Richtig! (Engine: ${formatSan(item.bestSan, notation)})`
                    : status === 'wrong'
                      ? `${formatSan(tried, notation)} reicht nicht`
                      : `Bester Zug: ${formatSan(item.bestSan, notation)}`}
              </span>
              {checking && <Spinner size="sm" />}
            </div>
          )}

          <div className="sa-board-fit">
            <div className="board-row">
              <div className="board-size no-eval">
                <Board
                  fen={fen}
                  orientation={color}
                  movable={status === 'try' || status === 'wrong' ? color : null}
                  onMove={(f, t, p) => void onMove(f, t, p)}
                  shapes={shapes}
                  className={status === 'wrong' ? 'shake' : ''}
                />
              </div>
            </div>
          </div>

          {panelCollapsed && (
            <div className="sa-stage-quickbar">
              {!done ? (
                <Button size="sm" icon="eye" onClick={showSolution}>
                  Lösung
                </Button>
              ) : (
                <Button variant="primary" size="sm" onClick={next}>
                  Weiter <Icon name="right" size={14} />
                </Button>
              )}
              <Button variant="ghost" size="sm" onClick={() => navigate(`/review/${item.gameId}`)}>
                Zur Partie
              </Button>
            </div>
          )}
        </div>

        <div className="side-panel">
          <div className="card stack">
            <div className="spread">
              <span className="badge is-warning">Meine Partiefehler</span>
              <span className="text-xs muted num">
                {i + 1} / {queue.length}
              </span>
            </div>
            <h2>Finde den besseren Zug</h2>
            <p className="text-sm muted">
              In deiner Partie hast du hier <strong style={{ color: CLS[item.cls].color }}>{formatSan(item.played, notation)}</strong> gespielt ({CLS[item.cls].label.toLowerCase()}). Du spielst {color === 'white' ? 'Weiß' : 'Schwarz'}.
            </p>
          </div>
          {status === 'wrong' && (
            <div className="notice is-danger fade-in">
              <Icon name="x" size={20} />
              <div className="notice-body">
                <div className="notice-title">{formatSan(tried, notation)} reicht nicht</div>
                <div>Versuch es nochmal oder sieh dir die Lösung an.</div>
              </div>
            </div>
          )}
          {status === 'right' && (
            <div className="notice is-success fade-in">
              <Icon name="checkCircle" size={20} />
              <div className="notice-body">
                <div className="notice-title">Richtig!</div>
                <div>{wasExactBest ? 'Genau der Zug der Engine.' : `Auch gut – die Engine empfiehlt ${formatSan(item.bestSan, notation)}.`}</div>
              </div>
            </div>
          )}
          {status === 'shown' && (
            <div className="notice is-warning fade-in">
              <Icon name="alert" size={20} />
              <div className="notice-body">
                <div className="notice-title">Bester Zug: {formatSan(item.bestSan, notation)}</div>
                <div>Diese Stellung kommt bald wieder.</div>
              </div>
            </div>
          )}
          {checking && (
            <div className="cluster text-sm muted">
              <Spinner /> Zug wird geprüft …
            </div>
          )}
          <Button variant="ghost" onClick={() => navigate(`/review/${item.gameId}`)}>
            Zur Partie
          </Button>
          <div className="board-controls">
            {!done ? (
              <Button className="wide" icon="eye" onClick={showSolution}>
                Lösung
              </Button>
            ) : (
              <Button variant="primary" size="lg" className="wide" onClick={next}>
                Weiter <Icon name="right" size={18} />
              </Button>
            )}
          </div>
        </div>
      </div>

      {/* Kompakte feste Aktionsleiste unten (< 1024 px): kein Scrollen */}
      <div className="sa-mobile-dock" role="toolbar" aria-label="Fehler-Training-Steuerung">
        <div className="sa-dock-group">
          {!done && (
            <button type="button" className="sa-dock-btn" onClick={showSolution} aria-label="Lösung zeigen" title="Lösung zeigen">
              <Icon name="eye" size={20} />
              <span className="sa-dock-label">Lösung</span>
            </button>
          )}
          <button type="button" className="sa-dock-btn" onClick={() => navigate(`/review/${item.gameId}`)} aria-label="Zur Partie" title="Zur Partie">
            <Icon name="link" size={20} />
            <span className="sa-dock-label">Partie</span>
          </button>
        </div>
        {done && (
          <button type="button" className="sa-dock-btn is-primary" onClick={next} aria-label="Nächste Aufgabe">
            <span>Weiter</span>
            <Icon name="right" size={18} />
          </button>
        )}
      </div>

      <Dialog open={infoOpen} onClose={() => setInfoOpen(false)} title="Partiefehler">
        <div className="col gap-12">
          <p className="text-sm muted">
            In deiner Partie hast du hier <strong style={{ color: CLS[item.cls].color }}>{formatSan(item.played, notation)}</strong> gespielt ({CLS[item.cls].label.toLowerCase()}). Du spielst {color === 'white' ? 'Weiß' : 'Schwarz'}.
          </p>
          <Button onClick={() => navigate(`/review/${item.gameId}`)}>Zur Partieanalyse</Button>
        </div>
      </Dialog>
    </Page>
  );
}
