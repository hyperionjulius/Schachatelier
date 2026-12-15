import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Chess, type Move } from 'chess.js';
import { Button, Dialog, Icon, Page, PageHeader, Seg, Switch, navigate } from '../design/react/index.ts';
import Board from '../components/Board';
import MoveStrip from '../components/MoveStrip';
import { Captured } from '../components/ui';
import { gameOverReason, START_FEN, turnColor, type Color } from '../lib/chess';
import { moveSound, playSound } from '../lib/sound';
import { useStore } from '../lib/store';
import { identifyOpening } from '../lib/openings';
import type { GameRecord } from '../lib/types';
import { parseTc } from './Game';
import { TIME_CONTROLS } from './Play';
import { fmtClock } from './ChessClock';

// Zwei Menschen am selben Gerät („Pass & Play“) – mit Uhr, Brett-Drehen und anschließender Analyse.

interface Setup {
  white: string;
  black: string;
  tc: string;
  flip: boolean;
}

export default function LocalGame() {
  const [setup, setSetup] = useState<Setup | null>(null);
  const [draft, setDraft] = useState<Setup>(() => ({ white: useStore.getState().profile.name || 'Weiß', black: 'Schwarz', tc: 'none', flip: true }));
  const flipId = useId();

  if (setup) return <LocalBoard setup={setup} onNew={() => setSetup(null)} />;

  return (
    <Page width="narrow">
      <PageHeader
        title="Zu zweit spielen"
        subtitle="Spielt abwechselnd am selben Gerät. Danach kann Stockfish die Partie für euch analysieren."
        back="/play"
      />
      <div className="card stack">
        <div className="grid grid-2">
          <label className="field">
            <span className="field-label">♔ Weiß</span>
            <input className="input" value={draft.white} maxLength={24} onChange={(e) => setDraft({ ...draft, white: e.target.value })} />
          </label>
          <label className="field">
            <span className="field-label">♚ Schwarz</span>
            <input className="input" value={draft.black} maxLength={24} onChange={(e) => setDraft({ ...draft, black: e.target.value })} />
          </label>
        </div>
        <div className="field">
          <span className="field-label">Bedenkzeit</span>
          <Seg label="Bedenkzeit" value={draft.tc} options={TIME_CONTROLS} onChange={(tc) => setDraft({ ...draft, tc })} />
        </div>
        <div className="spread">
          <div>
            <label htmlFor={flipId} className="field-label">Brett nach jedem Zug drehen</label>
            <div className="field-help">Praktisch, wenn ihr euch das Handy hin- und herreicht.</div>
          </div>
          <Switch id={flipId} checked={draft.flip} onChange={(flip) => setDraft({ ...draft, flip })} />
        </div>
        <Button
          variant="primary"
          size="lg"
          block
          icon="play"
          onClick={() => setSetup({ ...draft, white: draft.white.trim() || 'Weiß', black: draft.black.trim() || 'Schwarz' })}
        >
          Partie starten
        </Button>
      </div>
    </Page>
  );
}

