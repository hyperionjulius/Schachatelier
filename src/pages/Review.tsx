import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import type { Key } from '@lichess-org/chessground/types';
import Board, { type DrawShape } from '../components/Board';
import MoveStrip from '../components/MoveStrip';
import { useIsMobile } from '../lib/useMedia';
import { useBoardLayout } from '../lib/useBoardLayout';
import { EvalBar, EvalBarH, EvalGraph } from '../components/ui';
import { Button, Dialog, EmptyState, Icon, IconButton, Page, PageHeader, Spinner, back, navigate } from '../design/react/index.ts';
import { Avatar } from './Play';
import { gameLink } from './Game';
import { opponentAvatar } from './Profile';
import { botById } from '../lib/bots';
import { CLS, CLS_HEX, explainMove } from '../lib/review';
import { reviewAndStore } from '../lib/autoReview';
import { formatEval, getEngine, lineToCp, winPercent, type EngineLine } from '../lib/engine';
import { useStore } from '../lib/store';
import { formatSan, moveToUci, parseUci, START_FEN, uciLineToSan, type Notation } from '../lib/chess';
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

/** Ein Zug der frei ausprobierten Variante auf dem Review-Brett */
interface ExploreMove {
  san: string;
  uci: string;
  fen: string;
}

/** Sandbox-Variante: ab einer Partiestellung frei weiterspielen, Stockfish rechnet live mit */
interface ExploreState {
  basePly: number;
  startFen: string;
  moves: ExploreMove[];
  idx: number;
}

/** SAN-Folge ab einer Stellung in Explore-Züge (inkl. FEN) übersetzen; bricht beim ersten illegalen Zug ab */
function sansToExplore(fen: string, sans: string[]): ExploreMove[] {
  const c = new Chess(fen);
  const out: ExploreMove[] = [];
  for (const s of sans) {
    try {
      const m = c.move(s);
      out.push({ san: m.san, uci: moveToUci(m), fen: c.fen() });
    } catch {
      break;
    }
  }
  return out;
}

/** Zugnummern-Präfixe für eine Zugfolge ab einer FEN: „12…Sg4 13.c3 Lg4“ */
function numberedLabels(fen: string, sans: string[], fmt: (s: string) => string): string[] {
  const parts = fen.split(' ');
  let moveNo = +(parts[5] ?? 1) || 1;
  let black = parts[1] === 'b';
  return sans.map((s, i) => {
    const label = (!black ? `${moveNo}.` : i === 0 ? `${moveNo}…` : '') + fmt(s);
    if (black) moveNo++;
    black = !black;
    return label;
  });
}

/** Partieende in der Sandbox: Matt/Patt/Remis statt Engine-Suche */
function exploreTerminal(fen: string): { text: string; line: Pick<EngineLine, 'cp' | 'mate'> } | null {
  const c = new Chess(fen);
  if (c.isCheckmate()) return { text: 'Schachmatt', line: { mate: c.turn() === 'w' ? -1 : 1 } };
  if (c.isStalemate()) return { text: 'Patt – Remis', line: { cp: 0 } };
  if (c.isDraw()) return { text: 'Remis', line: { cp: 0 } };
  return null;
}

