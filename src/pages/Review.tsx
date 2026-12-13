import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import type { Key } from '@lichess-org/chessground/types';
import Board, { type DrawShape } from '../components/Board';
import Icon from '../components/Icon';
import MoveStrip from '../components/MoveStrip';
import { useIsMobile } from '../lib/useMedia';
import { EvalBar, EvalGraph } from '../components/ui';
import { Avatar } from './Play';
import { gameLink } from './Game';
import { opponentAvatar } from './Profile';
import { botById } from '../lib/bots';
import { analyzeGame, CLS, CLS_HEX, explainMove } from '../lib/review';
import { formatEval, getEngine, lineToCp, winPercent } from '../lib/engine';
import { useStore } from '../lib/store';
import { navigate } from '../lib/router';
import { formatSan, moveToUci, START_FEN } from '../lib/chess';
import { newCard } from '../lib/srs';
import { moveSound, playSound } from '../lib/sound';
import { checkAchievements } from '../lib/achievements';
import type { Classification, MistakeCard, ReviewData, ReviewMove } from '../lib/types';

const SHOWN: Classification[] = ['brilliant', 'great', 'best', 'excellent', 'good', 'book', 'inaccuracy', 'mistake', 'miss', 'blunder'];

export function ClsIcon({ cls, size = 16 }: { cls: Classification; size?: number }) {
  return (
    <span className="cls" style={{ background: CLS[cls].color, width: size, height: size, fontSize: size * 0.6 }}>
      {cls === 'book' ? '≡' : cls === 'excellent' ? '✓' : CLS[cls].sym}
    </span>
  );
}

function glyphShape(m: ReviewMove): DrawShape {
  const sym = m.cls === 'book' ? '≡' : m.cls === 'excellent' ? '✓' : CLS[m.cls].sym;
  return {
    orig: m.uci.slice(2, 4) as Key,
    customSvg: {
      html: `<g transform="translate(72 -6)"><circle cx="14" cy="14" r="15" fill="${CLS_HEX[m.cls]}" stroke="#fff" stroke-width="2.5"/><text x="14" y="15" fill="#fff" font-size="${sym.length > 1 ? 14 : 17}" font-weight="900" text-anchor="middle" dominant-baseline="central" font-family="Segoe UI, sans-serif">${sym}</text></g>`,
    },
  };
}

