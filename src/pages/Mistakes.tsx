import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import type { Key } from '@lichess-org/chessground/types';
import { Button, Dialog, EmptyState, Icon, IconButton, Page, PageHeader, Spinner, back, navigate } from '../design/react/index.ts';
import Board, { type DrawShape } from '../components/Board';
import MoveStrip from '../components/MoveStrip';
import { useStore } from '../lib/store';
import { isDue } from '../lib/srs';
import { getEngine, isEngineLocked, lineToCp, winPercent, type SearchResult } from '../lib/engine';
import { START_FEN, epd, formatSan, moveToUci, parseUci, playSan, playUci, sanLineToUci, turnColor, type Color, type Notation } from '../lib/chess';
import { moveSound, playSound } from '../lib/sound';
import { CLS } from '../lib/review';
import { useBoardLayout } from '../lib/useBoardLayout';
import { useIsMobile } from '../lib/useMedia';
import type { GameRecord, MistakeCard } from '../lib/types';

/*
 * Partiefehler als Zugfolge – wie eine Taktikaufgabe:
 * Start ist die Stellung vor deinem Fehlerzug (der letzte Zug des Gegners wird kurz vorgespielt).
 * Dann spielst du die beste Fortsetzung über mehrere Züge, der Gegner antwortet mit den besten Zügen.
 * Gleichwertige Alternativen erkennt Stockfish als richtig an und rechnet die Fortsetzung neu.
 * Danach erklärt „Warum?“, was nach deinem Partiezug gedroht hätte.
 */

/** Höchstens so viele eigene Züge pro Aufgabe */
const MAX_USER_MOVES = 3;
/** Verlust an Gewinnchance (Prozentpunkte), bis zu dem ein anderer Zug noch als gleichwertig gilt */
const ALT_TOLERANCE = 4;
/** Zeitlimits für Stockfish (ms): kurz genug, dass niemand warten muss, tief genug für saubere Zugfolgen */
const LINE_MS = 1500;
const CAND_MS = 1500;
const CHECK_MS = 1000;

/** Zugfolge einer Karte mit Stockfish verlängern (ohne Warten des Nutzers, Ergebnis wird an der Karte gespeichert) */
async function extendLine(d: Drill, priority: boolean): Promise<string[] | null> {
  const afterBest = fenAfterUci(d.fen, d.line[0]);
  if (!afterBest || isEngineLocked()) return null;
  const r = await getEngine('analysis').search(afterBest, { depth: 16, movetime: LINE_MS, priority });
  const pv = r.lines[0]?.pv ?? [];
  if (!pv.length) return null;
  const line = trimLine(d.fen, [d.line[0], ...pv]);
  useStore.getState().setMistakeLine(d.id, line);
  return line;
}

interface Drill {
  id: string;
  /** Stellung, in der du in der Partie am Zug warst */
  fen: string;
  /** Stellung vor dem letzten Zug des Gegners (für das Vorspielen) */
  introFen: string | null;
  introUci: string | null;
  /** Beste Zugfolge ab `fen` (UCI), endet immer mit deinem Zug */
  line: string[];
  /** true, wenn die Zugfolge noch mit Stockfish verlängert werden soll */
  needsEngine: boolean;
  playedUci: string | null;
  /** Beste Antwort des Gegners auf deinen Partiezug (UCI ab der Stellung danach) */
  refute: string[] | null;
  /** Bewertungen aus Sicht von Weiß (cp) vor und nach deinem Partiezug */
  evalBefore?: number;
  evalAfter?: number;
}

interface HistEntry {
  fen: string;
  lastMove: [string, string] | null;
  san: string;
}

type Status = 'intro' | 'playing' | 'checking' | 'wrong' | 'solved' | 'shown';

function plyOf(card: MistakeCard): number {
  const n = Number(card.id.slice(card.id.lastIndexOf('-') + 1));
  return Number.isFinite(n) ? n : 0;
}

/** Gültige Züge, höchstens MAX_USER_MOVES eigene, endet mit eigenem Zug (außer bei Partieende) */
function trimLine(fen: string, ucis: string[]): string[] {
  const c = new Chess(fen);
  const out: string[] = [];
  for (const u of ucis) {
    if (out.length >= MAX_USER_MOVES * 2 - 1) break;
    const m = playUci(c, u);
    if (!m) break;
    out.push(moveToUci(m));
    if (c.isGameOver()) return out;
  }
  while (out.length > 1 && out.length % 2 === 0) out.pop();
  return out;
}

function fenAfterUci(fen: string, uci: string): string | null {
  const c = new Chess(fen);
  return playUci(c, uci) ? c.fen() : null;
}