const pvMoveStyle = {
  background: 'none',
  border: 0,
  padding: '0 2px',
  margin: 0,
  color: 'inherit',
  font: 'inherit',
  cursor: 'pointer',
  textDecoration: 'underline dotted',
  textUnderlineOffset: 3,
} as const;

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
  const [explore, setExplore] = useState<ExploreState | null>(null);
  const [exEval, setExEval] = useState<{ fen: string; lines: EngineLine[] } | null>(null);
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
  /** Partiezug anspringen (Zugliste, Graph, Theorie): eine laufende Variante wird verlassen */
  const jump = useCallback((p: number) => {
    setExplore(null);
    go(p);
  }, [go]);

  // ---------- Variante ausprobieren (Sandbox) ----------
  const exploreFen = explore ? (explore.idx > 0 ? explore.moves[explore.idx - 1].fen : explore.startFen) : null;

  const setExploreIdx = useCallback((i: number) => {
    if (!explore) return;
    const idx = Math.max(0, Math.min(explore.moves.length, i));
    if (idx === explore.idx) return;
    if (idx === explore.idx + 1) moveSound(explore.moves[idx - 1].san);
    setExplore({ ...explore, idx });
  }, [explore]);

  // Live-Analyse der Sandbox: 45 ms Entprellung, onInfo höchstens alle 140 ms ins UI – Klicks bleiben sofort
  useEffect(() => {
    if (!exploreFen || exploreTerminal(exploreFen)) return;
    const fen = exploreFen;
    const eng = getEngine('analysis');
    eng.stop();
    let alive = true;
    let lastEmit = 0;
    let pending: EngineLine[] | null = null;
    let flushTimer: number | null = null;
    const emit = (ls: EngineLine[]) => {
      lastEmit = performance.now();
      pending = null;
      setExEval({ fen, lines: ls });
    };
    const startTimer = window.setTimeout(() => {
      if (!alive) return;
      void eng
        .search(fen, {
          depth: 18,
          multipv: 2,
          onInfo: (ls) => {
            if (!alive) return;
            const now = performance.now();
            if (now - lastEmit >= 140) {
              if (flushTimer !== null) {
                window.clearTimeout(flushTimer);
                flushTimer = null;
              }
              emit(ls);
            } else {
              pending = ls;
              if (flushTimer === null) {
                flushTimer = window.setTimeout(() => {
                  flushTimer = null;
                  if (alive && pending) emit(pending);
                }, 140 - (now - lastEmit));
              }
            }
          },
        })
        .then((r) => {
          if (!alive || !r.lines.length) return;
          if (flushTimer !== null) {
            window.clearTimeout(flushTimer);
            flushTimer = null;
          }
          emit(r.lines);
        });
    }, 45);
    return () => {
      alive = false;
      window.clearTimeout(startTimer);
      if (flushTimer !== null) window.clearTimeout(flushTimer);
      eng.stop();
    };
  }, [exploreFen]);

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return;
      if (retry) return;
      if (explore) {
        if (e.key === 'Escape') {
          e.preventDefault();
          setExplore(null);
        } else if (e.key === 'ArrowLeft') {
          e.preventDefault();
          setExploreIdx(explore.idx - 1);
        } else if (e.key === 'ArrowRight') {
          e.preventDefault();
          setExploreIdx(explore.idx + 1);
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          setExploreIdx(0);
        } else if (e.key === 'ArrowDown') {
          e.preventDefault();
          setExploreIdx(explore.moves.length);
        }
        return;
      }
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
  }, [ply, go, total, retry, game, explore, setExploreIdx]);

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
    setExplore(null);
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
    const r = await getEngine('analysis').search(c.fen(), { depth: 12, movetime: 1200, priority: true });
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

  // ---------- Variante ausprobieren: Züge, Engine-Linien, Einstieg ----------
  /** Beliebiger legaler Zug auf dem Review-Brett: startet bzw. verlängert die Sandbox-Variante */
  const exploreMove = (from: string, to: string, promotion?: string) => {
    const baseFen = exploreFen ?? fens[ply];
    const c = new Chess(baseFen);
    let mv;
    try {
      mv = c.move({ from, to, promotion });
    } catch {
      return;
    }
    const uci = moveToUci(mv);
    moveSound(mv.san);
    if (!explore) {
      // Der tatsächlich gespielte Partiezug führt einfach in der Partie weiter
      if (ply < total && ucis[ply] === uci) {
        go(ply + 1);
        return;
      }
      setExplore({ basePly: ply, startFen: fens[ply], moves: [{ san: mv.san, uci, fen: c.fen() }], idx: 1 });
      return;
    }
    // Gleicher Zug wie der nächste der Variante: nur vorwärts gehen, Rest der Linie bleibt erhalten
    if (explore.idx < explore.moves.length && explore.moves[explore.idx].uci === uci) {
      setExplore({ ...explore, idx: explore.idx + 1 });
      return;
    }
    setExplore({ ...explore, moves: [...explore.moves.slice(0, explore.idx), { san: mv.san, uci, fen: c.fen() }], idx: explore.idx + 1 });
  };

  const playExploreUci = (uci: string) => {
    const { from, to, promotion } = parseUci(uci);
    exploreMove(from, to, promotion);
  };

  /** Engine-Linie (SAN) ab einer Stellung in die Sandbox laden und bis Zug `idx` vorspielen */
  const openLine = (basePly: number, startFen: string, sans: string[], idx = 1) => {
    const moves = sansToExplore(startFen, sans);
    if (!moves.length) return;
    const i = Math.max(1, Math.min(moves.length, idx));
    moveSound(moves[i - 1].san);
    setDetailsOpen(false);
    setExplore({ basePly, startFen, moves, idx: i });
  };

  const exploreEnd = exploreFen ? exploreTerminal(exploreFen) : null;
  const liveLines = exploreFen && exEval?.fen === exploreFen ? exEval.lines : [];
  // Für die Eval-Leiste den letzten bekannten Wert halten, bis die neue Stellung rechnet (kein Flackern)
  const exploreBarLine: Pick<EngineLine, 'cp' | 'mate'> | undefined = exploreEnd?.line ?? (liveLines[0] ?? exEval?.lines[0]);
  const exploreTop = liveLines[0];
  const exploreLabels = explore ? numberedLabels(explore.startFen, explore.moves.map((m) => m.san), fmt) : [];
  const nextReview = review && ply > 0 ? review.moves[ply] : undefined;
  const showRefutation = !!move && !!nextReview && nextReview.bestLine.length > 0 && ['inaccuracy', 'mistake', 'blunder', 'miss'].includes(move.cls);
  // Weiß: sans-Form (Brett weiß unten); Schwarz: moves-Form (Analysebrett dreht dann auf Schwarz)
  const analysisHref = game.userColor === 'white'
    ? `/analysis?fen=${encodeURIComponent(game.startFen)}&sans=${encodeURIComponent(game.sans.join(' '))}&ply=${ply}`
    : `/analysis?${game.startFen !== START_FEN ? `fen=${encodeURIComponent(game.startFen)}&` : ''}moves=${encodeURIComponent(ucis.join(','))}&ply=${ply}`;

  const canBack = explore ? explore.idx > 0 : ply > 0;
  const canFwd = explore ? explore.idx < explore.moves.length : ply < total;
  const stepBack = () => (explore ? setExploreIdx(explore.idx - 1) : go(ply - 1));
  const stepFwd = () => (explore ? setExploreIdx(explore.idx + 1) : go(ply + 1));
  const toStart = () => (explore ? setExploreIdx(0) : go(0));
  const toEnd = () => (explore ? setExploreIdx(explore.moves.length) : go(total));

  const boardFen = exploreFen ?? (!retry || !retryItem
    ? fens[ply]
    : retry.status === 'right'
      ? fenAfter(retryItem.fenBefore, retry.tried!)
      : retry.status === 'shown'
        ? fenAfter(retryItem.fenBefore, retryItem.bestSan)
        : retryItem.fenBefore);

  const shapes: DrawShape[] = [];
  if (explore) {
    liveLines.slice(0, 2).forEach((l, i) => {
      const u = l.pv[0];
      if (u) shapes.push({ orig: u.slice(0, 2) as Key, dest: u.slice(2, 4) as Key, brush: i === 0 ? 'best' : 'paleBlue' });
    });
  } else if (!retry && move && review) {
    shapes.push(glyphShape(move));
    if (move.best && move.uci !== move.best && !['book', 'best', 'brilliant', 'great'].includes(move.cls)) {
      shapes.push({ orig: move.best.slice(0, 2) as Key, dest: move.best.slice(2, 4) as Key, brush: 'best' });
    }
  }
  if (retry?.status === 'shown' && retryItem) shapes.push({ orig: retryItem.best.slice(0, 2) as Key, dest: retryItem.best.slice(2, 4) as Key, brush: 'best' });

  const lastUci = explore
    ? explore.idx > 0
      ? explore.moves[explore.idx - 1].uci
      : explore.basePly > 0 ? ucis[explore.basePly - 1] : undefined
    : ply > 0 ? ucis[ply - 1] : undefined;
  const lastMove = retry ? null : lastUci ? [lastUci.slice(0, 2), lastUci.slice(2, 4)] : null;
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
      {(review?.opening || game.opening) && (
        <div className="tiny dim sa-review-opening">
          <Icon name="book" size={12} /> {review?.opening || game.opening}
        </div>
      )}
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
      onSelect={(p) => !retry && jump(p)}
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
          Beste Fortsetzung:{' '}
          {numberedLabels(move.fenBefore, move.bestLine, fmt).map((label, i) => (
            <button
              key={i}
              type="button"
              style={pvMoveStyle}
              title="Engine-Linie bis hierher auf dem Brett zeigen"
              onClick={() => openLine(ply - 1, move.fenBefore, move.bestLine, i + 1)}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      <div className="row gap-6 wrap sa-mt-8">
        {move.bestLine.length > 0 && move.uci !== move.best && (
          <Button size="sm" icon="play" title="Stockfishs beste Fortsetzung Zug für Zug durchspielen" onClick={() => openLine(ply - 1, move.fenBefore, move.bestLine)}>
            Fortsetzung zeigen
          </Button>
        )}
        {showRefutation && nextReview && (
          <Button size="sm" icon="zap" title={`Warum ist ${fmt(move.san)} schlecht? Stockfishs Antwort durchspielen`} onClick={() => openLine(ply, fens[ply], nextReview.bestLine)}>
            Widerlegung
          </Button>
        )}
        <Button size="sm" variant="ghost" icon="chart" title="Im Analysebrett mit KI-Tutor und Variantenbaum öffnen" onClick={() => navigate(analysisHref)}>
          Im Analysebrett
        </Button>
      </div>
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

  const exploreCard = explore && (
    <section className="card sa-card-compact col gap-8" aria-label="Variante ausprobieren">
      <div className="spread gap-8">
        <span className="small sa-semibold row gap-6">
          <Icon name="zap" size={14} /> Variante ausprobieren
        </span>
        <span className="row gap-6 sa-shrink-0">
          {!exploreEnd && !liveLines.length && <Spinner size="sm" />}
          <span className="badge num sa-tnum">{exploreEnd ? exploreEnd.text : formatEval(exploreTop)}</span>
        </span>
      </div>
      {exploreEnd ? (
        <div className="small muted">{exploreEnd.text} – Variante beendet.</div>
      ) : (
        <>
          <div className="tiny dim sa-tnum">Stockfish · Tiefe {exploreTop?.depth ?? 0} · Linie anklicken spielt den ersten Zug</div>
          <div className="engine-lines">
            {liveLines.slice(0, 2).map((l) => {
              const sans = uciLineToSan(exploreFen!, l.pv, 8);
              return (
                <div
                  key={l.multipv}
                  className="engine-line"
                  role="button"
                  tabIndex={0}
                  title="Ersten Zug dieser Linie spielen"
                  onClick={() => l.pv[0] && playExploreUci(l.pv[0])}
                  onKeyDown={(e) => {
                    if ((e.key === 'Enter' || e.key === ' ') && l.pv[0]) {
                      e.preventDefault();
                      playExploreUci(l.pv[0]);
                    }
                  }}
                >
                  <span className={`score sa-tnum ${(l.mate ?? l.cp ?? 0) >= 0 ? 'sa-text-main' : 'muted'}`}>{formatEval(l)}</span>
                  <span className="pv">{numberedLabels(exploreFen!, sans, fmt).join(' ')}</span>
                </div>
              );
            })}
          </div>
        </>
      )}
      <div className="row gap-4 wrap" aria-label="Deine Variante">
        <button
          type="button"
          className={`badge sa-clickable ${explore.idx === 0 ? 'is-info' : ''}`}
          onClick={() => setExploreIdx(0)}
          title="Ausgangsstellung der Variante"
        >
          Start
        </button>
        {exploreLabels.map((label, i) => (
          <button
            key={i}
            type="button"
            className={`badge sa-clickable sa-tnum ${explore.idx === i + 1 ? 'is-info' : ''}`}
            onClick={() => setExploreIdx(i + 1)}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="row gap-6">
        <IconButton icon="left" size="sm" label="Zug zurück (←)" disabled={explore.idx === 0} onClick={() => setExploreIdx(explore.idx - 1)} />
        <IconButton icon="right" size="sm" label="Zug vor (→)" disabled={explore.idx >= explore.moves.length} onClick={() => setExploreIdx(explore.idx + 1)} />
        <Button size="sm" variant="ghost" icon="undo" className="sa-ml-auto" onClick={() => setExplore(null)}>
          Zurück zur Partie (Esc)
        </Button>
      </div>
    </section>
  );

  const theoryCard = !retry && !explore && theory && (
    <OpeningTheoryCard theory={theory} side={game.userColor} notation={notation} onJump={jump} />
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
                  <div key={k} className={`mv ${ply === p && !explore ? 'active' : ''}`} onClick={() => jump(p)}>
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
          <Button onClick={toStart} disabled={!canBack} aria-label="Zum Anfang">
            <Icon name="first" />
          </Button>
          <Button onClick={stepBack} disabled={!canBack} aria-label="Zug zurück">
            <Icon name="left" />
          </Button>
          <Button onClick={stepFwd} disabled={!canFwd} aria-label="Zug vor">
            <Icon name="right" />
          </Button>
          <Button onClick={toEnd} disabled={!canFwd} aria-label="Zum Ende">
            <Icon name="last" />
          </Button>
        </>
      )}
    </div>
  );

  return (
    <Page width="wide" className="sa-board-page sa-hbar">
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

          {explore && (
            <div className="only-mobile sa-inline-bar">
              <span className="row gap-6 sa-min-0">
                <span className="badge num sa-tnum sa-shrink-0">{exploreEnd ? exploreEnd.text : formatEval(exploreTop)}</span>
                <span className="sa-semibold sa-ellipsis">
                  Variante{exploreTop?.pv[0] && exploreFen ? ` · Stockfish: ${uciLineToSan(exploreFen, exploreTop.pv, 1).map(fmt).join('')}` : ''}
                </span>
              </span>
              <IconButton icon="x" size="sm" label="Zurück zur Partie" onClick={() => setExplore(null)} />
            </div>
          )}

          {!retry && !explore && move && (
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
              <EvalBar
                line={explore ? exploreBarLine : evalCp !== undefined ? (Math.abs(evalCp) >= 9000 ? { mate: mateNow ?? (evalCp > 0 ? 1 : -1) } : { cp: evalCp }) : undefined}
                orientation={game.userColor}
              />
              <div className="board-size">
                <Board
                  fen={boardFen}
                  orientation={game.userColor}
                  movable={retry ? (retry.status === 'try' || retry.status === 'wrong' ? game.userColor : null) : 'both'}
                  lastMove={lastMove}
                  onMove={retry ? (f, t, p) => void retryMove(f, t, p) : exploreMove}
                  shapes={shapes}
                  onNavigate={retry ? undefined : (d) => (d === 'prev' ? stepBack() : stepFwd())}
                  className={retry?.status === 'wrong' ? 'shake' : ''}
                />
              </div>
            </div>
          </div>

          {/* Handy hochkant: Bewertungsbalken waagerecht, Brett volle Breite (wie in der Analyse) */}
          <EvalBarH
            className="only-mobile sa-an-hbar"
            line={explore ? exploreBarLine : evalCp !== undefined ? (Math.abs(evalCp) >= 9000 ? { mate: mateNow ?? (evalCp > 0 ? 1 : -1) } : { cp: evalCp }) : undefined}
            orientation={game.userColor}
          />

          {!retry && (
            <MoveStrip
              className="only-mobile"
              startFen={game.startFen}
              sans={game.sans}
              shown={ply}
              onSelect={jump}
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
                  <IconButton icon="first" size="sm" label="Zum Anfang" disabled={!canBack} onClick={toStart} />
                  <IconButton icon="left" size="sm" label="Zug zurück" disabled={!canBack} onClick={stepBack} />
                  <IconButton icon="right" size="sm" label="Zug vor" disabled={!canFwd} onClick={stepFwd} />
                  <IconButton icon="last" size="sm" label="Zum Ende" disabled={!canFwd} onClick={toEnd} />
                  {explore && (
                    <Button size="sm" variant="ghost" icon="undo" onClick={() => setExplore(null)}>
                      Zur Partie
                    </Button>
                  )}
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
          {exploreCard}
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
              <button type="button" className="sa-dock-btn is-ghost" onClick={toStart} disabled={!canBack} aria-label="Zum Anfang">
                <Icon name="first" size={20} />
              </button>
              <button type="button" className="sa-dock-btn is-ghost" onClick={stepBack} disabled={!canBack} aria-label="Zug zurück">
                <Icon name="left" size={20} />
              </button>
              <button type="button" className="sa-dock-btn is-ghost" onClick={stepFwd} disabled={!canFwd} aria-label="Zug vor">
                <Icon name="right" size={20} />
              </button>
              <button type="button" className="sa-dock-btn is-ghost" onClick={toEnd} disabled={!canFwd} aria-label="Zum Ende">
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
          {exploreCard}
          {theory && !explore && (
            <OpeningTheoryCard
              theory={theory}
              side={game.userColor}
              notation={notation}
              onJump={(p) => {
                jump(p);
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
