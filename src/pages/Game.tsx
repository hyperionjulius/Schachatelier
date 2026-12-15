import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chess, type Move } from 'chess.js';
import type { Key } from '@lichess-org/chessground/types';
import Board, { type DrawShape } from '../components/Board';
import Icon from '../components/Icon';
import MoveStrip from '../components/MoveStrip';
import { Captured, EvalBar, Modal } from '../components/ui';
import MoveFeedbackCard from '../components/MoveFeedbackCard';
import TutorDrawer from '../components/TutorDrawer';
import { Avatar } from './Play';
import { botById, chooseBotMove, say } from '../lib/bots';
import { formatEval, getEngine, lineToCp, winPercent, type EngineLine } from '../lib/engine';
import { classifyMoveFeedback, type MoveFeedbackData } from '../lib/moveFeedback';
import { uciLineToSan } from '../lib/chess';
import { findCourse, identifyOpening } from '../lib/openings';
import { lineSans } from '../lib/coursePgn';
import { useStore } from '../lib/store';
import { navigate, useRoute } from '../lib/router';
import { formatSan, gameOverReason, opposite, parseUci, START_FEN, turnColor, type Color } from '../lib/chess';
import { moveSound, playSound } from '../lib/sound';
import { checkAchievements } from '../lib/achievements';
import type { GameRecord } from '../lib/types';

type DeskFocus = 'balanced' | 'chat' | 'moves';

function readDeskFocus(): DeskFocus {
  try {
    const v = localStorage.getItem('atelier-desk-focus');
    if (v === 'balanced' || v === 'chat' || v === 'moves') return v;
  } catch {
    // ignore storage errors
  }
  return 'balanced';
}

function FocusSvg({ expanded, size = 14 }: { expanded: boolean; size?: number }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      {expanded ? (
        <>
          <path d="M4 14h6v6" />
          <path d="M20 10h-6V4" />
          <path d="M14 10 21 3" />
          <path d="M3 21l7-7" />
        </>
      ) : (
        <>
          <path d="M15 3h6v6" />
          <path d="M9 21H3v-6" />
          <path d="M21 3l-7 7" />
          <path d="M3 21l7-7" />
        </>
      )}
    </svg>
  );
}

interface Eval {
  cp: number;
  best: string;
  pv: string[];
}

interface PreviewState {
  fens: string[];
  sans: string[];
  lastMoves: ([string, string] | null)[];
  idx: number;
  label: string;
}

interface DrillState {
  fen: string;
  bestUci: string;
  bestSan: string;
  status: 'asking' | 'checking' | 'solved' | 'retry';
  triedFen?: string;
  triedLast?: [string, string] | null;
  note?: string;
}

function terminalEval(fen: string): number {
  const c = new Chess(fen);
  if (c.isCheckmate()) return c.turn() === 'w' ? -10000 : 10000;
  return 0;
}

export function parseTc(tc: string): { base: number; inc: number } | null {
  // „+“ wird in Adressen gern zu einem Leerzeichen – beides akzeptieren
  const m = tc.match(/^(\d+(?:\.\d+)?)[+ ](\d+)$/);
  if (!m) return null;
  return { base: +m[1] * 60_000, inc: +m[2] * 1000 };
}

/** Link zu einer Bot-Partie mit sauber kodierten Parametern */
export function gameLink(botId: string, o: { color: string; tc: string; assist: boolean; course?: string | null; fen?: string; resume?: boolean }) {
  const q = new URLSearchParams({ color: o.color, tc: o.tc, assist: o.assist ? '1' : '0' });
  if (o.course) q.set('course', o.course);
  if (o.fen) q.set('fen', o.fen);
  if (o.resume) q.set('resume', '1');
  else q.set('r', Date.now().toString(36));
  return `/play/${botId}?${q.toString()}`;
}