/** Baut die Aufgabe aus Karte + gespeicherter Partie (ohne Engine, sofort verfügbar) */
function buildDrill(card: MistakeCard, games: GameRecord[]): Drill {
  const ply = plyOf(card);
  const game = games.find((g) => g.id === card.gameId);
  let introFen: string | null = null;
  let introUci: string | null = null;
  if (game && ply >= 2 && game.sans.length >= ply - 1) {
    try {
      const c = new Chess(game.startFen || START_FEN);
      for (let i = 0; i < ply - 2; i++) c.move(game.sans[i]);
      const before = c.fen();
      const m = c.move(game.sans[ply - 2]);
      if (epd(c.fen()) === epd(card.fen)) {
        introFen = before;
        introUci = moveToUci(m);
      }
    } catch {
      // Partie passt nicht zur Karte – ohne Vorspielen starten
    }
  }
  const rm = game?.review?.moves;
  const m = rm?.[ply - 1] && epd(rm[ply - 1].fenBefore) === epd(card.fen) ? rm[ply - 1] : undefined;
  let src = card.line ?? (m?.bestLine?.length ? sanLineToUci(card.fen, m.bestLine) : []);
  if (src[0] !== card.best) src = [card.best];
  const line = trimLine(card.fen, src);
  const afterBest = fenAfterUci(card.fen, card.best);
  const bestEndsGame = afterBest ? new Chess(afterBest).isGameOver() : true;

  let playedUci: string | null = null;
  let afterPlayed: string | null = null;
  try {
    const c = new Chess(card.fen);
    const pm = playSan(c, card.played);
    if (pm) {
      playedUci = moveToUci(pm);
      afterPlayed = c.fen();
    }
  } catch {
    // ungültiger Partiezug
  }
  const next = rm?.[ply];
  const refute =
    card.refute ??
    (afterPlayed && next?.bestLine?.length && epd(next.fenBefore) === epd(afterPlayed) ? sanLineToUci(afterPlayed, next.bestLine).slice(0, 6) : null);

  return {
    id: card.id,
    fen: card.fen,
    introFen,
    introUci,
    line,
    needsEngine: !bestEndsGame && line.length < MAX_USER_MOVES * 2 - 1 && !card.line,
    playedUci,
    refute: refute && refute.length ? refute : null,
    evalBefore: card.evalBefore ?? m?.evalBefore,
    evalAfter: card.evalAfter ?? m?.evalAfter,
  };
}

/** Bewertung aus Sicht der Seite `color`, z. B. „+1.4“ oder „Matt“ */
function povEval(cp: number | undefined, color: Color): string {
  if (cp === undefined) return '–';
  const v = color === 'white' ? cp : -cp;
  if (Math.abs(v) >= 9000) return v > 0 ? 'Matt für dich' : 'Matt gegen dich';
  return `${v > 0 ? '+' : v < 0 ? '−' : '±'}${Math.abs(v / 100).toFixed(1)}`;
}

function numbered(fen: string, ucis: string[], notation: Notation): string {
  const c = new Chess(fen);
  const parts = fen.split(' ');
  let moveNo = Number(parts[5]) || 1;
  let white = parts[1] === 'w';
  const out: string[] = [];
  ucis.forEach((u, i) => {
    const m = playUci(c, u);
    if (!m) return;
    if (white) out.push(`${moveNo}.${formatSan(m.san, notation)}`);
    else out.push(`${i === 0 ? `${moveNo}…` : ''}${formatSan(m.san, notation)}`);
    if (!white) moveNo++;
    white = !white;
  });
  return out.join(' ');
}

interface Preview {
  label: string;
  hist: HistEntry[];
  idx: number;
}

function previewFrom(fen: string, ucis: string[], label: string): Preview | null {
  const c = new Chess(fen);
  const hist: HistEntry[] = [{ fen, lastMove: null, san: '' }];
  for (const u of ucis) {
    const m = playUci(c, u);
    if (!m) break;
    hist.push({ fen: c.fen(), lastMove: [m.from, m.to], san: m.san });
  }
  return hist.length > 1 ? { label, hist, idx: 1 } : null;
}

