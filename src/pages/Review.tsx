import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import type { Key } from '@lichess-org/chessground/types';
import Board, { type DrawShape } from '../components/Board';
import MoveStrip from '../components/MoveStrip';
import { useIsMobile } from '../lib/useMedia';
import { useBoardLayout } from '../lib/useBoardLayout';
import { EvalBar, EvalGraph } from '../components/ui';
import { Button, Dialog, EmptyState, Icon, IconButton, Page, PageHeader, Spinner, back, navigate } from '../design/react/index.ts';
import { Avatar } from './Play';
import { gameLink } from './Game';
import { opponentAvatar } from './Profile';
import { botById } from '../lib/bots';
import { CLS, CLS_HEX, explainMove } from '../lib/review';
import { reviewAndStore } from '../lib/autoReview';
import { formatEval, getEngine, lineToCp, winPercent } from '../lib/engine';
import { useStore } from '../lib/store';
import { formatSan, moveToUci, START_FEN, type Notation } from '../lib/chess';
import { analyzeOpeningTheory, ecoTrainPath, type OpeningTheory } from '../lib/openings';
import { moveSound, playSound } from '../lib/sound';
import type { Classification, ReviewData, ReviewMove } from '../lib/types';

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

/** Halbzug-Index (0-basiert) als Zugnummer: 4.d3 bzw. 4…d6 */
function plyLabel(ply: number, san: string, notation: Notation) {
  return `${Math.floor(ply / 2) + 1}${ply % 2 ? '…' : '.'}${formatSan(san, notation)}`;
}

const shortName = (name: string) => name.split(': ').slice(1).join(': ') || name;

/**
 * Eröffnung & Theorie: wie lange die Partie Buch war, wo sie abwich und welche
 * Theorievarianten dort möglich gewesen wären – jeweils direkt übbar.
 */