function LocalBoard({ setup, onNew }: { setup: Setup; onNew: () => void }) {
  const game = useRef(new Chess());
  const [version, setVersion] = useState(0);
  const [viewPly, setViewPly] = useState<number | null>(null);
  const [over, setOver] = useState<{ result: GameRecord['result']; reason: string } | null>(null);
  const [manualFlip, setManualFlip] = useState(false);
  const [confirm, setConfirm] = useState<'resign' | 'draw' | null>(null);
  const [gameId] = useState(() => `l${Date.now()}`);
  const tcParsed = useMemo(() => parseTc(setup.tc), [setup.tc]);
  const clocks = useRef({ white: tcParsed?.base ?? 0, black: tcParsed?.base ?? 0 });
  const lastTick = useRef(Date.now());
  const [, setTick] = useState(0);
  const savedRef = useRef(false);

  const history = useMemo(() => game.current.history({ verbose: true }) as Move[], [version]);
  const fens = useMemo(() => [START_FEN, ...history.map((m) => m.after)], [history]);
  const fen = fens[fens.length - 1];
  const turn = turnColor(fen);
  const shownPly = viewPly ?? fens.length - 1;
  const shownFen = fens[shownPly];
  const shownLast = shownPly > 0 ? [history[shownPly - 1].from, history[shownPly - 1].to] : null;
  const base: Color = setup.flip ? turn : 'white';
  const orientation: Color = manualFlip ? (base === 'white' ? 'black' : 'white') : base;
  const top: Color = orientation === 'white' ? 'black' : 'white';

  const finish = (result: GameRecord['result'], reason: string) => {
    if (savedRef.current) return;
    savedRef.current = true;
    setOver({ result, reason });
    playSound('notify');
    const sans = game.current.history();
    if (sans.length < 2) return;
    useStore.getState().saveGame({
      id: gameId,
      date: Date.now(),
      botId: 'local',
      botName: `${setup.white} – ${setup.black}`,
      botElo: 0,
      userColor: 'white',
      result,
      reason,
      startFen: START_FEN,
      sans,
      timeControl: setup.tc,
      source: 'local',
      white: setup.white,
      black: setup.black,
    });
    const allFens = [START_FEN, ...(game.current.history({ verbose: true }) as Move[]).map((m) => m.after)];
    void identifyOpening(allFens).then((o) => o && useStore.getState().updateGame(gameId, { opening: o.name }));
  };

  const onMove = (from: string, to: string, promotion?: string) => {
    if (over || viewPly !== null) return;
    let mv: Move;
    try {
      mv = game.current.move({ from, to, promotion });
    } catch {
      return;
    }
    if (tcParsed) {
      clocks.current[mv.color === 'w' ? 'white' : 'black'] += tcParsed.inc;
      lastTick.current = Date.now();
    }
    moveSound(mv.san);
    setVersion((v) => v + 1);
    const end = gameOverReason(game.current);
    if (end) finish(end.result as GameRecord['result'], end.reason);
  };

  useEffect(() => {
    if (!tcParsed || over) return;
    lastTick.current = Date.now();
    const t = setInterval(() => {
      const now = Date.now();
      const dt = now - lastTick.current;
      lastTick.current = now;
      if (game.current.history().length < 2) return; // Uhr startet nach dem ersten Zugpaar
      const side = turnColor(game.current.fen());
      clocks.current[side] -= dt;
      if (clocks.current[side] <= 0) {
        clocks.current[side] = 0;
        finish(side === 'white' ? '0-1' : '1-0', 'Zeit abgelaufen');
      }
      setTick((x) => x + 1);
    }, 100);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tcParsed, over]);

  const takeback = () => {
    if (!game.current.history().length || over) return;
    game.current.undo();
    setViewPly(null);
    setVersion((v) => v + 1);
  };

  const name = (c: Color) => (c === 'white' ? setup.white : setup.black);
  const Strip = ({ color }: { color: Color }) => (
    <div className="player-strip">
      <div className={`avatar ${color === 'white' ? 'sa-side-w' : 'sa-side-b'}`}>
        {color === 'white' ? '♔' : '♚'}
      </div>
      <div className="grow">
        <div className="cluster">
          <span className="name">{name(color)}</span>
          {!over && turn === color && <span className="badge is-success">am Zug</span>}
        </div>
        <Captured fen={shownFen} color={color} />
      </div>
      {tcParsed && <div className={`clock ${turn === color && !over ? 'active' : ''} ${clocks.current[color] < 20_000 ? 'low' : ''}`}>{fmtClock(clocks.current[color])}</div>}
    </div>
  );

  const resultText = over ? (over.result === '1/2-1/2' ? 'Remis' : `${over.result === '1-0' ? setup.white : setup.black} gewinnt`) : '';

  return (
    <Page width="wide">
      <PageHeader title={`${setup.white} – ${setup.black}`} back="/play" />
      <div className="board-layout">
        <div className="board-col">
          <Strip color={top} />
          <div className="board-size no-eval">
            <Board
              fen={shownFen}
              orientation={orientation}
              movable={over || viewPly !== null ? null : turn}
              lastMove={shownLast}
              check={new Chess(shownFen).inCheck()}
              onMove={onMove}
              onNavigate={(d) => setViewPly(d === 'prev' ? Math.max(0, shownPly - 1) : shownPly + 1 >= fens.length - 1 ? null : shownPly + 1)}
            />
          </div>
          <Strip color={top === 'white' ? 'black' : 'white'} />
          <MoveStrip startFen={START_FEN} sans={history.map((m) => m.san)} shown={shownPly} onSelect={(i) => setViewPly(i >= fens.length - 1 ? null : Math.max(0, i))} />
        </div>

        <div className="side-panel">
          {over ? (
            <div className="card fade-in sa-text-center stack">
              <div className="list-lead is-accent sa-hero-icon">
                <Icon name={over.result === '1/2-1/2' ? 'handshake' : 'trophy'} size={24} />
              </div>
              <h2>{resultText}</h2>
              <p className="muted text-sm">
                {over.reason} · {over.result.replace('1/2-1/2', '½–½')}
              </p>
              <div className="stack">
                {history.length >= 2 && (
                  <Button variant="primary" size="lg" block icon="search" onClick={() => navigate(`/review/${gameId}`)}>
                    Partie analysieren
                  </Button>
                )}
                <Button block icon="refresh" onClick={onNew}>
                  Neue Partie
                </Button>
              </div>
            </div>
          ) : (
            <div className="board-controls">
              <Button icon="undo" onClick={takeback} disabled={!history.length}>
                Zurück
              </Button>
              <Button icon="flip" onClick={() => setManualFlip((f) => !f)}>
                Drehen
              </Button>
              <Button icon="handshake" onClick={() => setConfirm('draw')} disabled={history.length < 2}>
                Remis
              </Button>
              <Button variant="danger" icon="flag" onClick={() => setConfirm('resign')}>
                Aufgeben
              </Button>
            </div>
          )}
          <p className="text-xs muted">Wischen über das Brett blättert durch die Züge. Partien zu zweit zählen nicht für deine Spielstärke.</p>
        </div>
      </div>

      <Dialog
        open={Boolean(confirm)}
        onClose={() => setConfirm(null)}
        title={confirm === 'draw' ? 'Remis vereinbaren?' : `${name(turn)} gibt auf?`}
        actions={
          confirm ? (
            <>
              <Button variant="ghost" onClick={() => setConfirm(null)}>
                Abbrechen
              </Button>
              <Button
                variant={confirm === 'resign' ? 'danger' : 'primary'}
                onClick={() => {
                  const kind = confirm;
                  setConfirm(null);
                  if (kind === 'draw') finish('1/2-1/2', 'Remis vereinbart');
                  else finish(turn === 'white' ? '0-1' : '1-0', 'Aufgabe');
                }}
              >
                {confirm === 'draw' ? 'Remis' : 'Aufgeben'}
              </Button>
            </>
          ) : null
        }
      >
        <p className="muted">
          {confirm === 'draw' ? 'Beide Spieler sind mit einem Remis einverstanden.' : `${name(turn === 'white' ? 'black' : 'white')} gewinnt die Partie.`}
        </p>
      </Dialog>
    </Page>
  );
}
