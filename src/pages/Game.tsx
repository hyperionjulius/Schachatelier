import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chess, type Move } from 'chess.js';
import type { Key } from '@lichess-org/chessground/types';
import Board, { type DrawShape } from '../components/Board';
import MoveStrip from '../components/MoveStrip';
import { Captured, EvalBar } from '../components/ui';
import MoveFeedbackCard from '../components/MoveFeedbackCard';
import TutorDrawer from '../components/TutorDrawer';
import { Avatar } from './Play';
import { Button, Dialog, Icon, IconButton, Spinner, back, navigate, useRoute } from '../design/react/index.ts';
import { botById, chooseBotMove, say, type Bot } from '../lib/bots';
import { formatEval, getEngine, lineToCp, winPercent, type EngineLine } from '../lib/engine';
import { classifyMoveFeedback, type MoveFeedbackData } from '../lib/moveFeedback';
import { uciLineToSan } from '../lib/chess';
import { findCourse, identifyOpening } from '../lib/openings';
import { lineSans } from '../lib/coursePgn';
import { useStore } from '../lib/store';
import { formatSan, gameOverReason, opposite, parseUci, START_FEN, turnColor, type Color } from '../lib/chess';
import { moveSound, playSound } from '../lib/sound';
import { checkAchievements } from '../lib/achievements';
import { useBoardLayout, useBoardShortcuts, useIsWideStudio } from '../lib/useBoardLayout';
import type { GameRecord } from '../lib/types';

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
export function gameLink(
  botId: string,
  o: { color: string; tc: string; assist: boolean; course?: string | null; fen?: string; resume?: boolean; resumeId?: string },
) {
  const q = new URLSearchParams({ color: o.color, tc: o.tc, assist: o.assist ? '1' : '0' });
  if (o.course) q.set('course', o.course);
  if (o.fen) q.set('fen', o.fen);
  if (o.resume) {
    q.set('resume', '1');
    if (o.resumeId) q.set('resumeId', o.resumeId);
  } else q.set('r', Date.now().toString(36));
  return `/play/${botId}?${q.toString()}`;
}

function fmtClock(ms: number) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  if (ms < 10_000) return `0:${(Math.max(0, ms) / 1000).toFixed(1).padStart(4, '0')}`;
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function GamePlayerStrip({
  color,
  isBot,
  bot,
  playerName,
  playerElo,
  thinking,
  boardFen,
  clockMs,
  clockActive,
  clockLow,
}: {
  color: Color;
  isBot: boolean;
  bot: Bot;
  playerName: string;
  playerElo: number;
  thinking: boolean;
  boardFen: string;
  clockMs: number | null;
  clockActive: boolean;
  clockLow: boolean;
}) {
  return (
    <div className="player-strip">
      {isBot ? (
        <Avatar bot={bot} />
      ) : (
        <div className="avatar sa-avatar-neutral">
          <Icon name="user" size={16} />
        </div>
      )}
      <div className="grow sa-min-0">
        <div className="row gap-6">
          <span className="name sa-ellipsis">{isBot ? bot.name : playerName}</span>
          <span className="sub sa-tnum">({isBot ? bot.elo : playerElo})</span>
          {isBot && thinking && <Spinner size="sm" />}
        </div>
        <Captured fen={boardFen} color={color} />
      </div>
      {clockMs !== null && (
        <div className={`clock ${clockActive ? 'active' : ''} ${clockLow ? 'low' : ''}`}>{fmtClock(clockMs)}</div>
      )}
    </div>
  );
}