export function OpeningTheoryCard({
  theory,
  side,
  notation,
  onJump,
  limit = 5,
  bare = false,
}: {
  theory: OpeningTheory;
  side: 'white' | 'black';
  notation: Notation;
  onJump?: (ply: number) => void;
  limit?: number;
  bare?: boolean;
}) {
  const { lastTheoryPly, opening, deviatedMove, continuations, matchingCourse, matchingLineId } = theory;
  if (!opening && !continuations.length) return null;
  const moveNo = Math.ceil(lastTheoryPly / 2);
  const shown = continuations.slice(0, limit);
  const mainline = continuations[0]?.moves ?? opening?.sans;
  const courseLink = matchingCourse &&
    `/openings-train?course=${matchingCourse.id}&mode=learn${matchingLineId ? `&line=${matchingLineId}` : ''}&side=${side}`;
  return (
    <section className={bare ? 'col gap-8' : 'card sa-card-compact col gap-8'} aria-label="Eröffnung und Theorie">
      <div className="spread gap-8">
        <span className="small sa-semibold row gap-6">
          <Icon name="book" size={14} /> Eröffnung &amp; Theorie
        </span>
        {opening && <span className="badge num sa-shrink-0">{opening.eco}</span>}
      </div>
      <div className="tiny muted" title={opening?.name}>
        {lastTheoryPly === 0
          ? 'Schon der erste Zug verlässt das ECO-Buch.'
          : `${deviatedMove ? 'Theorie bis Zug' : 'Im Buch bis Zug'} ${moveNo}${opening ? ` · ${opening.name}` : ''}`}
      </div>
      {deviatedMove && (
        <div className="row gap-6 wrap">
          <button
            type="button"
            className="badge is-warning sa-clickable"
            onClick={onJump ? () => onJump(lastTheoryPly) : undefined}
            disabled={!onJump}
            title="Brett auf die letzte Theoriestellung setzen"
          >
            Abweichung: {plyLabel(lastTheoryPly, deviatedMove, notation)}
          </button>
        </div>
      )}
      {!deviatedMove && mainline && mainline.length > 0 && (
        <Button
          size="sm"
          variant="primary"
          icon="cap"
          onClick={() => navigate(ecoTrainPath(mainline, continuations[0]?.name ?? opening?.name ?? '', side, continuations[0]?.eco ?? opening?.eco))}
        >
          Diese Linie üben
        </Button>
      )}
      {shown.length > 0 && (
        <div className="col gap-4">
          <span className="tiny dim">
            {deviatedMove ? 'Potenzielle Theorievarianten an dieser Stelle' : 'Theorievarianten ab hier'}
          </span>
          {shown.map((c) => (
            <div key={c.san} className="spread gap-8">
              <div className="col sa-min-0" style={{ gap: 1 }}>
                <span className="small sa-ellipsis" title={c.name}>
                  <b className="sa-tnum">{plyLabel(lastTheoryPly, c.san, notation)}</b> {shortName(c.name)}
                </span>
                <span className="tiny dim sa-tnum">
                  {c.eco} · {c.variantsCount} {c.variantsCount === 1 ? 'Variante' : 'Varianten'} · {c.moves.length} Halbzüge
                </span>
              </div>
              <div className="row gap-4 sa-shrink-0" role="group" aria-label={c.name}>
                <Button size="sm" icon="cap" title={`${c.name} im Linientrainer üben`} onClick={() => navigate(ecoTrainPath(c.moves, c.name, side, c.eco))}>
                  Üben
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  icon="tree"
                  title="Im Eröffnungsbaum öffnen"
                  onClick={() => navigate(`/explorer?moves=${encodeURIComponent(c.moves.slice(0, lastTheoryPly + 1).join(' '))}`)}
                >
                  Baum
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}
      {!shown.length && opening && deviatedMove && (
        <Button size="sm" icon="cap" onClick={() => navigate(ecoTrainPath(opening.sans, opening.name, side, opening.eco))}>
          {shortName(opening.name)} üben
        </Button>
      )}
      {matchingCourse && courseLink && (
        <Button size="sm" variant="secondary" icon="book" onClick={() => navigate(courseLink)}>
          Kurs „{matchingCourse.name}“ üben
        </Button>
      )}
    </section>
  );
}

export default function Review({ id }: { id: string }) {
  const game = useStore((s) => s.games.find((g) => g.id === id));
  const notation = useStore((s) => s.settings.notation);
  const { panelCollapsed, togglePanel } = useBoardLayout();
  const [review, setReview] = useState<ReviewData | null>(game?.review ?? null);
  const [progress, setProgress] = useState(0);
  const [partial, setPartial] = useState<number[]>([]);
  const [ply, setPly] = useState(0);
  const [retry, setRetry] = useState<{ list: ReviewMove[]; i: number; status: 'try' | 'wrong' | 'right' | 'shown'; tried?: string } | null>(null);
  const [checking, setChecking] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [theory, setTheory] = useState<OpeningTheory | null>(null);
  const started = useRef(false);
  const retrySeq = useRef(0);
  const movesRef = useRef<HTMLDivElement>(null);
  const mobile = useIsMobile();
  const fmt = useCallback((s: string) => formatSan(s, notation), [notation]);

  const { fens, ucis } = useMemo(() => {
    if (!game) return { fens: [START_FEN], ucis: [] as string[] };
    const c = new Chess(game.startFen);
    const outFens = [c.fen()];
    const outUcis: string[] = [];
    for (const s of game.sans) {
      try {
        const m = c.move(s);
        outFens.push(c.fen());
        outUcis.push(moveToUci(m));
      } catch {
        break;
      }
    }
    return { fens: outFens, ucis: outUcis };
  }, [game]);

  // Eröffnungstheorie: nur für Partien aus der Grundstellung
  useEffect(() => {
    if (!game || game.startFen !== START_FEN || fens.length < 2) return;
    let active = true;
    void analyzeOpeningTheory(game.sans.slice(0, fens.length - 1), fens, { side: game.userColor }).then(
      (t) => { if (active) setTheory(t); },
      () => { if (active) setTheory(null); },
    );
    return () => { active = false; };
  }, [game, fens]);

  useEffect(() => {
    if (!game || review || started.current) return;
    started.current = true;
    void reviewAndStore(game, (d, t, p) => {
      setProgress(d / t);
      setPartial(p);
    }).then(setReview);
  }, [game, review]);

  const total = fens.length - 1;
  const go = useCallback((p: number) => setPly(Math.max(0, Math.min(total, p))), [total]);

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return;
      if (retry) return;
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        go(ply - 1);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        go(ply + 1);
        if (game && ply < total) moveSound(game.sans[ply]);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        go(0);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        go(total);
      }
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
      <Page>
        <PageHeader title="Partieanalyse" back="/games" />
        <div className="card">
          <EmptyState
            icon="search"
            title="Partie nicht gefunden"
            action={<Button onClick={() => navigate('/games')}>Zu den Partien</Button>}
          />
        </div>
      </Page>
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
    retrySeq.current++;
    setDetailsOpen(false);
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
    const mySeq = ++retrySeq.current;
    setChecking(true);
    const r = await getEngine('analysis').search(c.fen(), { depth: 12 });
    if (retrySeq.current !== mySeq) return;
    setChecking(false);
    const cp = r.lines[0] ? lineToCp(r.lines[0]) : c.isCheckmate() ? (c.turn() === 'w' ? -10000 : 10000) : 0;
    const pov = (x: number) => (m.color === 'w' ? winPercent(x) : 100 - winPercent(x));
    const loss = pov(m.evalBefore) - pov(cp);
    if (loss < 5) {
      playSound('success');
      setRetry((cur) => (cur ? { ...cur, status: 'right', tried: mv.san } : null));
    } else {
      playSound('error');
      setRetry((cur) => (cur ? { ...cur, status: 'wrong', tried: mv.san } : null));
    }
  };

  const nextRetry = () => {
    if (!retry) return;
    retrySeq.current++;
    setChecking(false);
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

  const lastMove = retry ? null : ply > 0 && ucis[ply - 1] ? [ucis[ply - 1].slice(0, 2), ucis[ply - 1].slice(2, 4)] : null;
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
    <div className="card sa-card-compact">
      <div className="row sa-align-start">
        <Avatar bot={bot} />
        <div className="grow sa-min-0">
          <h3>Partieanalyse</h3>
          <div className="tiny muted">
            {game.source === 'local' ? `${whiteName} – ${blackName}` : `vs. ${game.botName}${game.botElo ? ` (${game.botElo})` : ''}`} · {new Date(game.date).toLocaleDateString('de-DE')} · {game.result.replace('1/2-1/2', '½–½')}
          </div>
          {(review?.opening || game.opening) && (
            <div className="tiny dim row gap-4 sa-mt-4">
              <Icon name="book" size={12} /> {review?.opening || game.opening}
            </div>
          )}
        </div>
        <div className="icon-actions">
          <IconButton
            icon="chart"
            label="Im Analysebrett öffnen"
            onClick={() => navigate(`/analysis?fen=${encodeURIComponent(game.startFen)}&sans=${encodeURIComponent(game.sans.join(' '))}&ply=${ply}`)}
          />
          {isBot && (
            <IconButton
              icon="refresh"
              label="Revanche"
              onClick={() => navigate(gameLink(game.botId, { color: game.userColor === 'white' ? 'black' : 'white', tc: game.timeControl, assist: true }))}
            />
          )}
          {game.url && (
            <a className="icon-btn" title="Original ansehen" aria-label="Original ansehen" href={game.url} target="_blank" rel="noreferrer">
              <Icon name="link" />
            </a>
          )}
        </div>
      </div>
    </div>
  );

  const progressCard = !review && (
    <div className="card sa-card-compact">
      <div className="spread small sa-mb-8">
        <span className="row gap-8">
          <Spinner size="sm" />
          Stockfish analysiert …
        </span>
        <b>{Math.round(progress * 100)}%</b>
      </div>
      <div className="progress is-info">
        <div className="progress-fill" style={{ width: `${progress * 100}%` }} />
      </div>
      <p className="tiny dim sa-mt-8">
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
    <Button variant="primary" onClick={startRetry}>
      <Icon name="target" /> Aus Fehlern lernen ({myMistakes})
    </Button>
  );

  const retryCard = retry && retryItem && (
    <div className="card sa-card-compact">
      <div className="spread sa-mb-8">
        <span className="badge is-warning">
          Aus Fehlern lernen · {retry.i + 1}/{retry.list.length}
        </span>
        {checking && <Spinner size="sm" />}
      </div>
      {retry.status === 'try' && (
        <p>
          In der Partie hast du hier <b>{fmt(retryItem.san)}</b> gespielt. <b>Findest du einen besseren Zug?</b>
        </p>
      )}
      {retry.status === 'wrong' && (
        <div className="feedback bad">
          <div className="icon">
            <Icon name="x" size={14} />
          </div>
          <div>
            <h3>{fmt(retry.tried!)} ist auch nicht stark</h3>
            <p>Versuch es nochmal oder lass dir die Lösung zeigen.</p>
          </div>
        </div>
      )}
      {retry.status === 'right' && (
        <div className="feedback good">
          <div className="icon">
            <Icon name="check" size={14} />
          </div>
          <div>
            <h3>{fmt(retry.tried!)} – sehr gut!</h3>
            <p>{retry.tried === retryItem.bestSan ? 'Genau der Zug der Engine.' : `Auch stark. Die Engine bevorzugt ${fmt(retryItem.bestSan)}.`}</p>
          </div>
        </div>
      )}
      {retry.status === 'shown' && (
        <div className="feedback warn">
          <div className="icon">
            <Icon name="alert" size={14} />
          </div>
          <div>
            <h3>Bester Zug: {fmt(retryItem.bestSan)}</h3>
            <p>Fortsetzung: {retryItem.bestLine.map(fmt).join(' ')}</p>
          </div>
        </div>
      )}
    </div>
  );

  const comment = retry ? null : move ? (
    <div className="comment-box coach" key={ply}>
      <div className="row sa-mb-4">
        <ClsIcon cls={move.cls} size={20} />
        <b style={{ color: CLS[move.cls].color }}>{CLS[move.cls].label}</b>
        <span className="dim small sa-ml-auto">
          {formatEval(Math.abs(move.evalAfter) >= 9000 ? { mate: move.mateAfter ?? 0 } : { cp: move.evalAfter })}
        </span>
      </div>
      {explainMove(move, fmt)}
      {move.bestLine.length > 1 && !['best', 'book', 'brilliant', 'great'].includes(move.cls) && (
        <div className="tiny dim sa-mt-6">
          Beste Fortsetzung: {move.bestLine.map(fmt).join(' ')}
        </div>
      )}
    </div>
  ) : review ? (
    <div className="card col sa-card-compact gap-12">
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
      <div className="tiny dim sa-text-center">
        {mobile ? 'Mit den Pfeilen unten gehst du Zug für Zug durch die Partie.' : 'Mit ← → gehst du Zug für Zug durch die Partie.'}
      </div>
    </div>
  ) : null;

  const theoryCard = !retry && theory && (
    <OpeningTheoryCard theory={theory} side={game.userColor} notation={notation} onJump={go} />
  );

  const moveList = !retry && !mobile && (
    <div className="card fill sa-card-tight">
      <div className="moves" ref={movesRef}>
        <div className="moves-grid">
          {Array.from({ length: Math.ceil(game.sans.length / 2) }, (_, i) => (
            <div key={i} className="sa-contents">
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
            <Button className="wide" onClick={() => setRetry({ ...retry, status: 'shown' })}>
              <Icon name="eye" /> Lösung zeigen
            </Button>
          )}
          {(retry.status === 'right' || retry.status === 'shown') && (
            <Button variant="primary" className="wide" onClick={nextRetry}>
              {retry.i + 1 >= retry.list.length ? 'Fertig' : 'Nächster Fehler'} <Icon name="right" />
            </Button>
          )}
          <Button onClick={() => setRetry(null)}>
            <Icon name="x" /> Beenden
          </Button>
        </>
      ) : (
        <>
          <Button onClick={() => go(0)} disabled={ply === 0} aria-label="Zum Anfang">
            <Icon name="first" />
          </Button>
          <Button onClick={() => go(ply - 1)} disabled={ply === 0} aria-label="Zug zurück">
            <Icon name="left" />
          </Button>
          <Button onClick={() => go(ply + 1)} disabled={ply >= total} aria-label="Zug vor">
            <Icon name="right" />
          </Button>
          <Button onClick={() => go(total)} disabled={ply >= total} aria-label="Zum Ende">
            <Icon name="last" />
          </Button>
        </>
      )}
    </div>
  );

  return (
    <Page width="wide" className="sa-board-page">
      {/* Kompakte mobile Kopfzeile (< 1024 px) */}
      <header className="sa-mobile-topbar">
        <IconButton icon="left" size="sm" label="Zurück" onClick={() => back('/games')} />
        <div className="sa-mobile-top-main">
          <span className="sa-mobile-top-title">{retry ? `Fehler ${retry.i + 1}/${retry.list.length}` : 'Analyse'}</span>
          {!review && <span className="badge is-info sa-tnum">{Math.round(progress * 100)} %</span>}
          {review && !retry && (
            <span className="badge sa-tnum">
              {review.accuracy.w.toFixed(0)}% · {review.accuracy.b.toFixed(0)}%
            </span>
          )}
        </div>
        <div className="sa-mobile-top-actions">
          <IconButton
            icon="chart"
            size="sm"
            label="Übersicht und Verlauf"
            onClick={() => setDetailsOpen(true)}
          />
        </div>
      </header>

      <PageHeader
        title="Partieanalyse"
        back="/games"
        actions={
          <IconButton
            icon="panelRight"
            size="sm"
            label={panelCollapsed ? 'Analyse-Leiste einblenden' : 'Analyse-Leiste einklappen'}
            active={!panelCollapsed}
            onClick={togglePanel}
          />
        }
      />

      <div className="board-layout" data-panel-collapsed={panelCollapsed ? '' : undefined}>
        <div className="board-col">
          {/* Mobil: einzeilige Status- / Kommentarzeile (kein Scrollen) */}
          {retry && retryItem && (
            <div className={`only-mobile sa-inline-bar ${retry.status === 'right' ? 'is-good' : retry.status === 'wrong' ? 'is-bad' : retry.status === 'shown' ? 'is-warn' : ''}`}>
              <span className="sa-semibold sa-ellipsis">
                {retry.status === 'try'
                  ? `Gespielt: ${fmt(retryItem.san)} · Besserer Zug?`
                  : retry.status === 'wrong'
                    ? `${fmt(retry.tried!)} reicht nicht`
                    : retry.status === 'right'
                      ? `${fmt(retry.tried!)} – stark!`
                      : `Bester Zug: ${fmt(retryItem.bestSan)}`}
              </span>
              {checking && <Spinner size="sm" />}
            </div>
          )}

          {!retry && move && (
            <button type="button" className="only-mobile sa-inline-bar" onClick={() => setDetailsOpen(true)}>
              <span className="row gap-6 sa-min-0">
                <ClsIcon cls={move.cls} size={16} />
                <span className="sa-semibold sa-ellipsis">
                  {CLS[move.cls].label}
                  {move.bestSan && move.uci !== move.best ? ` · Besser: ${fmt(move.bestSan)}` : ''}
                </span>
              </span>
              <Icon name="right" size={14} />
            </button>
          )}

          <div className="sa-board-fit">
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
          </div>

          {!retry && (
            <MoveStrip
              className="only-mobile"
              startFen={game.startFen}
              sans={game.sans}
              shown={ply}
              onSelect={go}
              live={false}
              arrows={false}
            />
          )}

          {panelCollapsed && (
            <div className="sa-stage-quickbar">
              {retry && retryItem ? (
                <>
                  {(retry.status === 'try' || retry.status === 'wrong') && (
                    <Button size="sm" onClick={() => setRetry({ ...retry, status: 'shown' })}>
                      <Icon name="eye" size={14} /> Lösung
                    </Button>
                  )}
                  {(retry.status === 'right' || retry.status === 'shown') && (
                    <Button variant="primary" size="sm" onClick={nextRetry}>
                      {retry.i + 1 >= retry.list.length ? 'Fertig' : 'Weiter'} <Icon name="right" size={14} />
                    </Button>
                  )}
                  <Button size="sm" onClick={() => setRetry(null)}>
                    Beenden
                  </Button>
                </>
              ) : (
                <>
                  <IconButton icon="first" size="sm" label="Zum Anfang" disabled={ply === 0} onClick={() => go(0)} />
                  <IconButton icon="left" size="sm" label="Zug zurück" disabled={ply === 0} onClick={() => go(ply - 1)} />
                  <IconButton icon="right" size="sm" label="Zug vor" disabled={ply >= total} onClick={() => go(ply + 1)} />
                  <IconButton icon="last" size="sm" label="Zum Ende" disabled={ply >= total} onClick={() => go(total)} />
                  {myMistakes > 0 && (
                    <Button variant="primary" size="sm" onClick={startRetry}>
                      <Icon name="target" size={14} /> Fehler ({myMistakes})
                    </Button>
                  )}
                </>
              )}
            </div>
          )}
        </div>

        <div className="side-panel">
          {header}
          {progressCard}
          {accuracy}
          {graph}
          {retryCard}
          {comment}
          {theoryCard}
          {moveList}
          {controls}
        </div>
      </div>

      {/* Kompakte feste Aktionsleiste unten für Handy & Hochformat-iPad (< 1024 px) */}
      <div className="sa-mobile-dock" role="toolbar" aria-label="Partieanalyse-Steuerung">
        {retry && retryItem ? (
          <>
            <div className="sa-dock-group">
              {(retry.status === 'try' || retry.status === 'wrong') && (
                <button
                  type="button"
                  className="sa-dock-btn"
                  onClick={() => setRetry({ ...retry, status: 'shown' })}
                  aria-label="Lösung zeigen"
                  title="Lösung zeigen"
                >
                  <Icon name="eye" size={20} />
                  <span className="sa-dock-label">Lösung</span>
                </button>
              )}
              <button
                type="button"
                className="sa-dock-btn is-ghost"
                onClick={() => setRetry(null)}
                aria-label="Beenden"
                title="Beenden"
              >
                <Icon name="x" size={20} />
                <span className="sa-dock-label">Beenden</span>
              </button>
            </div>
            {(retry.status === 'right' || retry.status === 'shown') && (
              <button type="button" className="sa-dock-btn is-primary" onClick={nextRetry} aria-label="Nächster Fehler">
                <span>{retry.i + 1 >= retry.list.length ? 'Fertig' : 'Weiter'}</span>
                <Icon name="right" size={18} />
              </button>
            )}
          </>
        ) : (
          <>
            <div className="sa-dock-group">
              <button type="button" className="sa-dock-btn is-ghost" onClick={() => go(0)} disabled={ply === 0} aria-label="Zum Anfang">
                <Icon name="first" size={20} />
              </button>
              <button type="button" className="sa-dock-btn is-ghost" onClick={() => go(ply - 1)} disabled={ply === 0} aria-label="Zug zurück">
                <Icon name="left" size={20} />
              </button>
              <button type="button" className="sa-dock-btn is-ghost" onClick={() => go(ply + 1)} disabled={ply >= total} aria-label="Zug vor">
                <Icon name="right" size={20} />
              </button>
              <button type="button" className="sa-dock-btn is-ghost" onClick={() => go(total)} disabled={ply >= total} aria-label="Zum Ende">
                <Icon name="last" size={20} />
              </button>
            </div>
            <div className="sa-dock-group">
              {myMistakes > 0 && (
                <button type="button" className="sa-dock-btn is-primary" onClick={startRetry} aria-label="Aus Fehlern lernen">
                  <Icon name="target" size={18} />
                  <span>Fehler ({myMistakes})</span>
                </button>
              )}
            </div>
          </>
        )}
      </div>

      {/* Zusatzfenster für Auswertung, Graph & Details (Handy/Tablet) */}
      <Dialog open={detailsOpen} onClose={() => setDetailsOpen(false)} title="Partieanalyse">
        <div className="col gap-12">
          {progressCard}
          {accuracy}
          {graph}
          {comment}
          {theory && (
            <OpeningTheoryCard
              theory={theory}
              side={game.userColor}
              notation={notation}
              onJump={(p) => {
                go(p);
                setDetailsOpen(false);
              }}
            />
          )}
          {header}
        </div>
      </Dialog>
    </Page>
  );
}

function fenAfter(fen: string, san: string): string {
  const c = new Chess(fen);
  c.move(san);
  return c.fen();
}