function fmtClock(ms: number) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  if (ms < 10_000) return `0:${(Math.max(0, ms) / 1000).toFixed(1).padStart(4, '0')}`;
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export default function Game({ botId }: { botId: string }) {
  const { query } = useRoute();
  const courseId = query.get('course');
  const course = courseId ? findCourse(courseId) : undefined;
  const tc = (query.get('tc') ?? 'none').replace(' ', '+');
  const assist = query.get('assist') === '1' || !!course;
  const notation = useStore((s) => s.settings.notation);
  // Unterbrochene Partie fortsetzen
  const [resume] = useState(() => {
    const a = useStore.getState().activeGame;
    return query.get('resume') === '1' && a && a.botId === botId ? a : null;
  });
  const [bot] = useState(() => botById(botId, resume?.botElo ?? useStore.getState().playElo.r));
  // Optional: Partie ab einer beliebigen Stellung (aus Analyse oder Aufgaben)
  const [startFen] = useState(() => {
    if (resume) return resume.startFen;
    const f = query.get('fen');
    if (!f || course) return START_FEN;
    try {
      return new Chess(f).fen();
    } catch {
      return START_FEN;
    }
  });
  const [myColor] = useState<Color>(() => {
    if (resume) return resume.userColor;
    const c = query.get('color');
    if (c === 'black' || c === 'white') return c;
    return course ? course.side : 'white';
  });
  const courseLines = useMemo(() => course?.lines.map((l) => lineSans(l.pgn)) ?? null, [course]);

  const game = useRef<Chess>(null as unknown as Chess);
  if (!game.current) {
    game.current = new Chess(startFen);
    for (const s of resume?.sans ?? []) {
      try {
        game.current.move(s);
      } catch {
        break;
      }
    }
  }
  const [version, setVersion] = useState(0);
  const seq = useRef(0); // erhöht sich bei jedem Zug/Zurücknehmen
  const [viewPly, setViewPly] = useState<number | null>(null);
  const [over, setOver] = useState<{ result: GameRecord['result']; reason: string } | null>(null);
  const [showResult, setShowResult] = useState(false);
  const [thinking, setThinking] = useState(false);
  const [chat, setChat] = useState<string>(() => say(bot.greet));
  const [coach, setCoach] = useState<{ kind: 'blunder' | 'deviation' | 'info' | 'good'; title: string; text: string; arrow?: string; blocking?: boolean } | null>(null);
  const [hintShapes, setHintShapes] = useState<DrawShape[]>([]);
  const [opening, setOpening] = useState('');
  const [showEval, setShowEval] = useState(false);
  const [currentEval, setCurrentEval] = useState<Eval | null>(null);
  const [moveFeedback, setMoveFeedback] = useState<MoveFeedbackData | null>(null);
  const [feedbackLoading, setFeedbackLoading] = useState(false);
  const [deeperLoading, setDeeperLoading] = useState(false);
  const [tutorOpen, setTutorOpen] = useState(false);
  const [tutorPrompt, setTutorPrompt] = useState<string | null>(null);
  const [preview, setPreview] = useState<PreviewState | null>(null);
  const [drill, setDrill] = useState<DrillState | null>(null);
  const [deskFocus, setDeskFocus] = useState<DeskFocus>(readDeskFocus);
  const setFocus = (v: DeskFocus) => {
    setDeskFocus(v);
    try {
      localStorage.setItem('atelier-desk-focus', v);
    } catch {
      // ignore storage errors
    }
  };
  const [confirmResign, setConfirmResign] = useState(false);
  const [eloChange, setEloChange] = useState<{ before: number; after: number } | null>(null);
  const [gameId] = useState(() => resume?.id ?? `g${Date.now()}`);
  const evalCache = useRef(new Map<string, Eval>());
  const saved = useRef(false);
  const tcParsed = useMemo(() => parseTc(tc), [tc]);
  const clocks = useRef<{ white: number; black: number }>(resume?.clocks ?? { white: tcParsed?.base ?? 0, black: tcParsed?.base ?? 0 });
  const lastTick = useRef(Date.now());
  const [, setTick] = useState(0);

  const history = useMemo(() => game.current.history({ verbose: true }) as Move[], [version]);
  const fens = useMemo(() => [startFen, ...history.map((m) => m.after)], [history, startFen]);
  const sans = history.map((m) => m.san);
  const fen = fens[fens.length - 1];
  const turn = turnColor(fen);
  const botColor = opposite(myColor);
  const shownPly = viewPly ?? fens.length - 1;
  const shownFen = fens[shownPly];
  const shownLast: [string, string] | null = shownPly > 0 ? [history[shownPly - 1].from, history[shownPly - 1].to] : null;

  const evalFen = useCallback(async (f: string, depth = 12): Promise<Eval> => {
    const hit = evalCache.current.get(f);
    if (hit) return hit;
    const r = await getEngine('analysis').search(f, { depth });
    const l = r.lines[0];
    const e: Eval = { cp: l ? lineToCp(l) : terminalEval(f), best: r.bestmove, pv: l?.pv ?? [] };
    evalCache.current.set(f, e);
    return e;
  }, []);

  const myWin = (cp: number) => (myColor === 'white' ? winPercent(cp) : 100 - winPercent(cp));

  const finish = useCallback(
    (result: GameRecord['result'], reason: string) => {
      if (saved.current) return;
      saved.current = true;
      setOver({ result, reason });
      setCoach(null);
      setHintShapes([]);
      setPreview(null);
      setDrill(null);
      getEngine('bot').stop();
      const st = useStore.getState();
      const before = Math.round(st.playElo.r);
      const userWon = (result === '1-0') === (myColor === 'white') && result !== '1/2-1/2';
      const draw = result === '1/2-1/2';
      const record: GameRecord = {
        id: gameId,
        date: Date.now(),
        botId: bot.id,
        botName: bot.name,
        botElo: bot.elo,
        userColor: myColor,
        result,
        reason,
        startFen,
        sans: game.current.history(),
        opening,
        timeControl: tc,
        courseId: courseId ?? undefined,
      };
      st.saveGame(record);
      setEloChange({ before, after: Math.round(useStore.getState().playElo.r) });
      if (userWon) {
        playSound('victory');
        setChat(say(bot.lose));
      } else if (draw) {
        playSound('notify');
        setChat('Remis – gut gekämpft!');
      } else {
        playSound('defeat');
        setChat(say(bot.win));
      }
      checkAchievements();
      setTimeout(() => setShowResult(true), 700);
    },
    [bot, myColor, gameId, opening, tc, courseId, startFen],
  );

  const afterMove = useCallback(
    (mv: Move) => {
      seq.current++;
      if (tcParsed) {
        const mover = mv.color === 'w' ? 'white' : 'black';
        clocks.current[mover] += tcParsed.inc;
        lastTick.current = Date.now();
      }
      moveSound(mv.san);
      setViewPly(null);
      setPreview(null);
      setDrill(null);
      setHintShapes([]);
      setVersion((v) => v + 1);
      const end = gameOverReason(game.current);
      if (end) finish(end.result as GameRecord['result'], end.reason);
    },
    [tcParsed, finish],
  );

  // ---------- Bot zieht ----------
  useEffect(() => {
    if (over || turn !== botColor || coach?.blocking) return;
    const mySeq = seq.current;
    setThinking(true);
    const started = Date.now();
    const hist = game.current.history();
    void chooseBotMove(fen, hist, bot, courseLines ?? undefined, startFen !== START_FEN).then((uci) => {
      const minDelay = bot.elo >= 3000 ? 120 : 140 + Math.random() * 160;
      const wait = Math.max(0, minDelay - (Date.now() - started));
      setTimeout(() => {
        if (seq.current !== mySeq || saved.current || !uci) {
          setThinking(false);
          return;
        }
        const { from, to, promotion } = parseUci(uci);
        let mv: Move;
        try {
          mv = game.current.move({ from, to, promotion });
        } catch {
          setThinking(false);
          return;
        }
        setThinking(false);
        afterMove(mv);
      }, wait);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version, over, coach?.blocking]);

  // Hintergrundanalyse für Tipps, Warnungen und Remisangebote (pausiert, solange der Bot zieht, damit WASM nicht konkurriert)
  useEffect(() => {
    if (over || turn === botColor) return;
    let alive = true;
    void evalFen(fen, 10).then((e) => alive && setCurrentEval(e));
    return () => {
      alive = false;
    };
  }, [fen, over, turn, botColor, evalFen]);

  useEffect(() => {
    void identifyOpening(fens).then((o) => o && setOpening(o.name));
  }, [fens]);

  // ---------- Tastatur für Preview & Drill ----------
  useEffect(() => {
    if (!preview && !drill) return;
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.key === 'Escape') {
        setPreview(null);
        setDrill(null);
      } else if (preview && e.key === 'ArrowLeft') {
        e.preventDefault();
        setPreview((p) => (p ? { ...p, idx: Math.max(0, p.idx - 1) } : null));
      } else if (preview && e.key === 'ArrowRight') {
        e.preventDefault();
        setPreview((p) => (p ? { ...p, idx: Math.min(p.fens.length - 1, p.idx + 1) } : null));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [preview, drill]);

  // ---------- Uhr ----------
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
  }, [tcParsed, over, finish]);

  // ---------- Zwischenstand speichern, damit die Partie nach dem Verlassen weitergeht ----------
  const saveActive = useCallback(() => {
    if (saved.current) return;
    const sansNow = game.current.history();
    if (!sansNow.length) return;
    useStore.getState().setActiveGame({
      id: gameId,
      botId: bot.id,
      botElo: bot.elo,
      userColor: myColor,
      tc,
      assist,
      courseId: courseId ?? undefined,
      startFen,
      sans: sansNow,
      clocks: tcParsed ? { ...clocks.current } : undefined,
      updatedAt: Date.now(),
    });
  }, [gameId, bot, myColor, tc, assist, courseId, startFen, tcParsed]);

  useEffect(() => {
    saveActive();
  }, [version, saveActive]);

  useEffect(() => {
    const onHide = () => document.visibilityState === 'hidden' && saveActive();
    document.addEventListener('visibilitychange', onHide);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      saveActive();
    };
  }, [saveActive]);

  // ---------- Nutzerzug ----------
  const onMove = useCallback(
    async (from: string, to: string, promotion?: string) => {
      if (over || viewPly !== null || coach?.blocking) return;
      if (turnColor(game.current.fen()) !== myColor) return;
      const fenBefore = game.current.fen();
      const histBefore = game.current.history();
      let mv: Move;
      try {
        mv = game.current.move({ from, to, promotion });
      } catch {
        return;
      }
      setCoach(null);

      // Repertoire-Abgleich im Kursmodus
      if (courseLines) {
        const ply = histBefore.length;
        const matching = courseLines.filter((l) => l.length > ply && histBefore.every((s, i) => l[i] === s));
        if (matching.length) {
          const expected = [...new Set(matching.map((l) => l[ply]))];
          if (!expected.includes(mv.san)) {
            setCoach({ kind: 'deviation', title: 'Repertoire verlassen', text: `Vorgesehen war ${expected.map((e) => formatSan(e, notation)).join(' oder ')}. Willst du den Zug zurücknehmen?` });
          } else {
            const cont = matching.filter((l) => l[ply] === mv.san && l.length > ply + 1);
            if (!cont.length) setCoach({ kind: 'info', title: 'Ende deiner Vorbereitung', text: 'Bis hierhin hast du perfekt nach Repertoire gespielt. Ab jetzt bist du auf dich gestellt!' });
          }
        }
      }

      const blockingCheck = assist && !gameOverReason(game.current);
      if (blockingCheck) {
        // Bot wartet, bis die Fehlerprüfung durch ist
        setCoach((c) => c ?? { kind: 'info', title: '', text: '', blocking: true });
      }
      afterMove(mv);
      if (!blockingCheck) {
        // Reaktion im Chat ohne Lernmodus
        if (Math.random() < 0.6) {
          const [b, a] = await Promise.all([evalFen(fenBefore, 10), evalFen(game.current.fen(), 10)]);
          if (myWin(b.cp) - myWin(a.cp) > 25) setChat(say(bot.onBlunder));
        }
        return;
      }
      const mySeq = seq.current;
      setFeedbackLoading(true);
      const afterFen = game.current.fen();
      const [b, a] = await Promise.all([evalFen(fenBefore, 12), evalFen(afterFen, 12)]);
      if (seq.current !== mySeq) {
        setFeedbackLoading(false);
        return;
      }
      const beforeLine: EngineLine = { multipv: 1, depth: 12, cp: b.cp, pv: b.pv };
      const afterLine: EngineLine = { multipv: 1, depth: 12, cp: a.cp, pv: a.pv };
      const fb = classifyMoveFeedback({
        beforeFen: fenBefore,
        afterFen,
        playedUci: from + to + (promotion ?? ''),
        playedSan: mv.san,
        beforeLines: [beforeLine],
        afterLines: [afterLine],
        playerColor: myColor,
      });
      setMoveFeedback(fb);
      setFeedbackLoading(false);
      const drop = myWin(b.cp) - myWin(a.cp);
      if (drop >= 18 && myWin(a.cp) < 75) {
        playSound('error');
        const reply = a.pv[0];
        setCoach({
          kind: 'blunder',
          title: drop >= 30 ? 'Vorsicht – das ist ein grober Fehler!' : 'Hm, dieser Zug hat ein Problem.',
          text: reply ? 'Der rote Pfeil zeigt, wie der Gegner das ausnutzen kann. Möchtest du den Zug zurücknehmen?' : 'Möchtest du den Zug zurücknehmen?',
          arrow: reply,
          blocking: true,
        });
      } else {
        setCoach((c) => (c?.blocking && c.kind === 'info' && !c.title ? null : c));
        if (drop < 1 && b.best && b.best.slice(0, 4) === from + to && Math.random() < 0.25 && game.current.history().length > 10) setChat(say(bot.onGood));
      }
    },
    [over, viewPly, coach, myColor, courseLines, assist, afterMove, evalFen, notation, bot],
  );

  // ---------- Nicht-destruktiver "Stellung selbst lösen" Drill ----------
  const startDrill = useCallback((fb: MoveFeedbackData) => {
    setPreview(null);
    setDrill({
      fen: fb.beforeFen,
      bestUci: fb.bestUci,
      bestSan: fb.bestSan,
      status: 'asking',
    });
  }, []);

  const onDrillMove = useCallback(
    async (from: string, to: string, promotion?: string) => {
      if (!drill || drill.status !== 'asking') return;
      const temp = new Chess(drill.fen);
      let mv: Move;
      try {
        mv = temp.move({ from, to, promotion });
      } catch {
        return;
      }
      moveSound(mv.san);
      const playedUci = from + to + (promotion ?? '');
      const triedFen = temp.fen();
      const triedLast: [string, string] = [mv.from, mv.to];

      if (playedUci === drill.bestUci) {
        setDrill({
          ...drill,
          status: 'solved',
          triedFen,
          triedLast,
          note: `Stark gefunden – ${formatSan(mv.san, notation)} ist der stärkste Zug.`,
        });
        return;
      }

      setDrill({
        ...drill,
        status: 'checking',
        triedFen,
        triedLast,
        note: 'Prüfe deinen Zug…',
      });

      const [beforeEval, afterEval] = await Promise.all([evalFen(drill.fen, 12), evalFen(triedFen, 12)]);
      const sign = myColor === 'white' ? 1 : -1;
      const loss = Math.max(0, Math.round(sign * (beforeEval.cp - afterEval.cp)));

      setDrill((cur) => {
        if (!cur || cur.triedFen !== triedFen) return cur;
        if (loss <= 35) {
          return {
            ...cur,
            status: 'solved',
            note: `Gute Lösung – ${formatSan(mv.san, notation)} ist praktisch gleichwertig zu ${cur.bestSan}.`,
          };
        }
        const lossText = (loss / 100).toFixed(2).replace('.', ',');
        return {
          ...cur,
          status: 'retry',
          note: `${formatSan(mv.san, notation)} verliert ${lossText} – versuch es noch einmal (stärker: ${cur.bestSan}).`,
        };
      });
    },
    [drill, evalFen, myColor, notation],
  );

  // ---------- Nicht-destruktive Varianten-Vorschau ----------
  const startPreview = useCallback(
    (uciMoves: string[], label: string, baseFen: string) => {
      if (!uciMoves.length) return;
      try {
        const temp = new Chess(baseFen);
        const pFens: string[] = [baseFen];
        const pSans: string[] = [''];
        const pLast: ([string, string] | null)[] = [null];
        for (const u of uciMoves.slice(0, 12)) {
          const parsed = parseUci(u);
          let m: Move;
          try {
            m = temp.move(parsed);
          } catch {
            break;
          }
          pFens.push(temp.fen());
          pSans.push(formatSan(m.san, notation));
          pLast.push([m.from, m.to]);
        }
        if (pFens.length <= 1) return;
        setDrill(null);
        setPreview({
          fens: pFens,
          sans: pSans,
          lastMoves: pLast,
          idx: 1,
          label,
        });
      } catch {
        // ignore invalid FEN
      }
    },
    [notation],
  );

  const takeback = () => {
    getEngine('bot').stop();
    seq.current++;
    setThinking(false);
    // so weit zurück, bis der Nutzer wieder am Zug ist
    if (!game.current.history().length) return;
    game.current.undo();
    if (turnColor(game.current.fen()) !== myColor && game.current.history().length) game.current.undo();
    setCoach(null);
    setPreview(null);
    setDrill(null);
    setHintShapes([]);
    setVersion((v) => v + 1);
  };

  const continueAnyway = () => setCoach(null);

  const showHint = async () => {
    const e = await evalFen(fen, 14);
    if (!e.best) return;
    const { from, to } = parseUci(e.best);
    setHintShapes([{ orig: from as Key, dest: to as Key, brush: 'paleGreen' }]);
  };

  const checkDeeper = async () => {
    setDeeperLoading(true);
    try {
      const r = await getEngine('analysis').search(shownFen, { depth: 18, multipv: 2 });
      const top = r.lines[0];
      if (top) {
        const e: Eval = { cp: lineToCp(top), best: r.bestmove, pv: top.pv };
        evalCache.current.set(shownFen, e);
        setCurrentEval(e);
        if (top.pv[0]) {
          const { from, to } = parseUci(top.pv[0]);
          setHintShapes([{ orig: from as Key, dest: to as Key, brush: 'paleBlue' }]);
        }
      }
    } finally {
      setDeeperLoading(false);
    }
  };

  const tutorLines = useMemo(() => {
    if (!currentEval?.pv.length) return [];
    const line: EngineLine = { multipv: 1, depth: 12, cp: currentEval.cp, pv: currentEval.pv };
    return [
      {
        uci: currentEval.pv.slice(0, 8),
        san: uciLineToSan(shownFen, currentEval.pv, 8),
        scoreText: formatEval(line),
        cp: currentEval.cp,
      },
    ];
  }, [currentEval, shownFen]);

  const offerDraw = async () => {
    const e = await evalFen(fen, 12);
    const plies = game.current.history().length;
    if (plies >= 50 && Math.abs(e.cp) < 70) {
      setChat('Einverstanden – Remis.');
      finish('1/2-1/2', 'Remis vereinbart');
    } else setChat(plies < 50 ? 'Remis? Wir haben doch gerade erst angefangen!' : 'Nein danke, ich spiele weiter.');
  };

  const resign = () => {
    setConfirmResign(false);
    finish(myColor === 'white' ? '0-1' : '1-0', 'Aufgabe');
  };

  const coachShapes: DrawShape[] = coach?.arrow ? [{ orig: coach.arrow.slice(0, 2) as Key, dest: coach.arrow.slice(2, 4) as Key, brush: 'threat' }] : [];
  const userWon = over && over.result !== '1/2-1/2' && (over.result === '1-0') === (myColor === 'white');
  const lowTime = (c: Color) => tcParsed && clocks.current[c] < 20_000;

  const boardFen = drill ? (drill.triedFen ?? drill.fen) : preview ? preview.fens[preview.idx] : shownFen;
  const boardLast = drill ? (drill.triedLast ?? null) : preview ? preview.lastMoves[preview.idx] : shownLast;
  const boardMovable: Color | null = drill
    ? drill.status === 'asking'
      ? myColor
      : null
    : preview
      ? null
      : over || viewPly !== null || coach?.blocking
        ? null
        : myColor;
  const boardShapes = drill || preview ? [] : [...hintShapes, ...coachShapes];
  const positionLabel = sans.length ? `Nach ${formatSan(sans[sans.length - 1], notation)}` : 'Startstellung';

  const Strip = ({ color, isBot }: { color: Color; isBot: boolean }) => (
    <div className="player-strip">
      {isBot ? (
        <Avatar bot={bot} />
      ) : (
        <div className="avatar" style={{ background: 'var(--panel-3)', color: 'var(--text-2)' }}>
          <Icon name="user" size={16} />
        </div>
      )}
      <div className="grow">
        <div className="row" style={{ gap: 8 }}>
          <span className="name">{isBot ? bot.name : useStore.getState().profile.name || 'Du'}</span>
          <span className="sub">({isBot ? bot.elo : Math.round(useStore.getState().playElo.r)})</span>
          {isBot && thinking && <span className="spinner" style={{ width: 14, height: 14 }} />}
        </div>
        <Captured fen={boardFen} color={color} />
      </div>
      {tcParsed && <div className={`clock ${turn === color && !over ? 'active' : ''} ${lowTime(color) ? 'low' : ''}`}>{fmtClock(clocks.current[color])}</div>}
    </div>
  );

  return (
    <div className="page-studio">
      <div className="desk" data-focus={deskFocus}>
        <div className="desk-tutor">
          <TutorDrawer
            mode="docked"
            open={true}
            onClose={() => {}}
            fen={shownFen}
            lines={tutorLines}
            opening={opening || undefined}
            moveComparison={moveFeedback}
            sessionKey={gameId}
            focused={deskFocus === 'chat'}
            onToggleFocus={() => setFocus(deskFocus === 'chat' ? 'balanced' : 'chat')}
            hasMove={sans.length > 0}
            positionLabel={positionLabel}
            onPreviewLine={(uci, label) => startPreview(uci, label || 'Tutor-Variante', shownFen)}
            initialQuestion={tutorOpen ? null : tutorPrompt}
            onConsumeInitialQuestion={() => setTutorPrompt(null)}
          />
        </div>

        <div className="desk-stage">
          <div className="desk-stage-inner">
            {preview && (
              <div className="return-line">
                <div className="row" style={{ gap: 8, minWidth: 0 }}>
                  <span className="small" style={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    Variante am Brett: {preview.label}
                  </span>
                  <span className="tiny muted" style={{ fontVariantNumeric: 'tabular-nums', flexShrink: 0 }}>
                    {preview.idx}/{preview.fens.length - 1}
                    {preview.sans[preview.idx] ? ` · ${preview.sans[preview.idx]}` : ''}
                  </span>
                </div>
                <div className="row" style={{ gap: 4, flexShrink: 0 }}>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    disabled={preview.idx <= 0}
                    onClick={() => setPreview((p) => (p ? { ...p, idx: Math.max(0, p.idx - 1) } : null))}
                    aria-label="Vorheriger Variantenzug"
                  >
                    <Icon name="left" size={14} />
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    disabled={preview.idx >= preview.fens.length - 1}
                    onClick={() => setPreview((p) => (p ? { ...p, idx: Math.min(p.fens.length - 1, p.idx + 1) } : null))}
                    aria-label="Nächster Variantenzug"
                  >
                    <Icon name="right" size={14} />
                  </button>
                  <button type="button" className="btn btn-sm" onClick={() => setPreview(null)}>
                    Zurück zur Partie (Esc)
                  </button>
                </div>
              </div>
            )}

            {drill && (
              <div className="return-line">
                <span className="small" style={{ fontWeight: 550 }}>
                  Stellung selbst lösen · {drill.note || 'Finde den besseren Zug'}
                </span>
                <div className="row" style={{ gap: 6, flexShrink: 0 }}>
                  {drill.status === 'retry' && (
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() =>
                        setDrill((d) =>
                          d ? { ...d, status: 'asking', triedFen: undefined, triedLast: null, note: undefined } : null,
                        )
                      }
                    >
                      Nochmal
                    </button>
                  )}
                  <button type="button" className="btn btn-sm" onClick={() => setDrill(null)}>
                    Zurück zur Partie (Esc)
                  </button>
                </div>
              </div>
            )}

            <Strip color={botColor} isBot />
            <div className="board-row">
              {showEval && assist && <EvalBar line={currentEval ? { cp: currentEval.cp } : undefined} orientation={myColor} />}
              <div className={`board-size ${showEval && assist ? '' : 'no-eval'}`}>
                <Board
                  fen={boardFen}
                  orientation={myColor}
                  movable={boardMovable}
                  lastMove={boardLast}
                  check={new Chess(boardFen).inCheck()}
                  onMove={drill ? (f, t, p) => void onDrillMove(f, t, p) : onMove}
                  onNavigate={(d) => {
                    if (preview) {
                      setPreview((p) =>
                        p
                          ? {
                              ...p,
                              idx: d === 'prev' ? Math.max(0, p.idx - 1) : Math.min(p.fens.length - 1, p.idx + 1),
                            }
                          : null,
                      );
                      return;
                    }
                    if (drill) return;
                    setViewPly(d === 'prev' ? Math.max(0, shownPly - 1) : shownPly + 1 >= fens.length - 1 ? null : shownPly + 1);
                  }}
                  premovable={!assist && !preview && !drill}
                  shapes={boardShapes}
                />
              </div>
            </div>
            <Strip color={myColor} isBot={false} />
            <MoveStrip
              className="only-mobile"
              startFen={startFen}
              sans={sans}
              shown={shownPly}
              onSelect={(i) => {
                setPreview(null);
                setDrill(null);
                setViewPly(i >= fens.length - 1 ? null : Math.max(0, i));
              }}
            />
          </div>
        </div>

        <div className="desk-moves">
          <div className="side-heading">
            <div className="col" style={{ gap: 2, minWidth: 0 }}>
              <h3 style={{ fontSize: 15, margin: 0 }}>Züge</h3>
              {opening && (
                <span className="tiny muted" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {opening}
                </span>
              )}
            </div>
            <button
              type="button"
              className={`btn btn-ghost btn-icon btn-sm ${deskFocus === 'moves' ? 'on' : ''}`}
              onClick={() => setFocus(deskFocus === 'moves' ? 'balanced' : 'moves')}
              title={deskFocus === 'moves' ? 'Standardansicht' : 'Zugliste vergrößern'}
              aria-label={deskFocus === 'moves' ? 'Zugliste verkleinern' : 'Zugliste vergrößern'}
              aria-pressed={deskFocus === 'moves'}
            >
              <FocusSvg expanded={deskFocus === 'moves'} size={14} />
            </button>
          </div>

          {assist && (moveFeedback || feedbackLoading) && (
            <MoveFeedbackCard
              feedback={moveFeedback}
              loading={feedbackLoading}
              deeperLoading={deeperLoading}
              onRetryPosition={moveFeedback ? () => startDrill(moveFeedback) : undefined}
              onAskWhy={(fb) => {
                setTutorPrompt(`Warum war ${fb.playedSan} ${fb.label.toLowerCase()} und was spricht für ${fb.bestSan || 'die Alternative'}?`);
                if (window.innerWidth < 1180) setTutorOpen(true);
              }}
              onDeeper={() => void checkDeeper()}
              onPreviewLine={(uci, label, baseFen) => startPreview(uci, label, baseFen)}
            />
          )}

          {coach && coach.title && (
            <div className={`feedback ${coach.kind === 'blunder' ? 'bad' : coach.kind === 'deviation' ? 'warn' : 'info'} fade-in`} style={{ flexDirection: 'column', alignItems: 'stretch' }}>
              <div className="row">
                <div className="icon">
                  {coach.kind === 'blunder' ? '!' : coach.kind === 'deviation' ? <Icon name="book" size={16} /> : <Icon name="check" size={16} />}
                </div>
                <div>
                  <h3>{coach.title}</h3>
                  <p>{coach.text}</p>
                </div>
              </div>
              {(coach.kind === 'blunder' || coach.kind === 'deviation') && (
                <div className="row" style={{ marginTop: 10 }}>
                  <button className="btn btn-primary grow" onClick={takeback}>
                    <Icon name="undo" /> Zurücknehmen
                  </button>
                  <button className="btn grow" onClick={continueAnyway}>
                    Weiterspielen
                  </button>
                </div>
              )}
            </div>
          )}

          <div className="only-desktop desk-scroll" style={{ display: 'flex', flexDirection: 'column', minHeight: 0, flex: '1 1 0' }}>
            <div className="moves" style={{ flex: 1, minHeight: 0, border: 0, borderRadius: 0, background: 'transparent' }}>
              <div className="moves-grid">
                <div className="num tiny dim" style={{ fontWeight: 600 }}>Nr.</div>
                <div className="tiny dim" style={{ fontWeight: 600, padding: '2px 6px' }}>Weiß</div>
                <div className="tiny dim" style={{ fontWeight: 600, padding: '2px 6px' }}>Schwarz</div>
                {Array.from({ length: Math.ceil(sans.length / 2) }, (_, i) => (
                  <div key={i} style={{ display: 'contents' }}>
                    <div className="num">{i + 1}.</div>
                    {[0, 1].map((k) => {
                      const ply = i * 2 + k + 1;
                      if (ply > sans.length) return <div key={k} />;
                      return (
                        <div
                          key={k}
                          className={`mv ${!preview && !drill && shownPly === ply ? 'active' : ''}`}
                          onClick={() => {
                            setPreview(null);
                            setDrill(null);
                            setViewPly(ply === fens.length - 1 ? null : ply);
                          }}
                        >
                          {formatSan(sans[ply - 1], notation)}
                        </div>
                      );
                    })}
                  </div>
                ))}
              </div>
              {!sans.length && (
                <div className="small muted" style={{ padding: '12px 10px' }}>
                  {myColor === 'white' ? 'Du bist am Zug.' : `${bot.name} zieht …`}
                </div>
              )}
            </div>
          </div>

          {course && (
            <div className="tiny muted row" style={{ gap: 6, padding: '8px 14px', borderTop: '1px solid var(--line)', flex: 'none' }}>
              <Icon name="book" size={13} />
              <span>
                Repertoire: <b style={{ color: 'var(--text)' }}>{course.name}</b>
              </span>
            </div>
          )}
          {chat && (
            <div className="tiny muted" style={{ padding: '6px 14px', borderTop: '1px solid var(--line)', flex: 'none', lineHeight: 1.4 }}>
              <span style={{ color: 'var(--text-2)', fontWeight: 600 }}>{bot.name}:</span> {chat}
            </div>
          )}
          {opening && <div className="tiny dim only-mobile" style={{ padding: '4px 12px' }}>{opening}</div>}

          <div className="desk-footer">
            <div className="nav-buttons only-desktop" style={{ marginBottom: 8 }}>
              <button
                className="btn btn-sm btn-ghost"
                onClick={() => {
                  setPreview(null);
                  setDrill(null);
                  setViewPly(0);
                }}
                aria-label="Anfang"
              >
                <Icon name="first" size={14} />
              </button>
              <button
                className="btn btn-sm btn-ghost"
                onClick={() => {
                  setPreview(null);
                  setDrill(null);
                  setViewPly(Math.max(0, shownPly - 1));
                }}
                aria-label="Zurück"
              >
                <Icon name="left" size={14} />
              </button>
              <button
                className="btn btn-sm btn-ghost"
                onClick={() => {
                  setPreview(null);
                  setDrill(null);
                  setViewPly(shownPly + 1 >= fens.length - 1 ? null : shownPly + 1);
                }}
                aria-label="Vor"
              >
                <Icon name="right" size={14} />
              </button>
              <button
                className="btn btn-sm btn-ghost"
                onClick={() => {
                  setPreview(null);
                  setDrill(null);
                  setViewPly(null);
                }}
                aria-label="Ende"
              >
                <Icon name="last" size={14} />
              </button>
            </div>
            {!over ? (
              <div className="row wrap" style={{ gap: 6 }}>
                {assist && (
                  <>
                    <button className="btn btn-sm" onClick={() => void showHint()} disabled={turn !== myColor}>
                      <Icon name="bulb" size={14} /> Tipp
                    </button>
                    <button className="btn btn-sm" onClick={takeback} disabled={!history.length}>
                      <Icon name="undo" size={14} /> Zurück
                    </button>
                    <button className={`btn btn-sm ${showEval ? 'btn-primary' : ''}`} onClick={() => setShowEval((v) => !v)}>
                      <Icon name="chart" size={14} /> Eval
                    </button>
                  </>
                )}
                <button className="btn btn-sm only-narrow" onClick={() => setTutorOpen(true)}>
                  <Icon name="bulb" size={14} /> Tutor
                </button>
                <button className="btn btn-sm btn-ghost" onClick={() => void offerDraw()}>
                  Remis
                </button>
                <button className="btn btn-sm btn-ghost" style={{ color: 'var(--red)' }} onClick={() => setConfirmResign(true)}>
                  Aufgeben
                </button>
              </div>
            ) : (
              <div className="col" style={{ gap: 6 }}>
                <button className="btn btn-primary btn-sm" style={{ width: '100%' }} onClick={() => navigate(`/review/${gameId}`)}>
                  <Icon name="search" size={14} /> Partie analysieren
                </button>
                <div className="row" style={{ gap: 6 }}>
                  <button className="btn btn-sm grow" onClick={() => navigate(gameLink(bot.id, { color: myColor === 'white' ? 'black' : 'white', tc, assist, course: courseId }))}>
                    <Icon name="refresh" size={14} /> Revanche
                  </button>
                  <button className="btn btn-sm grow" onClick={() => navigate('/play')}>
                    Gegner
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {confirmResign && (
        <Modal onClose={() => setConfirmResign(false)}>
          <h2>Wirklich aufgeben?</h2>
          <p className="muted" style={{ margin: '10px 0 18px' }}>
            Tipp: Auch schlechte Stellungen lassen sich manchmal noch halten.
          </p>
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <button className="btn" onClick={() => setConfirmResign(false)}>
              Weiterspielen
            </button>
            <button className="btn btn-danger" onClick={resign}>
              Aufgeben
            </button>
          </div>
        </Modal>
      )}

      {showResult && over && (
        <Modal onClose={() => setShowResult(false)}>
          <div style={{ textAlign: 'center' }}>
            <div style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 56, height: 56, borderRadius: 999, background: 'var(--panel-2)', border: '1px solid var(--line)', color: userWon ? 'var(--accent)' : 'var(--text-2)', marginBottom: 10 }}>
              <Icon name={userWon ? 'trophy' : over.result === '1/2-1/2' ? 'handshake' : 'sword'} size={28} />
            </div>
            <h2 style={{ fontSize: 26 }}>{userWon ? 'Du hast gewonnen!' : over.result === '1/2-1/2' ? 'Remis' : `${bot.name} gewinnt`}</h2>
            <p className="muted">
              {over.reason} · {over.result.replace('1/2-1/2', '½–½')}
            </p>
            {eloChange && (
              <div className="row" style={{ justifyContent: 'center', margin: '16px 0', gap: 8 }}>
                <span className="muted small">Spielstärke</span>
                <b style={{ fontSize: 20 }}>{eloChange.after}</b>
                <span className={eloChange.after >= eloChange.before ? 'up' : 'down'} style={{ fontWeight: 800 }}>
                  {eloChange.after >= eloChange.before ? '+' : ''}
                  {eloChange.after - eloChange.before}
                </span>
              </div>
            )}
            <p className="small muted" style={{ marginBottom: 18 }}>
              Die Analyse zeigt dir die entscheidenden Momente – und macht deine Fehler zu persönlichen Trainingsaufgaben.
            </p>
            <div className="col">
              <button className="btn btn-primary btn-lg" onClick={() => navigate(`/review/${gameId}`)}>
                <Icon name="search" /> Partie analysieren
              </button>
              <button className="btn" onClick={() => setShowResult(false)}>
                Brett ansehen
              </button>
            </div>
          </div>
        </Modal>
      )}
      <TutorDrawer
        mode="drawer"
        open={tutorOpen}
        onClose={() => setTutorOpen(false)}
        fen={shownFen}
        lines={tutorLines}
        opening={opening || undefined}
        moveComparison={moveFeedback}
        sessionKey={gameId}
        hasMove={sans.length > 0}
        positionLabel={positionLabel}
        onPreviewLine={(uci, label) => {
          setTutorOpen(false);
          startPreview(uci, label || 'Tutor-Variante', shownFen);
        }}
        initialQuestion={tutorOpen ? tutorPrompt : null}
        onConsumeInitialQuestion={() => setTutorPrompt(null)}
      />
    </div>
  );
}