export default function Review({ id }: { id: string }) {
  const game = useStore((s) => s.games.find((g) => g.id === id));
  const notation = useStore((s) => s.settings.notation);
  const [review, setReview] = useState<ReviewData | null>(game?.review ?? null);
  const [progress, setProgress] = useState(0);
  const [partial, setPartial] = useState<number[]>([]);
  const [ply, setPly] = useState(0);
  const [retry, setRetry] = useState<{ list: ReviewMove[]; i: number; status: 'try' | 'wrong' | 'right' | 'shown'; tried?: string } | null>(null);
  const [checking, setChecking] = useState(false);
  const started = useRef(false);
  const movesRef = useRef<HTMLDivElement>(null);
  const mobile = useIsMobile();
  const fmt = useCallback((s: string) => formatSan(s, notation), [notation]);

  const fens = useMemo(() => {
    if (!game) return [START_FEN];
    const c = new Chess(game.startFen);
    return [c.fen(), ...game.sans.map((s) => (c.move(s), c.fen()))];
  }, [game]);

  useEffect(() => {
    if (!game || review || started.current) return;
    started.current = true;
    void analyzeGame(game.startFen, game.sans, (d, t, p) => {
      setProgress(d / t);
      setPartial(p);
    }).then((r) => {
      setReview(r);
      const st = useStore.getState();
      st.updateGame(game.id, { review: r });
      st.addXp(10);
      // Eigene Fehler werden zu Trainingsaufgaben
      const myColor = game.userColor === 'white' ? 'w' : 'b';
      const cards: MistakeCard[] = r.moves
        .filter((m) => m.color === myColor && (m.cls === 'mistake' || m.cls === 'blunder' || m.cls === 'miss') && m.best)
        .map((m) => ({ id: `${game.id}-${m.ply}`, fen: m.fenBefore, played: m.san, best: m.best, bestSan: m.bestSan, gameId: game.id, cls: m.cls, date: Date.now(), card: newCard() }));
      // Partien zu zweit: beide Seiten sind „du“ – daraus keine persönlichen Aufgaben machen
      if (cards.length && game.source !== 'local') st.addMistakes(cards);
      checkAchievements();
    });
  }, [game, review]);

  const total = fens.length - 1;
  const go = useCallback((p: number) => setPly(Math.max(0, Math.min(total, p))), [total]);

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (retry) return;
      if (e.key === 'ArrowLeft') go(ply - 1);
      else if (e.key === 'ArrowRight') {
        go(ply + 1);
        if (game && ply < total) moveSound(game.sans[ply]);
      } else if (e.key === 'ArrowUp') go(0);
      else if (e.key === 'ArrowDown') go(total);
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [ply, go, total, retry, game]);

  // aktiven Zug in der Liste sichtbar halten – nur die Liste scrollt, nie die Seite
  useEffect(() => {
    const list = movesRef.current;
    const a = list?.querySelector<HTMLElement>('.mv.active');
    if (!list) return;
    if (!a) {
      if (ply === 0) list.scrollTop = 0;
      return;
    }
    const top = a.offsetTop;
    if (top < list.scrollTop + 4) list.scrollTop = top - 4;
    else if (top + a.offsetHeight > list.scrollTop + list.clientHeight - 4) list.scrollTop = top + a.offsetHeight - list.clientHeight + 4;
  }, [ply, review]);

  if (!game) {
    return (
      <div className="page">
        <div className="card empty">Partie nicht gefunden.</div>
      </div>
    );
  }

  const isBot = !game.source || game.source === 'bot';
  const bot = isBot ? botById(game.botId, game.botElo) : opponentAvatar(game);
  const myColorKey = game.userColor === 'white' ? 'w' : 'b';
  const move = review && ply > 0 ? review.moves[ply - 1] : null;
  const evalCp = review ? review.evals[ply] : partial[ply];
  const mateNow = move?.mateAfter;

  // ---------- Aus Fehlern lernen ----------
  const startRetry = () => {
    if (!review) return;
    const list = review.moves.filter((m) => m.color === myColorKey && ['mistake', 'blunder', 'miss'].includes(m.cls));
    if (!list.length) return;
    setRetry({ list, i: 0, status: 'try' });
    setPly(list[0].ply - 1);
  };

  const retryMove = async (from: string, to: string, promotion?: string) => {
    if (!retry || retry.status === 'right' || retry.status === 'shown') return;
    const m = retry.list[retry.i];
    const c = new Chess(m.fenBefore);
    let mv;
    try {
      mv = c.move({ from, to, promotion });
    } catch {
      return;
    }
    const uci = moveToUci(mv);
    if (uci === m.best) {
      playSound('success');
      setRetry({ ...retry, status: 'right', tried: mv.san });
      return;
    }
    if (uci === m.uci) {
      playSound('error');
      setRetry({ ...retry, status: 'wrong', tried: mv.san });
      return;
    }
    setChecking(true);
    const r = await getEngine('analysis').search(c.fen(), { depth: 12 });
    setChecking(false);
    const cp = r.lines[0] ? lineToCp(r.lines[0]) : c.isCheckmate() ? (c.turn() === 'w' ? -10000 : 10000) : 0;
    const pov = (x: number) => (m.color === 'w' ? winPercent(x) : 100 - winPercent(x));
    const loss = pov(m.evalBefore) - pov(cp);
    if (loss < 5) {
      playSound('success');
      setRetry({ ...retry, status: 'right', tried: mv.san });
    } else {
      playSound('error');
      setRetry({ ...retry, status: 'wrong', tried: mv.san });
    }
  };

  const nextRetry = () => {
    if (!retry) return;
    if (retry.i + 1 >= retry.list.length) {
      setRetry(null);
      return;
    }
    const i = retry.i + 1;
    setRetry({ list: retry.list, i, status: 'try' });
    setPly(retry.list[i].ply - 1);
  };

  const retryItem = retry ? retry.list[retry.i] : null;
  const boardFen = !retry || !retryItem
    ? fens[ply]
    : retry.status === 'right'
      ? fenAfter(retryItem.fenBefore, retry.tried!)
      : retry.status === 'shown'
        ? fenAfter(retryItem.fenBefore, retryItem.bestSan)
        : retryItem.fenBefore;

  const shapes: DrawShape[] = [];
  if (!retry && move && review) {
    shapes.push(glyphShape(move));
    if (move.best && move.uci !== move.best && !['book', 'best', 'brilliant', 'great'].includes(move.cls)) {
      shapes.push({ orig: move.best.slice(0, 2) as Key, dest: move.best.slice(2, 4) as Key, brush: 'best' });
    }
  }
  if (retry?.status === 'shown' && retryItem) shapes.push({ orig: retryItem.best.slice(0, 2) as Key, dest: retryItem.best.slice(2, 4) as Key, brush: 'best' });

  const lastMove = retry ? null : ply > 0 ? [fensMoves(game.startFen, game.sans)[ply - 1].slice(0, 2), fensMoves(game.startFen, game.sans)[ply - 1].slice(2, 4)] : null;
  const counts = (c: 'w' | 'b') => {
    const out: Partial<Record<Classification, number>> = {};
    for (const m of review?.moves ?? []) if (m.color === c) out[m.cls] = (out[m.cls] ?? 0) + 1;
    return out;
  };
  const wc = counts('w');
  const bc = counts('b');
  const myMistakes = review?.moves.filter((m) => m.color === myColorKey && ['mistake', 'blunder', 'miss'].includes(m.cls)).length ?? 0;
  const whiteName = game.white ?? (game.userColor === 'white' ? 'Du' : bot.name);
  const blackName = game.black ?? (game.userColor === 'black' ? 'Du' : bot.name);

  const header = (
    <div className="card" style={{ padding: 12 }}>
      <div className="row" style={{ alignItems: 'flex-start' }}>
        <Avatar bot={bot} />
        <div className="grow">
          <h3>Partieanalyse</h3>
          <div className="tiny muted">
            {game.source === 'local' ? `${whiteName} – ${blackName}` : `vs. ${game.botName}${game.botElo ? ` (${game.botElo})` : ''}`} · {new Date(game.date).toLocaleDateString('de-DE')} · {game.result.replace('1/2-1/2', '½–½')}
          </div>
          {(review?.opening || game.opening) && <div className="tiny dim" style={{ marginTop: 2 }}>📖 {review?.opening || game.opening}</div>}
        </div>
        <div className="icon-actions">
          <button className="btn btn-sm btn-icon" title="Im Analysebrett öffnen" aria-label="Analysebrett" onClick={() => navigate(`/analysis?fen=${encodeURIComponent(game.startFen)}&sans=${encodeURIComponent(game.sans.join(' '))}&ply=${ply}`)}>
            <Icon name="chart" />
          </button>
          {isBot && (
            <button className="btn btn-sm btn-icon" title="Revanche" aria-label="Revanche" onClick={() => navigate(gameLink(game.botId, { color: game.userColor === 'white' ? 'black' : 'white', tc: game.timeControl, assist: true }))}>
              <Icon name="refresh" />
            </button>
          )}
          {game.url && (
            <a className="btn btn-sm btn-icon" title="Original ansehen" aria-label="Original" href={game.url} target="_blank" rel="noreferrer">
              <Icon name="link" />
            </a>
          )}
        </div>
      </div>
    </div>
  );

  const progressCard = !review && (
    <div className="card" style={{ padding: 12 }}>
      <div className="spread small" style={{ marginBottom: 8 }}>
        <span>
          <span className="spinner" style={{ width: 14, height: 14, verticalAlign: -2, marginRight: 8 }} />
          Stockfish analysiert …
        </span>
        <b>{Math.round(progress * 100)}%</b>
      </div>
      <div className="progress blue">
        <div style={{ width: `${progress * 100}%` }} />
      </div>
      <p className="tiny dim" style={{ marginTop: 8 }}>
        Jeder Zug wird bewertet. Deine Fehler werden danach automatisch zu persönlichen Trainingsaufgaben.
      </p>
    </div>
  );

  const accuracy = review && !retry && (
    <div className="acc-row">
      {(['w', 'b'] as const).map((c) => (
        <div key={c} className={`acc-box ${c}`}>
          <span className="who">
            {c === 'w' ? whiteName : blackName}
            <small>Genauigkeit</small>
          </span>
          <span className="num">{review.accuracy[c].toFixed(1)}</span>
        </div>
      ))}
    </div>
  );

  const graph = (review || partial.length > 1) && (
    <EvalGraph
      evals={review?.evals ?? partial}
      current={ply}
      height={mobile ? 64 : 72}
      onSelect={(p) => !retry && go(p)}
      marks={review?.moves.filter((m) => ['blunder', 'mistake', 'miss', 'brilliant', 'great'].includes(m.cls)).map((m) => ({ ply: m.ply, color: CLS_HEX[m.cls] }))}
    />
  );

  const learnButton = myMistakes > 0 && (
    <button className="btn btn-primary" onClick={startRetry}>
      <Icon name="target" /> Aus Fehlern lernen ({myMistakes})
    </button>
  );

  const retryCard = retry && retryItem && (
    <div className="card" style={{ padding: 12 }}>
      <div className="spread" style={{ marginBottom: 8 }}>
        <span className="badge gold">
          Aus Fehlern lernen · {retry.i + 1}/{retry.list.length}
        </span>
        {checking && <span className="spinner" style={{ width: 14, height: 14 }} />}
      </div>
      {retry.status === 'try' && (
        <p>
          In der Partie hast du hier <b>{fmt(retryItem.san)}</b> gespielt. <b>Findest du einen besseren Zug?</b>
        </p>
      )}
      {retry.status === 'wrong' && <div className="feedback bad"><div className="icon">✕</div><div><h3>{fmt(retry.tried!)} ist auch nicht stark</h3><p>Versuch es nochmal oder lass dir die Lösung zeigen.</p></div></div>}
      {retry.status === 'right' && <div className="feedback good"><div className="icon">✓</div><div><h3>{fmt(retry.tried!)} – sehr gut!</h3><p>{retry.tried === retryItem.bestSan ? 'Genau der Zug der Engine.' : `Auch stark. Die Engine bevorzugt ${fmt(retryItem.bestSan)}.`}</p></div></div>}
      {retry.status === 'shown' && <div className="feedback warn"><div className="icon">!</div><div><h3>Bester Zug: {fmt(retryItem.bestSan)}</h3><p>Fortsetzung: {retryItem.bestLine.map(fmt).join(' ')}</p></div></div>}
    </div>
  );

  // Kommentar zum aktuellen Zug – in der Ausgangsstellung die Übersicht der Zugbewertungen
  const comment = retry ? null : move ? (
    <div className="comment-box coach" key={ply}>
      <div className="row" style={{ marginBottom: 4 }}>
        <ClsIcon cls={move.cls} size={20} />
        <b style={{ color: CLS[move.cls].color }}>{CLS[move.cls].label}</b>
        <span className="dim small" style={{ marginLeft: 'auto' }}>
          {formatEval(Math.abs(move.evalAfter) >= 9000 ? { mate: move.mateAfter ?? 0 } : { cp: move.evalAfter })}
        </span>
      </div>
      {explainMove(move, fmt)}
      {move.bestLine.length > 1 && !['best', 'book', 'brilliant', 'great'].includes(move.cls) && (
        <div className="tiny dim" style={{ marginTop: 6 }}>
          Beste Fortsetzung: {move.bestLine.map(fmt).join(' ')}
        </div>
      )}
    </div>
  ) : review ? (
    <div className="card col" style={{ padding: 12, gap: 10 }}>
      <div className="counts">
        {SHOWN.filter((c) => wc[c] || bc[c]).map((c) => (
          <Fragment key={c}>
            <b style={{ color: CLS[c].color }}>{wc[c] ?? 0}</b>
            <span>
              <ClsIcon cls={c} /> {CLS[c].label}
            </span>
            <b style={{ color: CLS[c].color }}>{bc[c] ?? 0}</b>
          </Fragment>
        ))}
      </div>
      {learnButton}
      <div className="tiny dim" style={{ textAlign: 'center' }}>
        {mobile ? 'Mit den Pfeilen unten gehst du Zug für Zug durch die Partie.' : 'Mit ← → gehst du Zug für Zug durch die Partie.'}
      </div>
    </div>
  ) : null;

  const moveList = !retry && !mobile && (
    <div className="card fill" style={{ padding: 8 }}>
      <div className="moves" ref={movesRef}>
        <div className="moves-grid">
          {Array.from({ length: Math.ceil(game.sans.length / 2) }, (_, i) => (
            <div key={i} style={{ display: 'contents' }}>
              <div className="num">{i + 1}.</div>
              {[0, 1].map((k) => {
                const p = i * 2 + k + 1;
                if (p > game.sans.length) return <div key={k} />;
                const rm = review?.moves[p - 1];
                return (
                  <div key={k} className={`mv ${ply === p ? 'active' : ''}`} onClick={() => go(p)}>
                    {rm && !['good', 'excellent', 'book', 'best'].includes(rm.cls) ? <ClsIcon cls={rm.cls} /> : null}
                    {fmt(game.sans[p - 1])}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>
    </div>
  );

  const controls = (
    <div className="board-controls">
      {retry && retryItem ? (
        <>
          {(retry.status === 'try' || retry.status === 'wrong') && (
            <button className="btn wide" onClick={() => setRetry({ ...retry, status: 'shown' })}>
              <Icon name="eye" /> Lösung zeigen
            </button>
          )}
          {(retry.status === 'right' || retry.status === 'shown') && (
            <button className="btn btn-primary wide" onClick={nextRetry} autoFocus>
              {retry.i + 1 >= retry.list.length ? 'Fertig' : 'Nächster Fehler'} <Icon name="right" />
            </button>
          )}
          <button className="btn" onClick={() => setRetry(null)}>
            <Icon name="x" /> Beenden
          </button>
        </>
      ) : (
        <>
          <button className="btn" onClick={() => go(0)} disabled={ply === 0} aria-label="Zum Anfang">
            <Icon name="first" />
          </button>
          <button className="btn" onClick={() => go(ply - 1)} disabled={ply === 0} aria-label="Zug zurück">
            <Icon name="left" />
          </button>
          <button className="btn" onClick={() => go(ply + 1)} disabled={ply >= total} aria-label="Zug vor">
            <Icon name="right" />
          </button>
          <button className="btn" onClick={() => go(total)} disabled={ply >= total} aria-label="Zum Ende">
            <Icon name="last" />
          </button>
        </>
      )}
    </div>
  );

  return (
    <div className="page page-wide">
      <div className="board-layout">
        <div className="board-col">
          <div className="board-row">
            <EvalBar line={evalCp !== undefined ? (Math.abs(evalCp) >= 9000 ? { mate: mateNow ?? (evalCp > 0 ? 1 : -1) } : { cp: evalCp }) : undefined} orientation={game.userColor} />
            <div className="board-size">
              <Board
                fen={boardFen}
                orientation={game.userColor}
                movable={retry && (retry.status === 'try' || retry.status === 'wrong') ? game.userColor : null}
                lastMove={lastMove}
                onMove={retry ? (f, t, p) => void retryMove(f, t, p) : undefined}
                shapes={shapes}
                onNavigate={retry ? undefined : (d) => go(d === 'prev' ? ply - 1 : ply + 1)}
                className={retry?.status === 'wrong' ? 'shake' : ''}
              />
            </div>
          </div>
          {mobile && !retry && <MoveStrip startFen={game.startFen} sans={game.sans} shown={ply} onSelect={go} live={false} arrows={false} />}
        </div>

        <div className="side-panel">
          {mobile ? (
            <>
              {retryCard}
              {progressCard}
              {comment}
              {accuracy}
              {graph}
              {header}
            </>
          ) : (
            <>
              {header}
              {progressCard}
              {accuracy}
              {graph}
              {retryCard}
              {comment}
              {moveList}
            </>
          )}
          {controls}
        </div>
      </div>
    </div>
  );

}

function fenAfter(fen: string, san: string): string {
  const c = new Chess(fen);
  c.move(san);
  return c.fen();
}

const fmCache = new Map<string, string[]>();
function fensMoves(startFen: string, sans: string[]): string[] {
  const key = startFen + sans.join(' ');
  const hit = fmCache.get(key);
  if (hit) return hit;
  const c = new Chess(startFen);
  const out = sans.map((s) => moveToUci(c.move(s)));
  fmCache.set(key, out);
  return out;
}