export default function Game({ botId }: { botId: string }) {
  const { query } = useRoute();
  const courseId = query.get('course');
  const course = courseId ? findCourse(courseId) : undefined;
  const tc = (query.get('tc') ?? 'none').replace(' ', '+');
  const assist = query.get('assist') === '1' || !!course;
  const notation = useStore((s) => s.settings.notation);
  const profileName = useStore((s) => s.profile.name || 'Du');
  const playElo = useStore((s) => Math.round(s.playElo.r));
  const wideStudio = useIsWideStudio();
  const { deskFocus, setDeskFocus, tutorCollapsed, toggleTutor, panelCollapsed, togglePanel, zenActive, toggleZen } = useBoardLayout();

  // Unterbrochene Partie fortsetzen (aktiv oder aus „Meine Partien“)
  const [resume] = useState(() => {
    if (query.get('resume') !== '1') return null;
    const st = useStore.getState();
    const rid = query.get('resumeId');
    if (rid) {
      if (st.activeGame?.id === rid) return st.activeGame;
      return st.pausedGames.find((g) => g.id === rid) ?? null;
    }
    const a = st.activeGame;
    return a && a.botId === botId ? a : null;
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
  const [movesSheetOpen, setMovesSheetOpen] = useState(false);
  const [feedbackSheetOpen, setFeedbackSheetOpen] = useState(false);
  const [tutorPrompt, setTutorPrompt] = useState<string | null>(null);
  const [preview, setPreview] = useState<PreviewState | null>(null);
  const [drill, setDrill] = useState<DrillState | null>(null);
  const [confirmResign, setConfirmResign] = useState(false);
  const [eloChange, setEloChange] = useState<{ before: number; after: number } | null>(null);
  const [gameId] = useState(() => resume?.id ?? `g${Date.now()}`);
  const evalCache = useRef(new Map<string, Eval>());
  const evalPending = useRef(new Map<string, Promise<Eval>>());
  const saved = useRef(false);
  const tcParsed = useMemo(() => parseTc(tc), [tc]);
  const clocks = useRef<{ white: number; black: number }>(resume?.clocks ?? { white: tcParsed?.base ?? 0, black: tcParsed?.base ?? 0 });
  const lastTick = useRef(Date.now());
  const [, setTick] = useState(0);

  const history = useMemo(() => {
    void version;
    return game.current.history({ verbose: true }) as Move[];
  }, [version]);
  const fens = useMemo(() => [startFen, ...history.map((m) => m.after)], [history, startFen]);
  const sans = history.map((m) => m.san);
  const fen = fens[fens.length - 1];
  const turn = turnColor(fen);
  const botColor = opposite(myColor);
  const shownPly = viewPly ?? fens.length - 1;
  const shownFen = fens[shownPly];
  const shownLast: [string, string] | null = shownPly > 0 ? [history[shownPly - 1].from, history[shownPly - 1].to] : null;

  const evalFen = useCallback((f: string, depth = 12, priority = false): Promise<Eval> => {
    const hit = evalCache.current.get(f);
    if (hit) return Promise.resolve(hit);
    // Läuft für diese Stellung schon eine Suche (z. B. die Hintergrundanalyse), auf deren Ergebnis warten
    const pending = evalPending.current.get(f);
    if (pending) return pending;
    const p = getEngine('analysis')
      .search(f, { depth, movetime: 1200, priority })
      .then((r) => {
        const l = r.lines[0];
        const e: Eval = { cp: l ? lineToCp(l) : terminalEval(f), best: r.bestmove, pv: l?.pv ?? [] };
        // Abgebrochene Suchen (ohne Ergebnis) nicht zwischenspeichern
        if (l || new Chess(f).isGameOver()) evalCache.current.set(f, e);
        return e;
      })
      .finally(() => evalPending.current.delete(f));
    evalPending.current.set(f, p);
    return p;
  }, []);

  const myWin = useCallback((cp: number) => (myColor === 'white' ? winPercent(cp) : 100 - winPercent(cp)), [myColor]);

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

  // Startstellung ist schon beendet (z. B. Matt am Ende einer Aufgabe): nichts speichern, nur anzeigen
  useEffect(() => {
    if (saved.current || game.current.history().length) return;
    const end = gameOverReason(game.current);
    if (!end) return;
    saved.current = true;
    setOver({ result: end.result as GameRecord['result'], reason: end.reason });
    setChat(`Diese Stellung ist schon entschieden (${end.reason}) – hier gibt es nichts mehr zu spielen.`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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
    const st = useStore.getState();
    if (st.deletedIds.includes(gameId)) return;
    const sansNow = game.current.history();
    if (!sansNow.length) return;
    st.setActiveGame({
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
      seq.current++;
      getEngine('bot').stop();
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

      let deviated = false;
      // Repertoire-Abgleich im Kursmodus
      if (courseLines) {
        const ply = histBefore.length;
        const matching = courseLines.filter((l) => l.length > ply && histBefore.every((s, i) => l[i] === s));
        if (matching.length) {
          const expected = [...new Set(matching.map((l) => l[ply]))];
          if (!expected.includes(mv.san)) {
            deviated = true;
            setCoach({
              kind: 'deviation',
              title: 'Repertoire verlassen',
              text: `Vorgesehen war ${expected.map((e) => formatSan(e, notation)).join(' oder ')}. Willst du den Zug zurücknehmen?`,
              blocking: true,
            });
          } else {
            const cont = matching.filter((l) => l[ply] === mv.san && l.length > ply + 1);
            if (!cont.length) {
              setCoach({
                kind: 'info',
                title: 'Ende deiner Vorbereitung',
                text: 'Bis hierhin hast du perfekt nach Repertoire gespielt. Ab jetzt bist du auf dich gestellt!',
              });
            }
          }
        }
      }

      const blockingCheck = assist && !gameOverReason(game.current);
      if (blockingCheck && !deviated) {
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
      // Höchstens ~4 s blockieren – hängt die Engine, geht die Partie trotzdem weiter
      const timeout = new Promise<null>((r) => window.setTimeout(() => r(null), 4000));
      const evals = await Promise.race([Promise.all([evalFen(fenBefore, 12, true), evalFen(afterFen, 12, true)]), timeout]);
      if (seq.current !== mySeq) {
        setFeedbackLoading(false);
        return;
      }
      if (!evals) {
        setFeedbackLoading(false);
        setCoach((c) => (c?.blocking && c.kind === 'info' && !c.title ? null : c));
        return;
      }
      const [b, a] = evals;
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
      if (deviated) return;
      const drop = myWin(b.cp) - myWin(a.cp);
      if (drop >= 18 && myWin(a.cp) < 75) {
        playSound('error');
        const reply = a.pv[0];
        setCoach({
          kind: 'blunder',
          title: drop >= 30 ? 'Grober Fehler!' : 'Problematischer Zug',
          text: reply ? 'Der rote Pfeil zeigt die Gegendrohung. Zug zurücknehmen?' : 'Möchtest du den Zug zurücknehmen?',
          arrow: reply,
          blocking: true,
        });
      } else {
        setCoach((c) => (c?.blocking && c.kind === 'info' && !c.title ? null : c));
        if (drop < 1 && b.best && b.best.slice(0, 4) === from + to && Math.random() < 0.25 && game.current.history().length > 10) setChat(say(bot.onGood));
      }
    },
    [over, viewPly, coach, myColor, courseLines, assist, afterMove, evalFen, myWin, notation, bot],
  );

  // ---------- Nicht-destruktiver "Stellung selbst lösen" Drill ----------
  const startDrill = useCallback((fb: MoveFeedbackData) => {
    setPreview(null);
    setFeedbackSheetOpen(false);
    setMovesSheetOpen(false);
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
        setFeedbackSheetOpen(false);
        setMovesSheetOpen(false);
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
      const r = await getEngine('analysis').search(shownFen, { depth: 18, movetime: 3000, multipv: 2, priority: true });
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
  const lowTime = (c: Color) => Boolean(tcParsed && clocks.current[c] < 20_000);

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

  const openTutorQuestion = (fb: MoveFeedbackData) => {
    setTutorPrompt(`Warum war ${fb.playedSan} ${fb.label.toLowerCase()} und was spricht für ${fb.bestSan || 'die Alternative'}?`);
    setFeedbackSheetOpen(false);
    setMovesSheetOpen(false);
    if (!wideStudio) setTutorOpen(true);
    else if (tutorCollapsed) toggleTutor();
  };

  useBoardShortcuts({
    onHint: () => {
      if (assist && !over && !preview && !drill) void showHint();
    },
    onTutor: () => {
      if (wideStudio) toggleTutor();
      else setTutorOpen((v) => !v);
    },
  });

  const renderMoveTable = (closeSheetOnPick = false) => (
    <div className="moves sa-flex-fill">
      <div className="moves-grid">
        <div className="num tiny dim moves-head">Nr.</div>
        <div className="tiny dim moves-head">Weiß</div>
        <div className="tiny dim moves-head">Schwarz</div>
        {Array.from({ length: Math.ceil(sans.length / 2) }, (_, i) => (
          <div key={i} className="sa-contents">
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
                    if (closeSheetOnPick) setMovesSheetOpen(false);
                  }}
                >
                  {formatSan(sans[ply - 1], notation)}
                </div>
              );
            })}
          </div>
        ))}
      </div>
      {!sans.length && <div className="small dim sa-pad-10">{myColor === 'white' ? 'Du beginnst – viel Erfolg!' : `${bot.name} beginnt …`}</div>}
    </div>
  );

  return (
    <div className="page-studio">
      {/* Kompakte einzeilige Kopfzeile für Handy & Hochformat-iPad (< 1024 px) */}
      <header className="sa-mobile-topbar">
        <IconButton icon="left" size="sm" label="Zurück" onClick={() => back('/play')} />
        <div className="sa-mobile-top-main">
          <span className="sa-mobile-top-title">{bot.name}</span>
          <span className="tiny muted sa-tnum">{bot.elo}</span>
          {opening && <span className="tiny dim sa-ellipsis">· {opening}</span>}
        </div>
        <div className="sa-mobile-top-actions">
          <IconButton icon="sparkle" size="sm" label="KI-Tutor" onClick={() => setTutorOpen(true)} />
          <IconButton icon="list" size="sm" label="Züge und Details" onClick={() => setMovesSheetOpen(true)} />
        </div>
      </header>

      <div
        className="desk"
        data-focus={deskFocus}
        data-tutor-collapsed={tutorCollapsed ? '' : undefined}
        data-panel-collapsed={panelCollapsed ? '' : undefined}
      >
        {/* Spalte 1: KI-Tutor (einklappbar ab 1360 px) */}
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
            onToggleFocus={() => setDeskFocus(deskFocus === 'chat' ? 'balanced' : 'chat')}
            onCollapse={toggleTutor}
            hasMove={sans.length > 0}
            positionLabel={positionLabel}
            onPreviewLine={(uci, label) => startPreview(uci, label || 'Tutor-Variante', shownFen)}
            initialQuestion={tutorOpen ? null : tutorPrompt}
            onConsumeInitialQuestion={() => setTutorPrompt(null)}
          />
        </div>

        {/* Spalte 2: Brett-Bühne */}
        <div className="desk-stage">
          <div className="desk-stage-inner">
            {/* Desktop/iPad-Querformat Panel-Umschalter */}
            <div className="sa-stage-topbar">
              <div className="row gap-8 sa-min-0">
                {wideStudio && tutorCollapsed && (
                  <IconButton icon="panelLeft" size="sm" label="KI-Tutor einblenden" onClick={toggleTutor} />
                )}
                {!wideStudio && (
                  <IconButton icon="sparkle" size="sm" label="KI-Tutor öffnen" onClick={() => setTutorOpen(true)} />
                )}
                {opening && <span className="tiny muted sa-ellipsis">{opening}</span>}
              </div>
              <div className="row gap-6 sa-shrink-0">
                <IconButton
                  icon="expand"
                  size="sm"
                  label={zenActive ? 'Fokusmodus beenden (Z)' : 'Fokusmodus (Z)'}
                  active={zenActive}
                  onClick={toggleZen}
                />
                {panelCollapsed && (
                  <IconButton icon="panelRight" size="sm" label="Zugleiste einblenden" onClick={togglePanel} />
                )}
              </div>
            </div>

            {preview && (
              <div className="return-line">
                <div className="row gap-8 sa-min-0">
                  <span className="small sa-semibold sa-ellipsis">
                    Variante: {preview.label}
                  </span>
                  <span className="tiny muted sa-tnum sa-shrink-0">
                    {preview.idx}/{preview.fens.length - 1}
                    {preview.sans[preview.idx] ? ` · ${preview.sans[preview.idx]}` : ''}
                  </span>
                </div>
                <div className="row gap-4 sa-shrink-0">
                  <IconButton
                    icon="left"
                    size="sm"
                    label="Vorheriger Variantenzug"
                    disabled={preview.idx <= 0}
                    onClick={() => setPreview((p) => (p ? { ...p, idx: Math.max(0, p.idx - 1) } : null))}
                  />
                  <IconButton
                    icon="right"
                    size="sm"
                    label="Nächster Variantenzug"
                    disabled={preview.idx >= preview.fens.length - 1}
                    onClick={() => setPreview((p) => (p ? { ...p, idx: Math.min(p.fens.length - 1, p.idx + 1) } : null))}
                  />
                  <Button size="sm" onClick={() => setPreview(null)}>
                    Zurück
                  </Button>
                </div>
              </div>
            )}

            {drill && (
              <div className="return-line">
                <span className="small sa-semibold sa-ellipsis">
                  {drill.note || 'Finde den besseren Zug'}
                </span>
                <div className="row gap-6 sa-shrink-0">
                  {drill.status === 'retry' && (
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() =>
                        setDrill((d) =>
                          d ? { ...d, status: 'asking', triedFen: undefined, triedLast: null, note: undefined } : null,
                        )
                      }
                    >
                      Nochmal
                    </Button>
                  )}
                  <Button size="sm" onClick={() => setDrill(null)}>
                    Zurück
                  </Button>
                </div>
              </div>
            )}

            <GamePlayerStrip
              color={botColor}
              isBot
              bot={bot}
              playerName={profileName}
              playerElo={playElo}
              thinking={thinking}
              boardFen={boardFen}
              clockMs={tcParsed ? clocks.current[botColor] : null}
              clockActive={turn === botColor && !over}
              clockLow={lowTime(botColor)}
            />

            <div className="sa-board-fit">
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
            </div>

            <GamePlayerStrip
              color={myColor}
              isBot={false}
              bot={bot}
              playerName={profileName}
              playerElo={playElo}
              thinking={false}
              boardFen={boardFen}
              clockMs={tcParsed ? clocks.current[myColor] : null}
              clockActive={turn === myColor && !over}
              clockLow={lowTime(myColor)}
            />

            {/* Mobil: kompakte Zugleiste + einzeilige Fehler-/Feedback-Zeile (ohne Scrollen) */}
            {sans.length > 0 && (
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
                arrows={false}
              />
            )}

            {coach && coach.title && (coach.kind === 'blunder' || coach.kind === 'deviation') && (
              <div className={`only-mobile sa-inline-bar ${coach.kind === 'blunder' ? 'is-bad' : 'is-warn'}`}>
                <span className="sa-semibold sa-ellipsis">{coach.title}</span>
                <div className="row gap-4 sa-shrink-0">
                  <Button size="sm" variant="primary" onClick={takeback}>
                    Zurück
                  </Button>
                  <Button size="sm" onClick={continueAnyway}>
                    Weiter
                  </Button>
                </div>
              </div>
            )}

            {assist && moveFeedback && !(coach && coach.blocking) && (
              <button
                type="button"
                className={`only-mobile sa-inline-bar ${moveFeedback.quality === 'good' ? 'is-good' : moveFeedback.quality === 'blunder' ? 'is-bad' : 'is-warn'}`}
                onClick={() => setFeedbackSheetOpen(true)}
              >
                <span className="sa-semibold sa-ellipsis">
                  {moveFeedback.playedSan} · {moveFeedback.label}
                  {moveFeedback.quality !== 'good' && moveFeedback.bestSan ? ` (Besser: ${moveFeedback.bestSan})` : ''}
                </span>
                <Icon name="right" size={14} />
              </button>
            )}

            {/* Kompakt-Aktionen am Desktop/iPad-Querformat, wenn rechte Leiste eingeklappt ist */}
            {panelCollapsed && (
              <div className="sa-stage-quickbar">
                {!over ? (
                  <>
                    {assist && (
                      <>
                        <Button size="sm" onClick={() => void showHint()} disabled={turn !== myColor}>
                          <Icon name="bulb" size={14} /> Tipp
                        </Button>
                        <Button size="sm" onClick={takeback} disabled={!history.length}>
                          <Icon name="undo" size={14} /> Zurück
                        </Button>
                        <Button size="sm" variant={showEval ? 'primary' : 'secondary'} onClick={() => setShowEval((v) => !v)}>
                          <Icon name="chart" size={14} /> Eval
                        </Button>
                      </>
                    )}
                    <Button size="sm" onClick={() => void offerDraw()}>
                      <Icon name="handshake" size={14} /> Remis
                    </Button>
                    <Button size="sm" variant="danger" onClick={() => setConfirmResign(true)}>
                      <Icon name="flag" size={14} /> Aufgeben
                    </Button>
                  </>
                ) : (
                  <>
                    {history.length > 0 && (
                      <Button variant="primary" size="sm" onClick={() => navigate(`/review/${gameId}`)}>
                        <Icon name="search" size={14} /> Analysieren
                      </Button>
                    )}
                    <Button size="sm" onClick={() => navigate(gameLink(bot.id, { color: myColor === 'white' ? 'black' : 'white', tc, assist, course: courseId }))}>
                      <Icon name="refresh" size={14} /> Revanche
                    </Button>
                  </>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Spalte 3: Züge & Steuerung (Desktop/iPad-Querformat, einklappbar) */}
        <div className="desk-moves">
          <div className="side-heading">
            <div className="col sa-min-0">
              <h3 className="sa-desk-title">Züge</h3>
              {opening && <span className="tiny muted sa-ellipsis">{opening}</span>}
            </div>
            <div className="row gap-4 sa-shrink-0">
              <IconButton
                className="sa-desk-focus-btn"
                icon="expand"
                size="sm"
                label={deskFocus === 'moves' ? 'Zugliste verkleinern' : 'Zugliste vergrößern'}
                active={deskFocus === 'moves'}
                onClick={() => setDeskFocus(deskFocus === 'moves' ? 'balanced' : 'moves')}
              />
              <IconButton icon="panelRight" size="sm" label="Zugleiste einklappen" onClick={togglePanel} />
            </div>
          </div>

          {assist && (moveFeedback || feedbackLoading) && (
            <MoveFeedbackCard
              feedback={moveFeedback}
              loading={feedbackLoading}
              deeperLoading={deeperLoading}
              onRetryPosition={moveFeedback ? () => startDrill(moveFeedback) : undefined}
              onAskWhy={openTutorQuestion}
              onDeeper={() => void checkDeeper()}
              onPreviewLine={(uci, label, baseFen) => startPreview(uci, label, baseFen)}
            />
          )}

          {coach && coach.title && (
            <div className={`feedback ${coach.kind === 'blunder' ? 'bad' : coach.kind === 'deviation' ? 'warn' : 'info'} fade-in sa-feedback-col`}>
              <div className="row">
                <div className="icon">
                  {coach.kind === 'blunder' ? <Icon name="alert" size={16} /> : coach.kind === 'deviation' ? <Icon name="book" size={16} /> : <Icon name="check" size={16} />}
                </div>
                <div>
                  <h3>{coach.title}</h3>
                  <p>{coach.text}</p>
                </div>
              </div>
              {(coach.kind === 'blunder' || coach.kind === 'deviation') && (
                <div className="row gap-8 sa-mt-8">
                  <Button variant="primary" className="grow" onClick={takeback}>
                    <Icon name="undo" /> Zurücknehmen
                  </Button>
                  <Button className="grow" onClick={continueAnyway}>
                    Weiterspielen
                  </Button>
                </div>
              )}
            </div>
          )}

          <div className="only-desktop fill sa-moves-col">
            {renderMoveTable(false)}
            <div className="nav-buttons sa-mt-8">
              <Button
                size="sm"
                aria-label="Zum Anfang"
                onClick={() => {
                  setPreview(null);
                  setDrill(null);
                  setViewPly(0);
                }}
              >
                <Icon name="first" />
              </Button>
              <Button
                size="sm"
                aria-label="Zug zurück"
                onClick={() => {
                  setPreview(null);
                  setDrill(null);
                  setViewPly(Math.max(0, shownPly - 1));
                }}
              >
                <Icon name="left" />
              </Button>
              <Button
                size="sm"
                aria-label="Zug vor"
                onClick={() => {
                  setPreview(null);
                  setDrill(null);
                  setViewPly(shownPly + 1 >= fens.length - 1 ? null : shownPly + 1);
                }}
              >
                <Icon name="right" />
              </Button>
              <Button
                size="sm"
                aria-label="Zum Ende"
                onClick={() => {
                  setPreview(null);
                  setDrill(null);
                  setViewPly(null);
                }}
              >
                <Icon name="last" />
              </Button>
            </div>
          </div>

          <div className="chat">
            <Avatar bot={bot} />
            <div className="bubble" key={chat}>
              {chat}
            </div>
          </div>

          {course && (
            <div className="card-flat small row gap-6">
              <Icon name="book" size={14} />
              <span>
                Repertoire-Test: <b>{course.name}</b>
              </span>
            </div>
          )}

          {!over ? (
            <div className="board-controls">
              {assist && (
                <>
                  <Button onClick={() => void showHint()} disabled={turn !== myColor}>
                    <Icon name="bulb" /> Tipp
                  </Button>
                  <Button onClick={takeback} disabled={!history.length}>
                    <Icon name="undo" /> Zurück
                  </Button>
                  <Button variant={showEval ? 'primary' : 'secondary'} onClick={() => setShowEval((v) => !v)}>
                    <Icon name="chart" /> Bewertung
                  </Button>
                </>
              )}
              <Button className="only-narrow" onClick={() => setTutorOpen(true)}>
                <Icon name="sparkle" /> KI-Tutor
              </Button>
              <Button onClick={() => void offerDraw()}>
                <Icon name="handshake" /> Remis
              </Button>
              <Button variant="danger" onClick={() => setConfirmResign(true)}>
                <Icon name="flag" /> Aufgeben
              </Button>
            </div>
          ) : (
            <div className="board-controls">
              {history.length > 0 && (
                <Button variant="primary" className="wide" onClick={() => navigate(`/review/${gameId}`)}>
                  <Icon name="search" /> Analysieren
                </Button>
              )}
              <Button onClick={() => navigate(gameLink(bot.id, { color: myColor === 'white' ? 'black' : 'white', tc, assist, course: courseId }))}>
                <Icon name="refresh" /> Revanche
              </Button>
              <Button onClick={() => navigate('/play')}>
                <Icon name="bot" /> Gegner
              </Button>
            </div>
          )}
        </div>
      </div>

      {/* Kompakte feste Aktionsleiste unten für Handy & Hochformat-iPad (< 1024 px): kein Scrollen */}
      <div className="sa-mobile-dock" role="toolbar" aria-label="Partie-Steuerung">
        {!over ? (
          <>
            <div className="sa-dock-group">
              {assist && (
                <>
                  <button
                    type="button"
                    className="sa-dock-btn"
                    onClick={() => void showHint()}
                    disabled={turn !== myColor}
                    aria-label="Tipp"
                    title="Tipp"
                  >
                    <Icon name="bulb" size={20} />
                    <span className="sa-dock-label">Tipp</span>
                  </button>
                  <button
                    type="button"
                    className="sa-dock-btn"
                    onClick={takeback}
                    disabled={!history.length}
                    aria-label="Zug zurücknehmen"
                    title="Zug zurücknehmen"
                  >
                    <Icon name="undo" size={20} />
                    <span className="sa-dock-label">Zurück</span>
                  </button>
                  <button
                    type="button"
                    className={`sa-dock-btn ${showEval ? 'is-active' : ''}`}
                    onClick={() => setShowEval((v) => !v)}
                    aria-label="Bewertungsbalken umschalten"
                    title="Bewertungsbalken"
                  >
                    <Icon name="chart" size={20} />
                    <span className="sa-dock-label">Eval</span>
                  </button>
                </>
              )}
              <button
                type="button"
                className="sa-dock-btn"
                onClick={() => setTutorOpen(true)}
                aria-label="KI-Tutor"
                title="KI-Tutor"
              >
                <Icon name="sparkle" size={20} />
                <span className="sa-dock-label">Tutor</span>
              </button>
            </div>
            <div className="sa-dock-group">
              <button
                type="button"
                className="sa-dock-btn"
                onClick={() => void offerDraw()}
                aria-label="Remis anbieten"
                title="Remis anbieten"
              >
                <Icon name="handshake" size={20} />
                <span className="sa-dock-label">Remis</span>
              </button>
              <button
                type="button"
                className="sa-dock-btn is-danger"
                onClick={() => setConfirmResign(true)}
                aria-label="Aufgeben"
                title="Aufgeben"
              >
                <Icon name="flag" size={20} />
                <span className="sa-dock-label">Aufgeben</span>
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="sa-dock-group">
              <button
                type="button"
                className="sa-dock-btn"
                onClick={() => navigate(gameLink(bot.id, { color: myColor === 'white' ? 'black' : 'white', tc, assist, course: courseId }))}
                aria-label="Revanche"
                title="Revanche"
              >
                <Icon name="refresh" size={20} />
                <span className="sa-dock-label">Revanche</span>
              </button>
              <button
                type="button"
                className="sa-dock-btn"
                onClick={() => navigate('/play')}
                aria-label="Anderer Gegner"
                title="Anderer Gegner"
              >
                <Icon name="bot" size={20} />
                <span className="sa-dock-label">Gegner</span>
              </button>
            </div>
            {history.length > 0 && (
              <button
                type="button"
                className="sa-dock-btn is-primary"
                onClick={() => navigate(`/review/${gameId}`)}
                aria-label="Partie analysieren"
              >
                <Icon name="search" size={18} />
                <span>Analysieren</span>
              </button>
            )}
          </>
        )}
      </div>

      {/* Zusatzfenster für Züge & Bot-Chat (Handy/Tablet) */}
      <Dialog open={movesSheetOpen} onClose={() => setMovesSheetOpen(false)} title={opening ? `Züge · ${opening}` : 'Züge & Partie'}>
        <div className="col gap-12">
          <div className="chat">
            <Avatar bot={bot} />
            <div className="bubble">{chat}</div>
          </div>
          {course && (
            <div className="card-flat small row gap-6">
              <Icon name="book" size={14} />
              <span>
                Repertoire-Test: <b>{course.name}</b>
              </span>
            </div>
          )}
          {renderMoveTable(true)}
        </div>
      </Dialog>

      {/* Zusatzfenster für detailliertes Zug-Feedback (Handy/Tablet im Lernmodus) */}
      <Dialog open={feedbackSheetOpen && Boolean(moveFeedback)} onClose={() => setFeedbackSheetOpen(false)} title="Zugbewertung">
        {moveFeedback && (
          <MoveFeedbackCard
            feedback={moveFeedback}
            loading={feedbackLoading}
            deeperLoading={deeperLoading}
            onRetryPosition={() => startDrill(moveFeedback)}
            onAskWhy={openTutorQuestion}
            onDeeper={() => void checkDeeper()}
            onPreviewLine={(uci, label, baseFen) => startPreview(uci, label, baseFen)}
          />
        )}
      </Dialog>

      <Dialog
        open={confirmResign}
        onClose={() => setConfirmResign(false)}
        title="Wirklich aufgeben?"
        actions={
          <>
            <Button onClick={() => setConfirmResign(false)}>Weiterspielen</Button>
            <Button variant="danger" onClick={resign}>
              Aufgeben
            </Button>
          </>
        }
      >
        <p className="muted">Tipp: Auch schlechte Stellungen lassen sich manchmal noch halten.</p>
      </Dialog>

      <Dialog
        open={showResult && !!over}
        onClose={() => setShowResult(false)}
        title={over ? (userWon ? 'Du hast gewonnen!' : over.result === '1/2-1/2' ? 'Remis' : `${bot.name} gewinnt`) : 'Partie beendet'}
      >
        {over && (
          <div className="sa-center-hero">
            <div className={`sa-result-icon ${userWon ? 'is-win' : ''}`}>
              <Icon name={userWon ? 'trophy' : over.result === '1/2-1/2' ? 'handshake' : 'sword'} size={28} />
            </div>
            <p className="muted">
              {over.reason} · {over.result.replace('1/2-1/2', '½–½')}
            </p>
            {eloChange && (
              <div className="row sa-center-row sa-my-16 gap-8">
                <span className="muted small">Spielstärke</span>
                <b className="sa-result-diff">{eloChange.after}</b>
                <span className={`sa-strong ${eloChange.after >= eloChange.before ? 'up' : 'down'}`}>
                  {eloChange.after >= eloChange.before ? '+' : ''}
                  {eloChange.after - eloChange.before}
                </span>
              </div>
            )}
            <p className="small muted sa-mb-16">
              Die Analyse zeigt dir die entscheidenden Momente – und macht deine Fehler zu persönlichen Trainingsaufgaben.
            </p>
            <div className="col gap-8 sa-full-width">
              <Button variant="primary" size="lg" block onClick={() => navigate(`/review/${gameId}`)}>
                <Icon name="search" /> Partie analysieren
              </Button>
              <Button block onClick={() => setShowResult(false)}>
                Brett ansehen
              </Button>
            </div>
          </div>
        )}
      </Dialog>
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
