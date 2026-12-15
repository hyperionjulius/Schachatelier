import { useCallback, useEffect, useRef, useState } from 'react';
import { Chess, type Move } from 'chess.js';
import type { Key } from '@lichess-org/chessground/types';
import { Button, Dialog, EmptyState, Icon, IconButton, Page, PageHeader, Spinner, back, navigate } from '../design/react/index.ts';
import Board, { type DrawShape } from '../components/Board';
import MiniBoard from '../components/MiniBoard';
import { ENDGAMES, type EndgameLesson } from '../data/endgames';
import { useStore } from '../lib/store';
import { getEngine } from '../lib/engine';
import { parseUci, turnColor } from '../lib/chess';
import { moveSound, playSound } from '../lib/sound';
import { checkAchievements } from '../lib/achievements';
import { useBoardLayout } from '../lib/useBoardLayout';

const LEVEL_NAMES = ['', 'Einsteiger', 'Fortgeschritten', 'Erfahren', 'Experte'];

export default function Endgames() {
  const results = useStore((s) => s.endgames);
  const cats = [...new Set(ENDGAMES.map((e) => e.category))];
  const solved = ENDGAMES.filter((e) => results[e.id]?.solved).length;
  return (
    <Page>
      <PageHeader
        title="Endspiele"
        subtitle="Die Stellungen, die jeder Schachspieler beherrschen muss – gespielt gegen Stockfish in voller Stärke."
        back="/mehr"
        actions={
          <span className="badge is-accent num">
            {solved}/{ENDGAMES.length} gemeistert
          </span>
        }
      />
      {cats.map((cat) => (
        <section key={cat} className="section">
          <div className="section-head">
            <h2>{cat}</h2>
          </div>
          <div className="auto-grid">
            {ENDGAMES.filter((e) => e.category === cat).map((e) => {
              const r = results[e.id];
              return (
                <button key={e.id} type="button" className="card sa-endgame-card" onClick={() => navigate(`/endgames/${e.id}`)}>
                  <div className="row" style={{ alignItems: 'flex-start' }}>
                    <div className="sa-endgame-thumb">
                      <MiniBoard fen={e.fen} orientation={turnColor(e.fen)} />
                    </div>
                    <div className="col grow">
                      <div className="spread">
                        <h3>{e.name}</h3>
                        {r?.solved && <span className="badge is-success">Gemeistert</span>}
                      </div>
                      <span className="badge" style={{ alignSelf: 'flex-start' }}>
                        {LEVEL_NAMES[e.level]}
                      </span>
                      <p className="text-xs muted">
                        {e.desc.slice(0, 110)}
                        {e.desc.length > 110 ? '…' : ''}
                      </p>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      ))}
    </Page>
  );
}

function hasMatingMaterial(chess: Chess, color: 'w' | 'b'): boolean {
  const board = chess.board().flat().filter((p) => p && p.color === color);
  const types = board.map((p) => p!.type);
  if (types.some((t) => t === 'q' || t === 'r' || t === 'p')) return true;
  const minors = types.filter((t) => t === 'b' || t === 'n').length;
  return minors >= 2;
}

export function EndgamePlay({ id }: { id: string }) {
  const lesson = ENDGAMES.find((e) => e.id === id) as EndgameLesson | undefined;
  const { panelCollapsed, togglePanel } = useBoardLayout();
  const game = useRef(new Chess(lesson?.fen));
  const [fen, setFen] = useState(lesson?.fen ?? '');
  const [lastMove, setLastMove] = useState<string[] | null>(null);
  const [status, setStatus] = useState<'play' | 'won' | 'lost'>('play');
  const [reason, setReason] = useState('');
  const [thinking, setThinking] = useState(false);
  const [hint, setHint] = useState<DrawShape[]>([]);
  const [tipIdx, setTipIdx] = useState(0);
  const [infoOpen, setInfoOpen] = useState(false);
  const seq = useRef(0);
  const userColor = lesson ? turnColor(lesson.fen) : 'white';
  const uc = userColor === 'white' ? 'w' : 'b';
  const userMoves = Math.ceil(game.current.history().length / 2);

  const end = useCallback(
    (won: boolean, why: string) => {
      setStatus(won ? 'won' : 'lost');
      setReason(why);
      if (lesson) useStore.getState().endgameResult(lesson.id, won);
      if (won) {
        playSound('victory');
        checkAchievements();
      } else playSound('defeat');
    },
    [lesson],
  );

  const evaluate = useCallback((): boolean => {
    if (!lesson) return false;
    const c = game.current;
    const moves = Math.ceil(c.history().length / 2);
    const userQueens = c.board().flat().filter((p) => p && p.color === uc && p.type === 'q').length;
    const oppQueens = c.board().flat().filter((p) => p && p.color !== uc && p.type === 'q').length;
    const oppPieces = c.board().flat().filter((p) => p && p.color !== uc && p.type !== 'k').length;
    if (c.isCheckmate()) {
      const userMated = c.turn() === uc;
      if (userMated) end(false, 'Du wurdest mattgesetzt.');
      else end(true, 'Schachmatt!');
      return true;
    }
    if (c.isDraw() || c.isStalemate()) {
      if (lesson.goal === 'hold') end(true, 'Remis gehalten!');
      else end(false, c.isStalemate() ? 'Patt! Achte darauf, dem König ein Feld zu lassen.' : 'Remis – das Ziel wurde verfehlt.');
      return true;
    }
    if (lesson.goal === 'hold') {
      if (oppQueens > 0 && c.turn() === uc) {
        end(false, 'Der Bauer ist durchgekommen.');
        return true;
      }
      if (!hasMatingMaterial(c, uc === 'w' ? 'b' : 'w')) {
        end(true, 'Der Gegner kann nicht mehr gewinnen – geschafft!');
        return true;
      }
      if (moves >= lesson.maxMoves && c.turn() === uc) {
        end(true, `${lesson.maxMoves} Züge gehalten!`);
        return true;
      }
      return false;
    }
    if (!hasMatingMaterial(c, uc)) {
      end(false, 'Ohne genug Material kannst du nicht mehr gewinnen.');
      return true;
    }
    if (lesson.goal === 'promote' && userQueens > 0 && c.turn() === uc) {
      end(true, 'Der Bauer ist zur Dame geworden!');
      return true;
    }
    if (lesson.goal === 'win' && oppPieces === 0 && userQueens > 0 && c.turn() === uc) {
      end(true, 'Bauer erobert – der Rest ist ein einfaches Damenmatt.');
      return true;
    }
    if (moves >= lesson.maxMoves && c.turn() === uc) {
      end(false, `Mehr als ${lesson.maxMoves} Züge benötigt – versuch es effizienter.`);
      return true;
    }
    return false;
  }, [lesson, uc, end]);

  const engineReply = useCallback(async () => {
    const mySeq = seq.current;
    setThinking(true);
    const r = await getEngine('bot').search(game.current.fen(), { depth: 16, movetime: 700 });
    await new Promise((res) => setTimeout(res, 250));
    if (mySeq !== seq.current) return;
    setThinking(false);
    if (!r.bestmove) return;
    const { from, to, promotion } = parseUci(r.bestmove);
    let m: Move;
    try {
      m = game.current.move({ from, to, promotion });
    } catch {
      return;
    }
    moveSound(m.san);
    setFen(game.current.fen());
    setLastMove([m.from, m.to]);
    evaluate();
  }, [evaluate]);

  useEffect(() => {
    if (lesson && turnColor(lesson.fen) !== userColor) void engineReply();
    return () => {
      seq.current++;
      getEngine('bot').stop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!lesson) {
    return (
      <Page width="narrow">
        <PageHeader title="Endspiel" back="/endgames" />
        <EmptyState icon="crown" title="Lektion nicht gefunden" text="Diese Endspiellektion existiert nicht." />
      </Page>
    );
  }

  const onMove = (from: string, to: string, promotion?: string) => {
    if (status !== 'play' || thinking) return;
    let m: Move;
    try {
      m = game.current.move({ from, to, promotion });
    } catch {
      return;
    }
    seq.current++;
    setHint([]);
    moveSound(m.san);
    setFen(game.current.fen());
    setLastMove([m.from, m.to]);
    if (!evaluate()) void engineReply();
  };

  const restart = () => {
    seq.current++;
    getEngine('bot').stop();
    game.current = new Chess(lesson.fen);
    setFen(lesson.fen);
    setLastMove(null);
    setStatus('play');
    setReason('');
    setHint([]);
    setThinking(false);
  };

  const showHint = async () => {
    const mySeq = seq.current;
    const r = await getEngine('analysis').search(game.current.fen(), { depth: 18, movetime: 1200 });
    if (mySeq !== seq.current || !r.bestmove) return;
    setHint([{ orig: r.bestmove.slice(0, 2) as Key, dest: r.bestmove.slice(2, 4) as Key, brush: 'paleGreen' }]);
  };

  const goalText = { mate: 'Setze matt', promote: 'Bringe einen Bauern zur Dame', hold: 'Halte remis', win: 'Gewinne die Stellung' }[lesson.goal];

  return (
    <Page width="wide" className="sa-board-page">
      {/* Kompakte mobile Kopfzeile (< 1024 px) */}
      <header className="sa-mobile-topbar">
        <IconButton icon="left" size="sm" label="Zurück" onClick={() => back('/endgames')} />
        <div className="sa-mobile-top-main">
          <span className="sa-mobile-top-title">{lesson.name}</span>
          <span className="badge sa-tnum">
            {userMoves}/{lesson.maxMoves}
          </span>
          {thinking && <Spinner size="sm" />}
        </div>
        <div className="sa-mobile-top-actions">
          <IconButton icon="info" size="sm" label="Tipps und Ziel" onClick={() => setInfoOpen(true)} />
        </div>
      </header>

      <PageHeader
        title={lesson.name}
        back="/endgames"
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
          {status !== 'play' && (
            <div className={`only-mobile sa-inline-bar ${status === 'won' ? 'is-good' : 'is-bad'}`}>
              <span className="sa-semibold sa-ellipsis">
                {status === 'won' ? 'Geschafft!' : 'Nicht ganz:'} {reason}
              </span>
            </div>
          )}

          <div className="sa-board-fit">
            <div className="board-row">
              <div className="board-size no-eval">
                <Board fen={fen} orientation={userColor} movable={status === 'play' && !thinking ? userColor : null} lastMove={lastMove} check={game.current.inCheck()} onMove={onMove} shapes={hint} />
              </div>
            </div>
          </div>

          {panelCollapsed && (
            <div className="sa-stage-quickbar">
              <Button size="sm" icon="bulb" onClick={() => void showHint()} disabled={status !== 'play' || thinking}>
                Bester Zug
              </Button>
              <Button variant={status !== 'play' ? 'primary' : 'secondary'} size="sm" icon="refresh" onClick={restart}>
                Neustart
              </Button>
            </div>
          )}
        </div>

        <div className="side-panel">
          <div className="card stack">
            <p className="text-sm muted">{lesson.desc}</p>
          </div>
          <div className="card stack">
            <div className="spread">
              <div>
                <div className="text-xs muted">Ziel</div>
                <div className="sa-semibold">
                  {goalText} {lesson.goal === 'hold' ? `(${lesson.maxMoves} Züge)` : `in max. ${lesson.maxMoves} Zügen`}
                </div>
              </div>
              <div className="stat sa-text-right">
                <span className="v">{userMoves}</span>
                <span className="l">Züge</span>
              </div>
            </div>
            <div className="progress">
              <span
                style={{
                  width: `${Math.min(100, (userMoves / lesson.maxMoves) * 100)}%`,
                  background: lesson.goal === 'hold' ? 'var(--accent)' : userMoves > lesson.maxMoves * 0.75 ? 'var(--danger)' : 'var(--info)',
                }}
              />
            </div>
          </div>

          {status === 'play' ? (
            <div className="comment-box">
              <strong>Tipp {tipIdx + 1}/{lesson.tips.length}: </strong>
              {lesson.tips[tipIdx]}
              {lesson.tips.length > 1 && (
                <Button variant="ghost" size="sm" onClick={() => setTipIdx((idx) => (idx + 1) % lesson.tips.length)}>
                  Weiter
                </Button>
              )}
            </div>
          ) : (
            <div className={`notice ${status === 'won' ? 'is-success' : 'is-danger'} fade-in`}>
              <Icon name={status === 'won' ? 'checkCircle' : 'x'} size={20} />
              <div className="notice-body">
                <div className="notice-title">{status === 'won' ? 'Geschafft!' : 'Nicht ganz …'}</div>
                <div>{reason}</div>
              </div>
            </div>
          )}
          {thinking && (
            <div className="cluster text-sm muted">
              <Spinner /> Stockfish denkt …
            </div>
          )}
          <div className="board-controls">
            <Button icon="bulb" onClick={() => void showHint()} disabled={status !== 'play' || thinking}>
              Bester Zug
            </Button>
            <Button variant={status !== 'play' ? 'primary' : 'secondary'} icon="refresh" onClick={restart}>
              Neustart
            </Button>
          </div>
        </div>
      </div>

      {/* Kompakte feste Aktionsleiste unten (< 1024 px): kein Scrollen */}
      <div className="sa-mobile-dock" role="toolbar" aria-label="Endspiel-Steuerung">
        <div className="sa-dock-group">
          <button
            type="button"
            className="sa-dock-btn"
            onClick={() => void showHint()}
            disabled={status !== 'play' || thinking}
            aria-label="Bester Zug"
            title="Bester Zug"
          >
            <Icon name="bulb" size={20} />
            <span className="sa-dock-label">Tipp</span>
          </button>
          <button type="button" className="sa-dock-btn" onClick={() => setInfoOpen(true)} aria-label="Tipps und Ziel" title="Tipps">
            <Icon name="book" size={20} />
            <span className="sa-dock-label">Tipps</span>
          </button>
        </div>
        <button
          type="button"
          className={`sa-dock-btn ${status !== 'play' ? 'is-primary' : ''}`}
          onClick={restart}
          aria-label="Neustart"
          title="Neustart"
        >
          <Icon name="refresh" size={18} />
          <span className={status !== 'play' ? undefined : 'sa-dock-label'}>Neustart</span>
        </button>
      </div>

      <Dialog open={infoOpen} onClose={() => setInfoOpen(false)} title={lesson.name}>
        <div className="col gap-12">
          <p className="text-sm muted">{lesson.desc}</p>
          <div className="small sa-semibold">
            Ziel: {goalText} {lesson.goal === 'hold' ? `(${lesson.maxMoves} Züge)` : `in max. ${lesson.maxMoves} Zügen`}
          </div>
          <div className="comment-box">
            <strong>Tipp {tipIdx + 1}/{lesson.tips.length}: </strong>
            {lesson.tips[tipIdx]}
            {lesson.tips.length > 1 && (
              <Button variant="ghost" size="sm" onClick={() => setTipIdx((idx) => (idx + 1) % lesson.tips.length)}>
                Nächster Tipp
              </Button>
            )}
          </div>
        </div>
      </Dialog>
    </Page>
  );
}