export default function Mistakes() {
  const all = useStore((s) => s.mistakes);
  const games = useStore((s) => s.games);
  const notation = useStore((s) => s.settings.notation);
  const mobile = useIsMobile();
  const { panelCollapsed, togglePanel } = useBoardLayout();
  const [queue] = useState<MistakeCard[]>(() => {
    const due = all.filter((m) => isDue(m.card));
    return (due.length ? due : [...all].sort((a, b) => a.card.due - b.card.due).slice(0, 10)).slice(0, 25);
  });
  const [i, setI] = useState(0);
  const item = queue[i];
  const [drill, setDrill] = useState<Drill | null>(() => (item ? buildDrill(item, games) : null));
  const [score, setScore] = useState({ ok: 0, total: 0 });
  const [whyOpen, setWhyOpen] = useState(false);

  // ---------- Aufgabenzustand ----------
  const [status, setStatus] = useState<Status>('intro');
  const [hist, setHist] = useState<HistEntry[]>([]);
  const [view, setView] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);
  const [hintLevel, setHintLevel] = useState(0);
  const [note, setNote] = useState<string>('');
  const [preparing, setPreparing] = useState(false);
  const [refuteBusy, setRefuteBusy] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const chess = useRef(new Chess());
  /** Für das Rendern gespiegelt: aktuelle Lösungsfolge und Fortschritt (Refs nur in Handlern lesen) */
  const [lineView, setLineView] = useState<string[]>([]);
  const [idxView, setIdxView] = useState(0);
  const lineRef = useRef<string[]>([]);
  const idxRef = useRef(0);
  const lineReady = useRef<Promise<void>>(Promise.resolve());
  const reported = useRef(false);
  const timers = useRef<number[]>([]);
  const token = useRef(0);
  /** Vorab-Analyse (MultiPV 3) der Stellungen, in denen du am Zug bist – je FEN */
  const cands = useRef(new Map<string, Promise<SearchResult>>());
  const candidates = useCallback((fen: string, priority = false) => {
    let p = cands.current.get(fen);
    if (!p) {
      p = getEngine('analysis').search(fen, { multipv: 3, depth: 14, movetime: CAND_MS, priority });
      cands.current.set(fen, p);
    }
    return p;
  }, []);

  const setLine = (l: string[]) => {
    lineRef.current = l;
    setLineView(l);
  };
  const setIdx = (n: number) => {
    idxRef.current = n;
    setIdxView(n);
  };

  const later = (fn: () => void, ms: number) => {
    timers.current.push(window.setTimeout(fn, ms));
  };
  const clearTimers = () => {
    timers.current.forEach((t) => clearTimeout(t));
    timers.current = [];
  };

  const color: Color = drill ? turnColor(drill.fen) : 'white';
  const totalUserMoves = Math.ceil((lineView.length || 1) / 2);

  const apply = useCallback((uci: string): boolean => {
    const m = playUci(chess.current, uci);
    if (!m) return false;
    const entry: HistEntry = { fen: chess.current.fen(), lastMove: [m.from, m.to], san: m.san };
    setHist((h) => [...h, entry]);
    setView(null);
    moveSound(m.san);
    return true;
  }, []);

  const report = useCallback(
    (ok: boolean) => {
      if (reported.current || !drill) return;
      reported.current = true;
      useStore.getState().reviewMistake(drill.id, ok);
      setScore((s) => ({ ok: s.ok + (ok ? 1 : 0), total: s.total + 1 }));
    },
    [drill],
  );

  // Neue Aufgabe vorbereiten: Gegnerzug vorspielen, Zugfolge bei Bedarf mit Stockfish verlängern
  useEffect(() => {
    clearTimers();
    if (!drill) return;
    const my = ++token.current;
    reported.current = false;
    setLine(drill.line);
    setIdx(0);
    setFailed(false);
    setHintLevel(0);
    setNote('');
    setPreview(null);
    setView(null);
    setWhyOpen(false);
    const startFen = drill.introFen ?? drill.fen;
    chess.current = new Chess(startFen);
    setHist([{ fen: startFen, lastMove: null, san: '' }]);
    setStatus('intro');

    cands.current.clear();
    // Nächste Aufgabe schon im Hintergrund vorbereiten, damit sie sofort startet
    const prefetchNext = () => {
      const n = queue[i + 1];
      if (!n || isEngineLocked()) return;
      const fresh = useStore.getState().mistakes.find((m) => m.id === n.id) ?? n;
      const nd = buildDrill(fresh, games);
      if (nd.needsEngine) void extendLine(nd, false);
    };

    if (drill.needsEngine && !isEngineLocked()) {
      setPreparing(true);
      lineReady.current = extendLine(drill, true)
        .then((l) => {
          if (token.current !== my || !l) return;
          // Nur übernehmen, wenn die schon gespielten Züge dazu passen
          const cur = lineRef.current;
          const k = idxRef.current;
          if (cur.slice(0, k).every((u, j) => l[j] === u)) setLine(l);
        })
        .catch(() => {})
        .finally(() => {
          if (token.current === my) setPreparing(false);
          prefetchNext();
        });
    } else {
      setPreparing(false);
      lineReady.current = Promise.resolve();
      prefetchNext();
    }

    later(() => {
      if (token.current !== my) return;
      if (drill.introUci) apply(drill.introUci);
      setStatus('playing');
    }, drill.introUci ? 600 : 50);
    return clearTimers;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drill]);

  const finishSolved = useCallback(() => {
    setStatus('solved');
    setHintLevel(0);
    if (!failed) playSound('success');
    report(!failed);
  }, [failed, report]);

  /** Eigenen Zug annehmen und – falls die Folge weitergeht – den Gegner antworten lassen */
  const acceptMove = useCallback(
    async (uci: string, my: number) => {
      apply(uci);
      setIdx(idxRef.current + 1);
      setHintLevel(0);
      if (chess.current.isGameOver()) {
        finishSolved();
        return;
      }
      // Nur warten, wenn die Folge für die Antwort des Gegners noch berechnet wird
      if (lineRef.current.length <= idxRef.current) await lineReady.current;
      if (token.current !== my) return;
      const line = lineRef.current;
      if (idxRef.current >= line.length) {
        finishSolved();
        return;
      }
      setStatus('checking');
      later(() => {
        if (token.current !== my) return;
        apply(line[idxRef.current]);
        setIdx(idxRef.current + 1);
        if (chess.current.isGameOver() || idxRef.current >= line.length) {
          finishSolved();
          return;
        }
        setStatus('playing');
      }, 420);
    },
    [apply, finishSolved],
  );

  const onMove = useCallback(
    async (from: string, to: string, promotion?: string) => {
      if (!drill || (status !== 'playing' && status !== 'wrong') || view !== null) return;
      const fenNow = chess.current.fen();
      const test = new Chess(fenNow);
      let mv;
      try {
        mv = test.move({ from, to, promotion });
      } catch {
        return;
      }
      const uci = moveToUci(mv);
      const my = token.current;
      const expected = lineRef.current[idxRef.current];
      if (uci === expected || test.isCheckmate()) {
        setNote('');
        await acceptMove(uci, my);
        return;
      }
      // Anderer Zug: Stockfish prüft, ob er gleichwertig ist.
      // Meist liegt die Vorab-Analyse (3 Kandidatenzüge) schon bereit – dann ist das Urteil sofort da.
      setStatus('checking');
      setNote('Stockfish prüft deinen Zug …');
      let ok = false;
      let newPv: string[] = [];
      if (!isEngineLocked()) {
        const pov = (cp: number) => (color === 'white' ? winPercent(cp) : 100 - winPercent(cp));
        const res = await candidates(fenNow, true);
        if (token.current !== my) return;
        const lines = res.lines.filter((l) => l.pv.length);
        const best = lines[0];
        if (best) {
          const bestWin = pov(lineToCp(best));
          const hit = lines.find((l) => l.pv[0] === uci);
          const worst = lines[lines.length - 1];
          if (hit) {
            ok = bestWin - pov(lineToCp(hit)) < ALT_TOLERANCE;
            newPv = hit.pv.slice(1);
          } else if (lines.length < 3 || bestWin - pov(lineToCp(worst)) < ALT_TOLERANCE) {
            // Nicht unter den Kandidaten, aber die liegen alle eng beieinander: Zug gezielt nachrechnen
            const a = await getEngine('analysis').search(test.fen(), { depth: 13, movetime: CHECK_MS, priority: true });
            if (token.current !== my) return;
            const after = a.lines[0] ? lineToCp(a.lines[0]) : test.isGameOver() ? 0 : null;
            ok = after !== null && bestWin - pov(after) < ALT_TOLERANCE;
            newPv = a.lines[0]?.pv ?? [];
          }
          // sonst: schlechter als der drittbeste Kandidat, der schon klar abfällt → nicht gleichwertig
        }
      }
      if (ok) {
        playSound('success');
        setNote(`${formatSan(mv.san, notation)} ist auch stark – weiter geht's.`);
        // Fortsetzung ab der neuen Stellung neu berechnen, gleiche Anzahl eigener Züge
        const done = lineRef.current.slice(0, idxRef.current);
        const remaining = lineRef.current.length - idxRef.current;
        const cont = [uci, ...newPv].slice(0, Math.max(1, remaining));
        const merged = trimLine(drill.fen, [...done, ...cont]);
        setLine(merged[idxRef.current] === uci ? merged : [...done, uci]);
        await acceptMove(uci, my);
      } else {
        playSound('error');
        setFailed(true);
        report(false);
        setNote(`${formatSan(mv.san, notation)} reicht hier nicht.`);
        setStatus('wrong');
      }
    },
    [drill, status, view, color, notation, acceptMove, report, candidates],
  );

  // Während du überlegst: Kandidatenzüge der aktuellen Stellung vorab berechnen
  useEffect(() => {
    if (!drill || status !== 'playing' || isEngineLocked()) return;
    const f = chess.current.fen();
    if (turnColor(f) !== color || chess.current.isGameOver()) return;
    void candidates(f);
  }, [drill, status, hist, color, candidates]);

  const showSolution = useCallback(async () => {
    if (!drill || (status !== 'playing' && status !== 'wrong')) return;
    const my = token.current;
    setFailed(true);
    report(false);
    setNote('');
    setStatus('shown');
    setView(null);
    await lineReady.current;
    if (token.current !== my) return;
    const step = () => {
      if (token.current !== my) return;
      const line = lineRef.current;
      if (idxRef.current >= line.length || chess.current.isGameOver()) return;
      apply(line[idxRef.current]);
      setIdx(idxRef.current + 1);
      later(step, 700);
    };
    step();
  }, [drill, status, report, apply]);

  const hint = () => {
    if (status !== 'playing' && status !== 'wrong') return;
    setFailed(true);
    setHintLevel((h) => Math.min(2, h + 1));
  };

  const next = () => {
    clearTimers();
    token.current++;
    const n = i + 1;
    setI(n);
    // Frischen Stand aus dem Speicher nehmen: die Zugfolge wurde evtl. schon vorab berechnet
    const card = queue[n] ? (useStore.getState().mistakes.find((m) => m.id === queue[n].id) ?? queue[n]) : null;
    setDrill(card ? buildDrill(card, games) : null);
  };

  const showRefutation = async () => {
    if (!drill?.playedUci) return;
    const afterPlayed = fenAfterUci(drill.fen, drill.playedUci);
    if (!afterPlayed) return;
    let refute = drill.refute;
    if (!refute && !isEngineLocked()) {
      setRefuteBusy(true);
      const r = await getEngine('analysis').search(afterPlayed, { depth: 14, movetime: CHECK_MS, priority: true });
      setRefuteBusy(false);
      refute = r.lines[0]?.pv.slice(0, 6) ?? null;
      if (refute?.length) setDrill((d) => (d && d.id === drill.id ? { ...d, refute } : d));
    }
    const p = previewFrom(drill.fen, [drill.playedUci, ...(refute ?? [])], `Nach deinem Partiezug ${formatSan(item?.played ?? '', notation)}`);
    if (p) {
      setPreview(p);
      setWhyOpen(false);
    }
  };

  const showBestLine = () => {
    if (!drill) return;
    const p = previewFrom(drill.fen, lineRef.current, 'Beste Fortsetzung');
    if (p) {
      setPreview(p);
      setWhyOpen(false);
    }
  };

  // Tastatur: ← / → blättern, Enter = nächste Aufgabe
  const done = status === 'solved' || status === 'shown';
  const last = hist.length - 1;
  const shown = view ?? last;
  const go = useCallback(
    (dir: 'prev' | 'next' | 'first' | 'last' | number) => {
      if (preview) {
        setPreview((p) => {
          if (!p) return p;
          const max = p.hist.length - 1;
          const n = typeof dir === 'number' ? dir : dir === 'prev' ? p.idx - 1 : dir === 'next' ? p.idx + 1 : dir === 'first' ? 0 : max;
          const idx = Math.max(0, Math.min(max, n));
          if (idx > p.idx && p.hist[idx]?.san) moveSound(p.hist[idx].san);
          return { ...p, idx };
        });
        return;
      }
      const n = typeof dir === 'number' ? dir : dir === 'prev' ? shown - 1 : dir === 'next' ? shown + 1 : dir === 'first' ? 0 : last;
      const idx = Math.max(0, Math.min(last, n));
      if (idx === shown) return;
      if (idx > shown && hist[idx]?.san) moveSound(hist[idx].san);
      setView(idx >= last ? null : idx);
    },
    [preview, shown, last, hist],
  );

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      if (e.key === 'ArrowLeft') go('prev');
      else if (e.key === 'ArrowRight') go('next');
      else if (e.key === 'Escape' && preview) setPreview(null);
      else if ((e.key === 'Enter' || e.key === ' ') && done && !preview) {
        e.preventDefault();
        next();
      }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  });

  const expected = (status === 'playing' || status === 'wrong') && view === null ? lineView[idxView] : undefined;
  const shapes = useMemo<DrawShape[]>(() => {
    if (!expected || hintLevel < 2) return [];
    const { from, to } = parseUci(expected);
    return [{ orig: from as Key, dest: to as Key, brush: 'paleBlue' }];
  }, [expected, hintLevel]);
  const highlight = useMemo(() => {
    const m = new Map<Key, string>();
    if (expected && hintLevel >= 1) m.set(expected.slice(0, 2) as Key, 'hint-sq');
    return m;
  }, [expected, hintLevel]);

  if (!all.length || !item || !drill) {
    return (
      <Page width="narrow">
        <PageHeader title="Partiefehler" back="/puzzles" />
        <div className="card">
          <EmptyState
            icon="refresh"
            title={all.length ? 'Sitzung beendet' : 'Noch keine Partiefehler gesammelt'}
            text={
              all.length
                ? `Du hast ${score.ok} von ${score.total} Stellungen ohne Hilfe gelöst.`
                : 'Spiele Partien gegen Bots oder auf Lichess und lass sie analysieren. Jeder Fehler, Patzer und jede verpasste Chance landet hier – als Zugfolge mit verteilter Wiederholung.'
            }
            action={
              <Button variant="primary" onClick={() => navigate(all.length ? '/puzzles' : '/play')}>
                {all.length ? 'Zurück zum Training' : 'Partie spielen'}
              </Button>
            }
          />
        </div>
      </Page>
    );
  }

  const cls = CLS[item.cls];
  const boardEntry = preview ? preview.hist[preview.idx] : hist[shown] ?? { fen: drill.fen, lastMove: null, san: '' };
  const boardFen = boardEntry.fen;
  const boardCheck = (() => {
    try {
      return new Chess(boardFen).inCheck();
    } catch {
      return false;
    }
  })();
  const userMovesDone = Math.min(totalUserMoves, Math.ceil(idxView / 2));
  const sideLabel = color === 'white' ? 'Weiß' : 'Schwarz';
  const movable = !preview && view === null && (status === 'playing' || status === 'wrong') ? color : null;

  const statusText =
    status === 'intro'
      ? 'Achte auf den letzten Zug des Gegners …'
      : status === 'checking'
        ? note || 'Gegner antwortet …'
        : status === 'wrong'
          ? `${note} Versuch es nochmal.`
          : status === 'solved'
            ? failed
              ? 'Geschafft – mit Hilfe. Die Stellung kommt bald wieder.'
              : 'Richtig! Die ganze Zugfolge gefunden.'
            : status === 'shown'
              ? 'Lösung wird gezeigt – schau dir unter „Warum?“ an, was dein Partiezug übersehen hat.'
              : note || `${sideLabel} am Zug – finde die beste Fortsetzung.`;
  const tone = status === 'wrong' ? 'is-bad' : status === 'solved' ? (failed ? 'is-warn' : 'is-good') : status === 'shown' ? 'is-warn' : '';
  const textTone = tone === 'is-bad' ? 'sa-text-danger' : tone === 'is-good' ? 'sa-text-ok' : tone === 'is-warn' ? 'sa-text-warn' : '';

  const progress = (
    <div className="sa-line-progress" aria-label={`Eigene Züge: ${userMovesDone} von ${totalUserMoves}`}>
      <div className="sa-seg-bar">
        {Array.from({ length: totalUserMoves }, (_, k) => (
          <span key={k} className={`sa-seg-step ${k < userMovesDone ? 'is-done' : k === userMovesDone && !done ? 'is-active' : ''}`} />
        ))}
      </div>
    </div>
  );

  const why = (
    <div className="col gap-12">
      <div className="sa-why-row">
        <span className="sa-why-label">Dein Partiezug</span>
        <span>
          <b style={{ color: cls.color }}>{formatSan(item.played, notation)}</b> <span className="muted">({cls.label})</span>
        </span>
        <span className="sa-why-eval num">{povEval(drill.evalAfter, color)}</span>
      </div>
      <div className="sa-why-row">
        <span className="sa-why-label">Besser</span>
        <span className="sa-why-line">{numbered(drill.fen, lineView, notation)}</span>
        <span className="sa-why-eval num">{povEval(drill.evalBefore, color)}</span>
      </div>
      {drill.refute && drill.playedUci && (
        <div className="sa-why-row">
          <span className="sa-why-label">Danach drohte</span>
          <span className="sa-why-line">{numbered(fenAfterUci(drill.fen, drill.playedUci) ?? drill.fen, drill.refute, notation)}</span>
        </div>
      )}
      <p className="text-sm muted sa-no-margin">
        Die Bewertung zeigt den Stand aus deiner Sicht. Spiele beide Varianten am Brett durch, um den Unterschied zu sehen – oder frag im Analysebrett den KI-Tutor.
      </p>
      <div className="row wrap gap-8">
        <Button size="sm" icon="eye" onClick={() => void showRefutation()} disabled={!drill.playedUci || refuteBusy}>
          {refuteBusy ? 'Rechnet …' : 'Partiezug am Brett'}
        </Button>
        <Button size="sm" icon="check" onClick={showBestLine}>
          Beste Folge am Brett
        </Button>
        <Button size="sm" variant="ghost" icon="chart" onClick={() => navigate(`/analysis?fen=${encodeURIComponent(drill.fen)}&moves=${lineView.join(',')}&ply=0`)}>
          Analysebrett
        </Button>
        <Button size="sm" variant="ghost" icon="grid" onClick={() => navigate(`/review/${item.gameId}`)}>
          Zur Partie
        </Button>
      </div>
    </div>
  );

  const previewBar = preview ? (
    <div className="return-line">
      <div className="row gap-8 sa-min-0">
        <span className="small sa-semibold sa-ellipsis">{preview.label}</span>
        <span className="tiny muted sa-tnum sa-shrink-0">
          {preview.idx}/{preview.hist.length - 1}
          {preview.hist[preview.idx]?.san ? ` · ${formatSan(preview.hist[preview.idx].san, notation)}` : ''}
        </span>
      </div>
      <div className="row gap-4 sa-shrink-0">
        <IconButton icon="left" size="sm" label="Zug zurück" disabled={preview.idx <= 0} onClick={() => go('prev')} />
        <IconButton icon="right" size="sm" label="Zug vor" disabled={preview.idx >= preview.hist.length - 1} onClick={() => go('next')} />
        <Button size="sm" onClick={() => setPreview(null)}>
          Zurück
        </Button>
      </div>
    </div>
  ) : null;

  const actions = !done ? (
    <div className="grid grid-2 gap-8">
      <Button onClick={hint} disabled={status !== 'playing' && status !== 'wrong'} icon="bulb">
        Tipp {hintLevel > 0 ? `${hintLevel}/2` : ''}
      </Button>
      <Button onClick={() => void showSolution()} disabled={status !== 'playing' && status !== 'wrong'} icon="eye">
        Lösung
      </Button>
    </div>
  ) : (
    <Button variant="primary" block onClick={next}>
      Nächster Fehler <Icon name="right" size={15} />
    </Button>
  );

  return (
    <div className="page-studio">
      {/* Kompakte Kopfzeile (Touch-Hülle) */}
      <header className="sa-mobile-topbar">
        <IconButton icon="left" size="sm" label="Zurück" onClick={() => back('/puzzles')} />
        <div className="sa-mobile-top-main">
          <span aria-hidden className={`sa-turn-dot ${color === 'white' ? 'is-white' : 'is-black'}`} />
          <span className="sa-mobile-top-title sa-tnum">
            Fehler {i + 1}/{queue.length}
          </span>
          <span className="badge" style={{ color: cls.color }}>
            {formatSan(item.played, notation)} {cls.sym}
          </span>
        </div>
        <div className="sa-mobile-top-actions">
          <IconButton icon="info" size="sm" label="Warum? Erklärung zur Stellung" onClick={() => setWhyOpen(true)} disabled={!done} />
        </div>
      </header>

      <div className="desk" data-tutor-collapsed="" data-panel-collapsed={panelCollapsed ? '' : undefined}>
        {/* Brett-Bühne */}
        <div className="desk-stage">
          <div className="desk-stage-inner">
            <div className="sa-stage-topbar">
              <div className="row gap-8 sa-min-0">
                <IconButton icon="left" size="sm" label="Zurück zum Training" onClick={() => back('/puzzles')} />
                <span aria-hidden className={`sa-turn-dot ${color === 'white' ? 'is-white' : 'is-black'}`} />
                <span className="small sa-semibold">{sideLabel} am Zug</span>
                <span className="tiny muted sa-tnum">
                  · Fehler {i + 1} von {queue.length}
                </span>
              </div>
              <div className="row gap-8 sa-shrink-0">
                {score.total > 0 && (
                  <span className="tiny dim sa-tnum">
                    {score.ok}/{score.total} ohne Hilfe
                  </span>
                )}
                {panelCollapsed && <IconButton icon="panelRight" size="sm" label="Steuerleiste einblenden" onClick={togglePanel} />}
              </div>
            </div>

            {previewBar}
            {!preview && (
              <div className={`only-mobile sa-inline-bar ${tone}`} role="status">
                <span className="sa-semibold sa-ellipsis">{status === 'shown' ? 'Lösung gezeigt.' : statusText}</span>
                {(status === 'checking' || preparing) && <Spinner size="sm" />}
                {done && (
                  <button type="button" className="sa-why-link" onClick={() => setWhyOpen(true)}>
                    Warum? <Icon name="right" size={14} />
                  </button>
                )}
              </div>
            )}
            {!preview && progress}

            <div className="sa-board-fit">
              <div className="board-row">
                <div className="board-size no-eval">
                  <Board
                    fen={boardFen}
                    orientation={color}
                    movable={movable}
                    lastMove={boardEntry.lastMove}
                    check={boardCheck}
                    onMove={(f, t, p) => void onMove(f, t, p)}
                    onNavigate={(d) => go(d)}
                    shapes={preview ? [] : shapes}
                    highlight={preview ? undefined : highlight}
                    className={status === 'wrong' ? 'shake' : ''}
                  />
                </div>
              </div>
            </div>

            {!preview && hist.length > 1 && (
              <MoveStrip startFen={hist[0].fen} sans={hist.slice(1).map((h) => h.san)} shown={shown} onSelect={(n) => go(n)} arrows={!mobile} />
            )}

            {panelCollapsed && (
              <div className="sa-stage-quickbar">
                {!done ? (
                  <>
                    <Button size="sm" icon="bulb" onClick={hint} disabled={status !== 'playing' && status !== 'wrong'}>
                      Tipp {hintLevel > 0 ? `${hintLevel}/2` : ''}
                    </Button>
                    <Button size="sm" icon="eye" onClick={() => void showSolution()} disabled={status !== 'playing' && status !== 'wrong'}>
                      Lösung
                    </Button>
                  </>
                ) : (
                  <>
                    <Button size="sm" onClick={() => setWhyOpen(true)}>
                      Warum?
                    </Button>
                    <Button variant="primary" size="sm" onClick={next}>
                      Weiter <Icon name="right" size={14} />
                    </Button>
                  </>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Steuerleiste rechts (Desktop / iPad mit Maus) */}
        <div className="desk-moves">
          <div className="side-heading">
            <div className="col sa-min-0">
              <h3 className="sa-desk-title">Partiefehler</h3>
              <span className="tiny muted sa-ellipsis">Aus deinen eigenen Partien</span>
            </div>
            <IconButton icon="panelRight" size="sm" label="Steuerleiste einklappen" onClick={togglePanel} />
          </div>

          <div className="sa-desk-strip">
            <p className="small muted sa-no-margin">
              In deiner Partie hast du hier <strong style={{ color: cls.color }}>{formatSan(item.played, notation)}</strong> gespielt ({cls.label.toLowerCase()}). Spiele als {sideLabel}{' '}
              {totalUserMoves > 1 ? `die besten ${totalUserMoves} Züge` : 'den besten Zug'} – der Gegner antwortet jeweils mit seinem stärksten Zug.
            </p>
            {progress}
          </div>

          <div className="sa-desk-strip">
            <div className="row gap-10 sa-align-start">
              <div className={`sa-status-badge ${textTone}`}>
                {status === 'checking' || (status === 'playing' && preparing) ? (
                  <Spinner size="sm" />
                ) : (
                  <Icon name={status === 'wrong' ? 'x' : status === 'solved' ? 'check' : status === 'shown' ? 'eye' : 'target'} size={15} />
                )}
              </div>
              <p className="small grow sa-min-0 sa-no-margin">{statusText}</p>
            </div>
            {actions}
          </div>

          <div className="desk-scroll compact sa-desk-prefs">
            {done ? (
              <div className="col gap-8 fade-in">
                <h3 className="sa-desk-title">Warum?</h3>
                {why}
              </div>
            ) : (
              <p className="tiny dim sa-no-margin">
                Tipp 1 markiert die Figur, Tipp 2 zeigt den Zug. Gleichwertige Alternativen erkennt Stockfish als richtig an. Mit ← → blätterst du durch die Züge.
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Aktionsleiste unten (Touch-Hülle): kein Scrollen */}
      <div className="sa-mobile-dock" role="toolbar" aria-label="Partiefehler-Steuerung">
        <div className="sa-dock-group">
          {!done ? (
            <>
              <button type="button" className="sa-dock-btn" onClick={hint} disabled={status !== 'playing' && status !== 'wrong'} aria-label="Tipp" title="Tipp">
                <Icon name="bulb" size={20} />
                <span className="sa-dock-label">Tipp</span>
                {hintLevel > 0 && <span className="sa-dock-badge">{hintLevel}/2</span>}
              </button>
              <button type="button" className="sa-dock-btn" onClick={() => void showSolution()} disabled={status !== 'playing' && status !== 'wrong'} aria-label="Lösung zeigen" title="Lösung zeigen">
                <Icon name="eye" size={20} />
                <span className="sa-dock-label">Lösung</span>
              </button>
            </>
          ) : (
            <button type="button" className="sa-dock-btn" onClick={() => setWhyOpen(true)} aria-label="Warum? Erklärung" title="Warum?">
              <Icon name="info" size={20} />
              <span className="sa-dock-label">Warum?</span>
            </button>
          )}
        </div>
        <div className="sa-dock-group">
          <button type="button" className="sa-dock-btn is-ghost" onClick={() => go('prev')} disabled={preview ? preview.idx <= 0 : shown <= 0} aria-label="Zug zurück">
            <Icon name="left" size={20} />
          </button>
          <button
            type="button"
            className="sa-dock-btn is-ghost"
            onClick={() => go('next')}
            disabled={preview ? preview.idx >= preview.hist.length - 1 : shown >= last}
            aria-label="Zug vor"
          >
            <Icon name="right" size={20} />
          </button>
          {done && (
            <button type="button" className="sa-dock-btn is-primary" onClick={next} aria-label="Nächster Fehler">
              <span>Weiter</span>
              <Icon name="right" size={18} />
            </button>
          )}
        </div>
      </div>

      <Dialog open={whyOpen} onClose={() => setWhyOpen(false)} title="Warum war das ein Fehler?">
        {why}
      </Dialog>
    </div>
  );
}
