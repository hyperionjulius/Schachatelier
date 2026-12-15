import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import type { Key } from '@lichess-org/chessground/types';
import type { DrawShape } from './Board';
import type { Puzzle } from '../lib/types';
import { moveToUci, parseUci, playUci, type Color } from '../lib/chess';
import { moveSound, playSound } from '../lib/sound';

export type PuzzleStatus = 'intro' | 'playing' | 'wrong' | 'solved' | 'viewing';

interface Options {
  /** Wird beim ersten Fehler bzw. beim Lösen genau einmal aufgerufen */
  onResult?: (win: boolean, usedHint: boolean) => void;
  /** Bei jedem richtigen eigenen Zug */
  onCorrectMove?: () => void;
  /** Bei falschem Zug sofort beenden (Puzzle-Sturm) */
  failFast?: boolean;
  startDelay?: number;
  replyDelay?: number;
}

export function usePuzzle(puzzle: Puzzle | null, opts: Options = {}) {
  const [fen, setFen] = useState(puzzle?.fen ?? '8/8/8/8/8/8/8/8 w - - 0 1');
  const [idx, setIdx] = useState(0);
  const [status, setStatus] = useState<PuzzleStatus>('intro');
  const [lastMove, setLastMove] = useState<string[] | null>(null);
  const [hintLevel, setHintLevel] = useState(0);
  const [failed, setFailed] = useState(false);
  const [waitingReply, setWaitingReply] = useState(false);
  const [history, setHistory] = useState<{ fen: string; lastMove: string[] | null; san: string }[]>([]);
  // Index im Zugverlauf, der gerade angesehen wird (null = aktuelle Stellung)
  const [view, setView] = useState<number | null>(null);
  const chess = useRef(new Chess());
  const reported = useRef(false);
  const usedHintRef = useRef(false);
  const timers = useRef<number[]>([]);
  const optsRef = useRef(opts);
  optsRef.current = opts;

  const userColor: Color = puzzle ? (puzzle.fen.split(' ')[1] === 'w' ? 'black' : 'white') : 'white';

  const clearTimers = useCallback(() => {
    timers.current.forEach((t) => clearTimeout(t));
    timers.current = [];
  }, []);
  const later = useCallback((fn: () => void, ms: number) => {
    timers.current.push(window.setTimeout(fn, ms));
  }, []);

  const apply = useCallback((uci: string) => {
    const m = playUci(chess.current, uci);
    if (!m) return null;
    setFen(chess.current.fen());
    setLastMove([m.from, m.to]);
    setHistory((h) => [...h, { fen: chess.current.fen(), lastMove: [m.from, m.to], san: m.san }]);
    setView(null);
    moveSound(m.san);
    return m;
  }, []);

  const report = useCallback((win: boolean) => {
    if (reported.current) return;
    reported.current = true;
    optsRef.current.onResult?.(win, usedHintRef.current);
  }, []);

  useEffect(() => {
    clearTimers();
    if (!puzzle) return;
    chess.current = new Chess(puzzle.fen);
    reported.current = false;
    usedHintRef.current = false;
    setFen(puzzle.fen);
    setIdx(0);
    setStatus('intro');
    setLastMove(null);
    setHintLevel(0);
    setFailed(false);
    setWaitingReply(false);
    setHistory([{ fen: puzzle.fen, lastMove: null, san: '' }]);
    setView(null);
    later(() => {
      apply(puzzle.moves[0]);
      setIdx(1);
      setStatus('playing');
    }, optsRef.current.startDelay ?? 650);
    return clearTimers;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [puzzle]);

  const onMove = useCallback(
    (from: string, to: string, promotion?: string) => {
      if (!puzzle || waitingReply || (status !== 'playing' && status !== 'wrong')) return;
      const expected = puzzle.moves[idx];
      const test = new Chess(chess.current.fen());
      let mv;
      try {
        mv = test.move({ from, to, promotion: promotion ?? (expected?.length === 5 && expected.slice(0, 4) === from + to ? expected[4] : undefined) });
      } catch {
        return;
      }
      const uci = moveToUci(mv);
      const ok = uci === expected || test.isCheckmate();
      if (!ok) {
        playSound('error');
        setFailed(true);
        setStatus(optsRef.current.failFast ? 'solved' : 'wrong');
        // das Brett springt von selbst zurück, weil sich die Stellung nicht ändert
        report(false);
        return;
      }
      apply(uci);
      optsRef.current.onCorrectMove?.();
      const next = idx + 1;
      if (next >= puzzle.moves.length || test.isCheckmate()) {
        setIdx(next);
        setStatus('solved');
        setHintLevel(0);
        if (!failed) playSound('success');
        report(!failed);
        return;
      }
      setStatus('playing');
      setHintLevel(0);
      setIdx(next);
      setWaitingReply(true);
      later(() => {
        apply(puzzle.moves[next]);
        setIdx(next + 1);
        setWaitingReply(false);
      }, optsRef.current.replyDelay ?? 380);
    },
    [puzzle, waitingReply, status, idx, failed, apply, report, later],
  );

  const showSolution = useCallback(() => {
    if (!puzzle || status === 'solved' || status === 'viewing') return;
    clearTimers();
    setWaitingReply(false);
    setFailed(true);
    report(false);
    setStatus('viewing');
    let i = idx;
    const step = () => {
      if (i >= puzzle.moves.length) {
        setStatus('solved');
        return;
      }
      apply(puzzle.moves[i]);
      i++;
      setIdx(i);
      later(step, 650);
    };
    step();
  }, [puzzle, status, idx, apply, report, clearTimers, later]);

  const hint = useCallback(() => {
    if (waitingReply || (status !== 'playing' && status !== 'wrong')) return;
    usedHintRef.current = true;
    setHintLevel((h) => Math.min(2, h + 1));
  }, [waitingReply, status]);

  const last = history.length - 1;
  const shown = view ?? last;
  const navigate = useCallback(
    (dir: 'prev' | 'next' | 'first' | 'last' | number) => {
      let n: number;
      if (typeof dir === 'number') n = dir;
      else if (dir === 'prev') n = shown - 1;
      else if (dir === 'next') n = shown + 1;
      else if (dir === 'first') n = 0;
      else n = last;
      n = Math.max(0, Math.min(last, n));
      if (n === shown) return;
      if (n > shown && history[n]?.san) moveSound(history[n].san);
      setView(n >= last ? null : n);
    },
    [shown, last, history],
  );

  const expectedMove = puzzle && !waitingReply && (status === 'playing' || status === 'wrong') ? puzzle.moves[idx] : undefined;
  const shapes = useMemo<DrawShape[]>(() => {
    if (!expectedMove || hintLevel < 2) return [];
    const { from, to } = parseUci(expectedMove);
    return [{ orig: from as Key, dest: to as Key, brush: 'paleBlue' }];
  }, [expectedMove, hintLevel]);
  const highlight = useMemo(() => {
    const m = new Map<Key, string>();
    if (expectedMove && hintLevel >= 1) m.set(expectedMove.slice(0, 2) as Key, 'hint-sq');
    return m;
  }, [expectedMove, hintLevel]);

  const viewing = view !== null;
  const shownFen = viewing ? history[view].fen : fen;
  return {
    fen: shownFen,
    liveFen: fen,
    lastMove: viewing ? history[view].lastMove : lastMove,
    viewing,
    shownIndex: shown,
    navigate,
    status,
    userColor,
    failed,
    hintLevel,
    history,
    shapes: viewing ? [] : shapes,
    highlight: viewing ? undefined : highlight,
    onMove,
    hint,
    showSolution,
    movable: !viewing && !waitingReply && (status === 'playing' || status === 'wrong') ? userColor : null,
    check: viewing ? new Chess(shownFen).inCheck() : chess.current.inCheck(),
    progress: puzzle ? Math.max(0, Math.floor((idx - 1) / 2)) / Math.max(1, Math.floor(puzzle.moves.length / 2)) : 0,
  };
}
