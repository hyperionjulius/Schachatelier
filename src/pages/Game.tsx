import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chess, type Move } from 'chess.js';
import type { Key } from '@lichess-org/chessground/types';
import Board, { type DrawShape } from '../components/Board';
import Icon from '../components/Icon';
import MoveStrip from '../components/MoveStrip';
import { Captured, Confetti, EvalBar, Modal, Seg } from '../components/ui';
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

interface Eval {
  cp: number;
  best: string;
  pv: string[];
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
  const [myColor] = useState<Color>(() => (resume ? resume.userColor : course ? course.side : query.get('color') === 'black' ? 'black' : 'white'));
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
  const [confetti, setConfetti] = useState(0);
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
  const shownLast = shownPly > 0 ? [history[shownPly - 1].from, history[shownPly - 1].to] : null;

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
        setConfetti((c) => c + 1);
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
    [bot, myColor, gameId, opening, tc, courseId],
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
      const minDelay = bot.elo >= 3000 ? 200 : 350 + Math.random() * 650;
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

  // Hintergrundanalyse für Tipps, Warnungen und Remisangebote
  useEffect(() => {
    if (over) return;
    let alive = true;
    void evalFen(fen, 12).then((e) => alive && setCurrentEval(e));
    return () => {
      alive = false;
    };
  }, [fen, over, evalFen]);

  useEffect(() => {
    void identifyOpening(fens).then((o) => o && setOpening(o.name));
  }, [fens]);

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

  const takeback = () => {
    getEngine('bot').stop();
    seq.current++;
    setThinking(false);
    // so weit zurück, bis der Nutzer wieder am Zug ist
    if (!game.current.history().length) return;
    game.current.undo();
    if (turnColor(game.current.fen()) !== myColor && game.current.history().length) game.current.undo();
    setCoach(null);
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

  const previewLine = (uciMoves: string[]) => {
    const first = uciMoves[0];
    if (!first) return;
    const { from, to } = parseUci(first);
    setHintShapes([{ orig: from as Key, dest: to as Key, brush: 'paleBlue' }]);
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

  const Strip = ({ color, isBot }: { color: Color; isBot: boolean }) => (
    <div className="player-strip">
      {isBot ? <Avatar bot={bot} /> : <div className="avatar" style={{ background: 'var(--panel-3)' }}>🙂</div>}
      <div className="grow">
        <div className="row" style={{ gap: 8 }}>
          <span className="name">{isBot ? bot.name : useStore.getState().profile.name || 'Du'}</span>
          <span className="sub">({isBot ? bot.elo : Math.round(useStore.getState().playElo.r)})</span>
          {isBot && thinking && <span className="spinner" style={{ width: 14, height: 14 }} />}
        </div>
        <Captured fen={shownFen} color={color} />
      </div>
      {tcParsed && <div className={`clock ${turn === color && !over ? 'active' : ''} ${lowTime(color) ? 'low' : ''}`}>{fmtClock(clocks.current[color])}</div>}
    </div>
  );

  return (
    <div className="page-studio">
      <Confetti run={confetti} />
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
            onPreviewLine={previewLine}
            initialQuestion={tutorOpen ? null : tutorPrompt}
            onConsumeInitialQuestion={() => setTutorPrompt(null)}
          />
        </div>

        <div className="desk-stage">
          <div className="desk-stage-inner">
            <div className="desk-stage-bar">
              <div className="row" style={{ gap: 8, minWidth: 0 }}>
                <span className="tiny muted" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {opening || bot.name}
                </span>
              </div>
              <Seg<DeskFocus>
                value={deskFocus}
                options={[
                  { v: 'balanced', l: 'Ausgewogen' },
                  { v: 'chat', l: 'Tutor' },
                  { v: 'moves', l: 'Züge' },
                ]}
                onChange={setFocus}
              />
            </div>

            <Strip color={botColor} isBot />
            <div className="board-row">
              {showEval && assist && <EvalBar line={currentEval ? { cp: currentEval.cp } : undefined} orientation={myColor} />}
              <div className={`board-size ${showEval && assist ? '' : 'no-eval'}`}>
                <Board
                  fen={shownFen}
                  orientation={myColor}
                  movable={over || viewPly !== null || coach?.blocking ? null : myColor}
                  lastMove={shownLast}
                  check={new Chess(shownFen).inCheck()}
                  onMove={onMove}
                  onNavigate={(d) => setViewPly(d === 'prev' ? Math.max(0, shownPly - 1) : shownPly + 1 >= fens.length - 1 ? null : shownPly + 1)}
                  premovable={!assist}
                  shapes={[...hintShapes, ...coachShapes]}
                />
              </div>
            </div>
            <Strip color={myColor} isBot={false} />
            <MoveStrip
              className="only-mobile"
              startFen={startFen}
              sans={sans}
              shown={shownPly}
              onSelect={(i) => setViewPly(i >= fens.length - 1 ? null : Math.max(0, i))}
            />

            {assist && (moveFeedback || feedbackLoading) && (
              <div className="desk-feedback-slot">
                <MoveFeedbackCard
                  feedback={moveFeedback}
                  loading={feedbackLoading}
                  deeperLoading={deeperLoading}
                  onRetryPosition={takeback}
                  onAskWhy={(fb) => {
                    setTutorPrompt(`Warum war ${fb.playedSan} ${fb.label.toLowerCase()} und was spricht für ${fb.bestSan || 'die Alternative'}?`);
                    if (window.innerWidth < 1180) setTutorOpen(true);
                  }}
                  onDeeper={() => void checkDeeper()}
                  onPreviewLine={(uci) => previewLine(uci)}
                />
              </div>
            )}
          </div>
        </div>

        <div className="desk-moves">
          {coach && coach.title && (
            <div className={`feedback ${coach.kind === 'blunder' ? 'bad' : coach.kind === 'deviation' ? 'warn' : 'info'} fade-in`} style={{ flexDirection: 'column', alignItems: 'stretch' }}>
              <div className="row">
                <div className="icon">{coach.kind === 'blunder' ? '!' : coach.kind === 'deviation' ? '📖' : '✓'}</div>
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

          <div className="card only-desktop fill" style={{ padding: 12 }}>
            {opening && <div className="tiny dim" style={{ marginBottom: 8 }}>📖 {opening}</div>}
            <div className="moves">
              <div className="moves-grid">
                {Array.from({ length: Math.ceil(sans.length / 2) }, (_, i) => (
                  <div key={i} style={{ display: 'contents' }}>
                    <div className="num">{i + 1}.</div>
                    {[0, 1].map((k) => {
                      const ply = i * 2 + k + 1;
                      if (ply > sans.length) return <div key={k} />;
                      return (
                        <div key={k} className={`mv ${shownPly === ply ? 'active' : ''}`} onClick={() => setViewPly(ply === fens.length - 1 ? null : ply)}>
                          {formatSan(sans[ply - 1], notation)}
                        </div>
                      );
                    })}
                  </div>
                ))}
              </div>
              {!sans.length && <div className="small dim" style={{ padding: 10 }}>{myColor === 'white' ? 'Du beginnst – viel Erfolg!' : `${bot.name} beginnt …`}</div>}
            </div>
            <div className="nav-buttons" style={{ marginTop: 8 }}>
              <button className="btn btn-sm" onClick={() => setViewPly(0)}>
                <Icon name="first" />
              </button>
              <button className="btn btn-sm" onClick={() => setViewPly(Math.max(0, shownPly - 1))}>
                <Icon name="left" />
              </button>
              <button className="btn btn-sm" onClick={() => setViewPly(shownPly + 1 >= fens.length - 1 ? null : shownPly + 1)}>
                <Icon name="right" />
              </button>
              <button className="btn btn-sm" onClick={() => setViewPly(null)}>
                <Icon name="last" />
              </button>
            </div>
          </div>

          <div className="chat">
            <Avatar bot={bot} />
            <div className="bubble" key={chat}>
              {chat}
            </div>
          </div>

          {course && (
            <div className="card-flat small">
              {course.emoji} Repertoire-Test: <b>{course.name}</b>
            </div>
          )}
          {opening && <div className="tiny dim only-mobile">📖 {opening}</div>}
          {!over ? (
            <div className="board-controls">
              {assist && (
                <>
                  <button className="btn" onClick={() => void showHint()} disabled={turn !== myColor}>
                    <Icon name="bulb" /> Tipp
                  </button>
                  <button className="btn" onClick={takeback} disabled={!history.length}>
                    <Icon name="undo" /> Zurück
                  </button>
                  <button className={`btn ${showEval ? 'btn-blue' : ''}`} onClick={() => setShowEval((v) => !v)}>
                    <Icon name="chart" /> Bewertung
                  </button>
                </>
              )}
              <button className="btn only-narrow" onClick={() => setTutorOpen(true)}>
                <Icon name="bulb" /> KI-Tutor
              </button>
              <button className="btn" onClick={() => void offerDraw()}>
                <Icon name="handshake" /> Remis
              </button>
              <button className="btn btn-danger" onClick={() => setConfirmResign(true)}>
                <Icon name="flag" /> Aufgeben
              </button>
            </div>
          ) : (
            <div className="board-controls">
              <button className="btn btn-primary wide" onClick={() => navigate(`/review/${gameId}`)}>
                <Icon name="search" /> Analysieren
              </button>
              <button className="btn" onClick={() => navigate(gameLink(bot.id, { color: myColor === 'white' ? 'black' : 'white', tc, assist, course: courseId }))}>
                <Icon name="refresh" /> Revanche
              </button>
              <button className="btn" onClick={() => navigate('/play')}>
                <Icon name="bot" /> Gegner
              </button>
            </div>
          )}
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
            <div style={{ fontSize: 56 }}>{userWon ? '🏆' : over.result === '1/2-1/2' ? '🤝' : '💪'}</div>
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
        onPreviewLine={previewLine}
        initialQuestion={tutorOpen ? tutorPrompt : null}
        onConsumeInitialQuestion={() => setTutorPrompt(null)}
      />
    </div>
  );
}
