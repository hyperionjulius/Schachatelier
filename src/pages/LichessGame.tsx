// Echte Lichess-Partie über die Board-API. Fair Play: hier gibt es bewusst keine Engine, keinen Tutor
// und keinen Eröffnungsbaum – erst nach der Partie wird ausgewertet.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chess, type Square } from 'chess.js';
import { openSettings } from '../app/settingsNavigation';
import Board from '../components/Board';
import MoveStrip from '../components/MoveStrip';
import { Captured } from '../components/ui';
import { Button, Dialog, EmptyState, Icon, IconButton, Page, PageHeader, Spinner, Switch, back, navigate, toast } from '../design/react/index.ts';
import { START_FEN, opposite, type Color } from '../lib/chess';
import { moveSound, playSound } from '../lib/sound';
import { useStore } from '../lib/store';
import { isEditableTarget, useBoardLayout } from '../lib/useBoardLayout';
import { FINISHED_STATUS, STATUS_LABEL, finishGame, lichessApi, normalizeCastling, rememberGame, useLichess, type Speed } from '../lib/lichess';
import { lichessGameToCandidate } from '../lib/importGames';
import { reviewAndStore } from '../lib/autoReview';
import { checkRepertoire } from '../lib/repertoireCheck';
import { parseFlexibleSan, spokenChess } from '../lib/moveFeedback';
import { speak, speechInputSupported, spokenToMove, useMoveDictation } from '../lib/voiceMoves';
import type { GameRecord } from '../lib/types';

interface Player {
  id?: string | null;
  name?: string;
  title?: string | null;
  rating?: number;
  provisional?: boolean;
  aiLevel?: number;
}

interface GameState {
  moves: string;
  wtime: number;
  btime: number;
  winc: number;
  binc: number;
  status: string;
  winner?: Color;
  wdraw?: boolean;
  bdraw?: boolean;
  wtakeback?: boolean;
  btakeback?: boolean;
}

interface GameFull {
  id: string;
  clock?: { initial: number; increment: number } | null;
  speed: Speed;
  perf?: { name?: string };
  rated: boolean;
  createdAt: number;
  white: Player;
  black: Player;
  initialFen: string;
  state: GameState;
  daysPerTurn?: number;
}

interface ChatLine {
  username: string;
  text: string;
}

function playerName(p: Player | undefined) {
  if (!p) return '?';
  if (p.aiLevel) return `Lichess-KI Stufe ${p.aiLevel}`;
  return `${p.title ? `${p.title} ` : ''}${p.name ?? p.id ?? 'Anonym'}`;
}

function fmtClock(ms: number) {
  const v = Math.max(0, ms);
  if (v >= 3_600_000) {
    const h = Math.floor(v / 3_600_000);
    const m = Math.floor((v % 3_600_000) / 60_000);
    return `${h}:${String(m).padStart(2, '0')}h`;
  }
  if (v < 10_000) return `0:${(v / 1000).toFixed(1).padStart(4, '0')}`;
  const s = Math.ceil(v / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function replay(initialFen: string, moves: string[]) {
  const c = new Chess(initialFen);
  const fens = [c.fen()];
  const sans: string[] = [];
  const lasts: ([string, string] | null)[] = [null];
  for (const raw of moves) {
    const piece = c.get(raw.slice(0, 2) as Square);
    const uci = normalizeCastling(raw, piece?.type ?? null);
    try {
      const m = c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
      sans.push(m.san);
      fens.push(c.fen());
      lasts.push([m.from, m.to]);
    } catch {
      break;
    }
  }
  return { fens, sans, lasts };
}

const readBlind = () => {
  try {
    return localStorage.getItem('lichess-blind') === '1';
  } catch {
    return false;
  }
};

function LichessPlayerStrip({
  color,
  player,
  isMe,
  isTurn,
  isGone,
  blind,
  shownFen,
  clockMs,
  over,
}: {
  color: Color;
  player: Player | undefined;
  isMe: boolean;
  isTurn: boolean;
  isGone: boolean;
  blind: boolean;
  shownFen: string;
  clockMs: number | null;
  over: boolean;
}) {
  return (
    <div className="player-strip">
      <div className={`avatar ${color === 'white' ? 'sa-side-w' : 'sa-side-b'}`}>
        {player?.aiLevel ? <Icon name="bot" size={16} /> : isMe ? <Icon name="user" size={16} /> : color === 'white' ? '♔' : '♚'}
      </div>
      <div className="grow sa-min-0">
        <div className="row gap-6">
          <span className="name sa-ellipsis">
            {playerName(player)}
            {isMe ? ' (du)' : ''}
          </span>
          {player?.rating ? (
            <span className="sub sa-tnum">
              ({player.rating}
              {player.provisional ? '?' : ''})
            </span>
          ) : null}
          {!over && isTurn && <span className="badge is-success">●</span>}
          {isGone && <span className="badge is-danger">weg</span>}
        </div>
        {!blind && <Captured fen={shownFen} color={color} />}
      </div>
      {clockMs !== null && (
        <div className={`clock ${isTurn && !over ? 'active' : ''} ${clockMs < 20_000 && !over ? 'low' : ''}`}>{fmtClock(clockMs)}</div>
      )}
    </div>
  );
}

export default function LichessGame({ id }: { id: string }) {
  const account = useLichess((s) => s.account);
  const lock = useLichess((s) => s.live.lock);
  const { panelCollapsed, togglePanel } = useBoardLayout();
  const [full, setFull] = useState<GameFull | null>(null);
  const [state, setState] = useState<GameState | null>(null);
  const [clockAt, setClockAt] = useState(() => performance.now());
  const [chat, setChat] = useState<ChatLine[]>([]);
  const [gone, setGone] = useState<{ gone: boolean; claimWinInSeconds?: number; at: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<{ fen: string; last: [string, string]; san: string } | null>(null);
  const [viewPly, setViewPly] = useState<number | null>(null);
  const [confirm, setConfirm] = useState<'resign' | null>(null);
  const [showResult, setShowResult] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [blind, setBlind] = useState(readBlind);
  const [announce, setAnnounce] = useState(readBlind);
  const [peek, setPeek] = useState(false);
  const [moveText, setMoveText] = useState('');
  const [chatText, setChatText] = useState('');
  const [ratingDiff, setRatingDiff] = useState<number | null>(null);
  const [review, setReview] = useState<{ status: 'idle' | 'running' | 'done' | 'error'; pct: number; mistakes: number }>({ status: 'idle', pct: 0, mistakes: 0 });
  const [, setTick] = useState(0);
  const [savedRecord, setSavedRecord] = useState<GameRecord | null>(null);
  const prevPlies = useRef<number | null>(null);
  const finishedHandled = useRef(false);

  // ---------- Live-Verbindung zur Partie ----------
  useEffect(() => {
    if (typeof EventSource === 'undefined') return;
    const es = new EventSource(`/api/lichess/game/${id}/stream`);
    es.addEventListener('gameFull', ((e: MessageEvent) => {
      const d = JSON.parse(e.data) as { full: GameFull; chat: ChatLine[]; gone: { gone: boolean; claimWinInSeconds?: number } | null };
      setFull(d.full);
      setState(d.full.state);
      setClockAt(performance.now());
      setChat((d.chat ?? []).filter((c) => c.text));
      setGone(d.gone ? { ...d.gone, at: Date.now() } : null);
      setPending(null);
      setError(null);
    }) as EventListener);
    es.addEventListener('gameState', ((e: MessageEvent) => {
      setState(JSON.parse(e.data) as GameState);
      setClockAt(performance.now());
      setPending(null);
    }) as EventListener);
    es.addEventListener('chatLine', ((e: MessageEvent) => {
      const d = JSON.parse(e.data) as ChatLine & { room?: string };
      if (d.room === 'spectator') return;
      setChat((c) => [...c, { username: d.username, text: d.text }].slice(-80));
    }) as EventListener);
    es.addEventListener('opponentGone', ((e: MessageEvent) => {
      const d = JSON.parse(e.data) as { gone: boolean; claimWinInSeconds?: number };
      setGone(d.gone ? { ...d, at: Date.now() } : null);
    }) as EventListener);
    es.addEventListener('error', ((e: MessageEvent) => {
      if (!e.data) return;
      try {
        setError((JSON.parse(e.data) as { message: string }).message);
      } catch {
        // Verbindungsfehler: der Browser verbindet selbst neu
      }
    }) as EventListener);
    return () => es.close();
  }, [id]);

  const myColor: Color | null = useMemo(() => {
    if (!full || !account) return null;
    if (full.white.id && full.white.id === account.id) return 'white';
    if (full.black.id && full.black.id === account.id) return 'black';
    return null;
  }, [full, account]);
  const orientation: Color = myColor ?? 'white';
  const startFen = full && full.initialFen && full.initialFen !== 'startpos' ? full.initialFen : START_FEN;
  const moves = useMemo(() => (state?.moves ? state.moves.split(' ').filter(Boolean) : []), [state?.moves]);
  const { fens, sans, lasts } = useMemo(() => replay(startFen, moves), [startFen, moves]);
  const liveFen = pending?.fen ?? fens[fens.length - 1];
  const liveLast = pending?.last ?? lasts[lasts.length - 1];
  const liveSans = pending ? [...sans, pending.san] : sans;
  const status = state?.status ?? 'started';
  const over = FINISHED_STATUS.has(status);
  const turn: Color = liveFen.split(' ')[1] === 'b' ? 'black' : 'white';
  const myTurn = !!myColor && turn === myColor && !over;
  // null folgt der Live-Stellung. Nach einer Rücknahme kann die besuchte
  // Stellung entfallen, auch während der eigene Zug noch bestätigt wird.
  const lastPly = liveSans.length;
  const shownPly = Math.min(viewPly ?? lastPly, lastPly);
  const isLive = shownPly === lastPly;
  if (isLive && viewPly !== null) setViewPly(null);
  const shownFen = isLive ? liveFen : fens[shownPly];
  const shownLast = isLive ? liveLast : lasts[shownPly];

  const selectPly = useCallback((ply: number) => {
    setViewPly(ply >= lastPly ? null : Math.max(0, ply));
  }, [lastPly]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      if (!lastPly || isEditableTarget(event.target) || document.querySelector('[role="dialog"], [role="menu"]')) return;
      switch (event.key) {
        case 'ArrowLeft': selectPly(shownPly - 1); break;
        case 'ArrowRight': selectPly(shownPly + 1); break;
        case 'ArrowUp': selectPly(0); break;
        case 'ArrowDown': selectPly(lastPly); break;
        default: return;
      }
      event.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [lastPly, selectPly, shownPly]);
  const correspondence = full?.speed === 'correspondence';
  const opp = myColor ? full?.[opposite(myColor)] : undefined;
  const oppColor: Color | null = myColor ? opposite(myColor) : null;

  useEffect(() => {
    if (!full || !myColor) return;
    if (over) finishGame(id);
    else rememberGame({
      gameId: id,
      color: myColor,
      speed: full.speed,
      rated: full.rated,
      opponent: { username: opp?.name, rating: opp?.rating, ai: opp?.aiLevel },
      isMyTurn: myTurn,
    });
  }, [full, id, myColor, myTurn, opp, over]);

  // Uhr lokal weiterlaufen lassen
  const clockRunning = !!full?.clock && !over && moves.length >= 2;
  useEffect(() => {
    if (!clockRunning && !gone?.gone) return;
    const t = window.setInterval(() => setTick((x) => x + 1), 100);
    return () => clearInterval(t);
  }, [clockRunning, gone?.gone]);
  const remaining = (c: Color) => {
    if (!state) return 0;
    const base = c === 'white' ? state.wtime : state.btime;
    const live = clockRunning && turn === c && !pending ? performance.now() - clockAt : 0;
    return base - live;
  };

  // Töne und Ansagen bei neuen Zügen
  useEffect(() => {
    const n = sans.length;
    if (prevPlies.current === null) {
      prevPlies.current = n;
      return;
    }
    if (n > prevPlies.current) {
      const san = sans[n - 1];
      const byColor: Color = (n % 2 === 1) === (startFen.split(' ')[1] !== 'b') ? 'white' : 'black';
      if (byColor !== myColor) {
        moveSound(san);
        if (announce) speak(spokenChess(san));
      }
    }
    prevPlies.current = n;
  }, [sans, myColor, announce, startFen]);

  useEffect(() => {
    try {
      localStorage.setItem('lichess-blind', blind ? '1' : '0');
    } catch {
      // ignorieren
    }
  }, [blind]);

  // ---------- Züge ----------
  const sendMove = useCallback(
    (from: string, to: string, promotion?: string) => {
      if (!myTurn || pending || !isLive) return false;
      const c = new Chess(liveFen);
      let m;
      try {
        m = c.move({ from, to, promotion: promotion ?? 'q' });
      } catch {
        return false;
      }
      const uci = m.from + m.to + (m.promotion ?? '');
      setPending({ fen: c.fen(), last: [m.from, m.to], san: m.san });
      moveSound(m.san);
      lichessApi.move(id, uci).catch((e: Error) => {
        setPending(null);
        playSound('error');
        toast({ icon: 'alert', tone: 'danger', title: 'Zug nicht angenommen', text: e.message });
      });
      return true;
    },
    [myTurn, pending, isLive, liveFen, id],
  );

  const tryTextMove = useCallback(
    (inputs: string[]) => {
      if (!isLive) {
        toast({ icon: 'clock', title: 'Zum Ziehen zuerst zur Live-Stellung zurückkehren' });
        return false;
      }
      if (!myTurn) {
        if (announce) speak('Du bist nicht am Zug.');
        toast({ icon: 'clock', title: 'Du bist nicht am Zug' });
        return false;
      }
      for (const raw of inputs) {
        for (const cand of [raw, spokenToMove(raw)]) {
          if (!cand) continue;
          const c = new Chess(liveFen);
          const m = parseFlexibleSan(c, cand);
          if (m && sendMove(m.from, m.to, m.promotion)) {
            if (announce) speak(spokenChess(m.san));
            return true;
          }
        }
      }
      if (announce) speak('Nicht verstanden.');
      toast({ icon: 'info', title: 'Zug nicht erkannt', text: inputs[0] });
      return false;
    },
    [isLive, myTurn, liveFen, sendMove, announce],
  );

  const dictation = useMoveDictation((alts) => void tryTextMove(alts));

  // ---------- Partieende ----------
  useEffect(() => {
    if (!over || !full || finishedHandled.current) return;
    finishedHandled.current = true;
    prevPlies.current = sans.length;
    dictation.stop();
    const result: GameRecord['result'] = state?.winner === 'white' ? '1-0' : state?.winner === 'black' ? '0-1' : '1/2-1/2';
    if (status !== 'aborted' && status !== 'noStart') {
      const won = myColor && state?.winner === myColor;
      playSound(myColor ? (won ? 'victory' : state?.winner ? 'defeat' : 'notify') : 'notify');
      if (announce) speak(state?.winner ? `${state.winner === 'white' ? 'Weiß' : 'Schwarz'} gewinnt. ${STATUS_LABEL[status] ?? ''}` : `Remis. ${STATUS_LABEL[status] ?? ''}`);
    }
    setShowResult(true);
    if (!myColor || status === 'aborted' || status === 'noStart' || sans.length < 2) return;
    const recId = `li-${full.id}`;
    const existing = useStore.getState().games.find((g) => g.id === recId);
    const tc = full.clock ? `${full.clock.initial / 60000}+${full.clock.increment / 1000}` : 'none';
    const rec: GameRecord = existing ?? {
      id: recId,
      date: full.createdAt || Date.now(),
      botId: 'import',
      botName: playerName(opp),
      botElo: opp?.rating ?? 0,
      userColor: myColor,
      result,
      reason: STATUS_LABEL[status] ?? status,
      startFen,
      sans,
      timeControl: tc,
      source: 'lichess',
      white: playerName(full.white),
      black: playerName(full.black),
      url: `https://lichess.org/${full.id}${myColor === 'black' ? '/black' : ''}`,
    };
    if (!existing) useStore.getState().saveGame(rec);
    setSavedRecord(rec);
    // Wertungsänderung und Eröffnungsname von Lichess nachladen
    window.setTimeout(() => {
      lichessApi
        .exportGame(full.id)
        .then(({ game }) => {
          const diff = game.players?.[myColor]?.ratingDiff;
          if (typeof diff === 'number') setRatingDiff(diff);
          const cand = lichessGameToCandidate(game, account?.id ?? '');
          if (cand?.game.opening) useStore.getState().updateGame(recId, { opening: cand.game.opening });
        })
        .catch(() => {});
    }, 1500);
  }, [over, full, state, status, myColor, sans, startFen, opp, account, announce, dictation]);

  // Automatische Auswertung, sobald die Fair-Play-Sperre aufgehoben ist
  useEffect(() => {
    const rec = savedRecord;
    if (!over || lock || !rec || review.status !== 'idle') return;
    if (useStore.getState().games.find((g) => g.id === rec.id)?.review) {
      setReview({ status: 'done', pct: 1, mistakes: useStore.getState().mistakes.filter((m) => m.gameId === rec.id).length });
      return;
    }
    setReview({ status: 'running', pct: 0, mistakes: 0 });
    reviewAndStore(rec, (d, t) => setReview((r) => ({ ...r, pct: d / t })))
      .then(() => setReview({ status: 'done', pct: 1, mistakes: useStore.getState().mistakes.filter((m) => m.gameId === rec.id).length }))
      .catch(() => setReview({ status: 'error', pct: 0, mistakes: 0 }));
  }, [over, lock, review.status, savedRecord]);

  const repertoire = useMemo(() => (over && myColor && sans.length ? checkRepertoire(startFen, sans, myColor) : null), [over, myColor, sans, startFen]);

  // ---------- Aktionen ----------
  const act = (p: Promise<unknown>, okText?: string) =>
    p.then(() => okText && toast({ icon: 'check', title: okText })).catch((e: Error) => toast({ icon: 'alert', tone: 'danger', title: 'Lichess lehnt ab', text: e.message }));

  const rematch = async () => {
    if (!full || !myColor || !opp) return;
    const color = opposite(myColor);
    const tc = full.clock
      ? { time: full.clock.initial / 60000, increment: full.clock.increment / 1000 }
      : full.daysPerTurn
        ? { days: full.daysPerTurn }
        : { time: 15, increment: 10 };
    try {
      if (opp.name && !opp.aiLevel) {
        await lichessApi.challenge({ username: opp.name, rated: full.rated, color, ...tc });
        toast({ icon: 'sword', title: 'Revanche angefragt', text: `Warte auf ${opp.name} …` });
        setShowResult(false);
      }
    } catch (e) {
      toast({ icon: 'alert', tone: 'danger', title: 'Revanche nicht möglich', text: (e as Error).message });
    }
  };

  // ---------- Darstellung ----------
  const oppDraw = oppColor ? (oppColor === 'white' ? state?.wdraw : state?.bdraw) : false;
  const myDraw = myColor ? (myColor === 'white' ? state?.wdraw : state?.bdraw) : false;
  const oppTakeback = oppColor ? (oppColor === 'white' ? state?.wtakeback : state?.btakeback) : false;
  const myTakeback = myColor ? (myColor === 'white' ? state?.wtakeback : state?.btakeback) : false;
  const claimIn = gone?.gone && gone.claimWinInSeconds !== undefined ? Math.max(0, gone.claimWinInSeconds - Math.floor((Date.now() - gone.at) / 1000)) : null;
  const canAbort = !over && !!myColor && moves.length < 2;
  const won = over && myColor && state?.winner === myColor;

  const resultTitle = !over
    ? ''
    : status === 'aborted'
      ? 'Partie abgebrochen'
      : !state?.winner
        ? 'Remis'
        : myColor
          ? won
            ? 'Du hast gewonnen!'
            : `${playerName(opp)} gewinnt`
          : `${state.winner === 'white' ? 'Weiß' : 'Schwarz'} gewinnt`;

  if (!full) {
    return (
      <Page>
        <PageHeader title="Lichess-Partie" back="/lichess" />
        <div className="card">
          {error ? (
            <EmptyState
              icon="alert"
              title="Partie nicht erreichbar"
              text={error}
              action={<Button onClick={() => navigate('/lichess')}>Zur Lichess-Übersicht</Button>}
            />
          ) : (
            <div className="empty">
              <Spinner />
              <p className="sa-mt-12">Verbinde mit der Lichess-Partie …</p>
            </div>
          )}
        </div>
      </Page>
    );
  }

  const topColor = opposite(orientation);

  const toolsContent = (
    <div className="col gap-12">
      <div className="notice is-warning small">
        <Icon name="eye" size={16} />
        <span>
          {correspondence
            ? 'Fernschach auf Lichess: Engine-Hilfe ist auch hier verboten – nutze für diese Stellung keine Analyse.'
            : 'Fair Play: Während der Partie sind Engine, Tutor und Eröffnungsbaum in der ganzen App gesperrt. Danach wird automatisch ausgewertet.'}
        </span>
      </div>

      <div className="spread">
        <b className="small">
          {full.rated ? 'Gewertet' : 'Ungewertet'} · {full.perf?.name ?? full.speed}
          {full.clock ? ` · ${full.clock.initial / 60000}+${full.clock.increment / 1000}` : full.daysPerTurn ? ` · ${full.daysPerTurn} Tage/Zug` : ''}
        </b>
        <a className="tiny" href={`https://lichess.org/${full.id}${myColor === 'black' ? '/black' : ''}`} target="_blank" rel="noreferrer">
          Auf Lichess öffnen
        </a>
      </div>

      {myColor && (
        <div className="card col gap-12">
          <div className="spread">
            <div>
              <div className="sa-semibold">Blind spielen</div>
              <div className="tiny muted">Figuren verdeckt – Züge per Text oder Stimme</div>
            </div>
            <Switch
              checked={blind}
              label="Blind spielen"
              onChange={(v) => {
                setBlind(v);
                if (v) setAnnounce(true);
              }}
            />
          </div>
          <div className="spread">
            <div>
              <div className="sa-semibold">Züge ansagen</div>
              <div className="tiny muted">Gegnerzüge werden vorgelesen</div>
            </div>
            <Switch checked={announce} label="Züge ansagen" onChange={setAnnounce} />
          </div>
          {blind && !over && (
            <Button
              size="sm"
              onClick={() => {
                setPeek(true);
                window.setTimeout(() => setPeek(false), 3500);
              }}
              disabled={peek}
            >
              <Icon name="eye" /> Kurz zeigen (3,5 s)
            </Button>
          )}
          {!over && (
            <form
              className="row gap-6"
              onSubmit={(e) => {
                e.preventDefault();
                if (moveText.trim() && tryTextMove([moveText.trim()])) setMoveText('');
              }}
            >
              <input className="input grow" placeholder="Zug, z. B. Sf3 oder e4" value={moveText} onChange={(e) => setMoveText(e.target.value)} autoCapitalize="none" autoCorrect="off" spellCheck={false} />
              <Button size="sm" type="submit" disabled={!moveText.trim() || !myTurn || !isLive}>
                Ziehen
              </Button>
              {speechInputSupported() && (
                <Button
                  type="button"
                  size="sm"
                  variant={dictation.listening ? 'primary' : 'secondary'}
                  onClick={() => (dictation.listening ? dictation.stop() : dictation.start())}
                  title="Züge per Stimme"
                >
                  <Icon name="mic" /> {dictation.listening ? 'Hört zu' : 'Stimme'}
                </Button>
              )}
            </form>
          )}
          {dictation.error && <div className="tiny sa-text-danger">{dictation.error}</div>}
          {dictation.listening && <div className="tiny muted">Sag z. B. „Springer f drei“, „e vier“, „Läufer schlägt c sechs“ oder „kurze Rochade“.</div>}
        </div>
      )}

      {myColor && (
        <div className="card col gap-8">
          <b className="small">Chat</b>
          <div className="col gap-4 sa-chat-scroll">
            {chat.length ? (
              chat.map((c, i) => (
                <div key={i} className="small">
                  <b className={c.username === 'lichess' ? 'dim' : undefined}>{c.username}:</b> <span className="muted">{c.text}</span>
                </div>
              ))
            ) : (
              <div className="tiny dim">Noch keine Nachrichten.</div>
            )}
          </div>
          <form
            className="row gap-6"
            onSubmit={(e) => {
              e.preventDefault();
              const t = chatText.trim();
              if (!t) return;
              setChatText('');
              void act(lichessApi.chat(id, t));
            }}
          >
            <input className="input grow" placeholder="Nachricht an den Gegner" maxLength={140} value={chatText} onChange={(e) => setChatText(e.target.value)} />
            <Button size="sm" type="submit" disabled={!chatText.trim()}>
              Senden
            </Button>
          </form>
        </div>
      )}
    </div>
  );

  return (
    <Page width="wide" className="sa-board-page sa-lichess-board">
      {/* Kompakte mobile Kopfzeile (< 1024 px) */}
      <header className="sa-mobile-topbar">
        <IconButton icon="left" size="sm" label="Zurück" onClick={() => back('/lichess')} />
        <div className="sa-mobile-top-main">
          <span className="sa-mobile-top-title">{full.perf?.name ?? 'Lichess'}</span>
          {full.clock && (
            <span className="badge sa-tnum">
              {full.clock.initial / 60000}+{full.clock.increment / 1000}
            </span>
          )}
          {over && <span className="badge is-accent">{resultTitle}</span>}
        </div>
        <div className="sa-mobile-top-actions">
          <IconButton icon="settings" size="sm" label="Einstellungen" aria-haspopup="dialog" onClick={openSettings} />
          <IconButton icon="more" size="sm" label="Chat und Optionen" onClick={() => setToolsOpen(true)} />
        </div>
      </header>

      <PageHeader
        title="Lichess-Partie"
        back="/lichess"
        actions={
          <IconButton
            icon="panelRight"
            size="sm"
            label={panelCollapsed ? 'Seitenleiste einblenden' : 'Seitenleiste einklappen'}
            active={!panelCollapsed}
            onClick={togglePanel}
          />
        }
      />

      <div className="board-layout" data-panel-collapsed={panelCollapsed ? '' : undefined}>
        <div className="board-col">
          {/* Dringende Live-Anfragen mobil kompakt direkt über dem Brett */}
          {!over && oppDraw && (
            <div className="only-mobile sa-inline-bar is-info">
              <span className="sa-semibold">Remis angeboten</span>
              <div className="row gap-4">
                <Button variant="primary" size="sm" onClick={() => void act(lichessApi.draw(id, true))}>
                  Ja
                </Button>
                <Button size="sm" onClick={() => void act(lichessApi.draw(id, false))}>
                  Nein
                </Button>
              </div>
            </div>
          )}
          {!over && oppTakeback && (
            <div className="only-mobile sa-inline-bar is-warn">
              <span className="sa-semibold">Zurücknahme?</span>
              <div className="row gap-4">
                <Button variant="primary" size="sm" onClick={() => void act(lichessApi.takeback(id, true))}>
                  Ja
                </Button>
                <Button size="sm" onClick={() => void act(lichessApi.takeback(id, false))}>
                  Nein
                </Button>
              </div>
            </div>
          )}
          {!over && gone?.gone && !claimIn && (
            <div className="only-mobile sa-inline-bar is-warn">
              <span className="sa-semibold">Gegner weg</span>
              <div className="row gap-4">
                <Button variant="primary" size="sm" onClick={() => void act(lichessApi.action(id, 'claim-victory'))}>
                  Sieg
                </Button>
                <Button size="sm" onClick={() => void act(lichessApi.action(id, 'claim-draw'))}>
                  Remis
                </Button>
              </div>
            </div>
          )}

          <LichessPlayerStrip
            color={topColor}
            player={full[topColor]}
            isMe={topColor === myColor}
            isTurn={turn === topColor}
            isGone={topColor === oppColor && Boolean(gone?.gone)}
            blind={blind}
            shownFen={shownFen}
            clockMs={full.clock && state ? remaining(topColor) : null}
            over={over}
          />

          <div className="sa-board-fit">
            <div className="board-row">
              <div className="board-size no-eval">
                <Board
                  fen={shownFen}
                  orientation={orientation}
                  movable={!over && myColor && isLive && !pending ? myColor : null}
                  premovable={!over && !!myColor && isLive}
                  viewOnly={!isLive}
                  lastMove={shownLast}
                  check={new Chess(shownFen).inCheck()}
                  onMove={(f, t, p) => void sendMove(f, t, p)}
                  className={blind && !peek && !over ? 'board-blind' : ''}
                  onNavigate={(d) => selectPly(shownPly + (d === 'prev' ? -1 : 1))}
                />
              </div>
            </div>
          </div>

          <LichessPlayerStrip
            color={orientation}
            player={full[orientation]}
            isMe={orientation === myColor}
            isTurn={turn === orientation}
            isGone={orientation === oppColor && Boolean(gone?.gone)}
            blind={blind}
            shownFen={shownFen}
            clockMs={full.clock && state ? remaining(orientation) : null}
            over={over}
          />

          {liveSans.length > 0 && (
            <MoveStrip
              startFen={startFen}
              sans={liveSans}
              shown={shownPly}
              onSelect={selectPly}
            />
          )}

          {panelCollapsed && myColor && (
            <div className="sa-stage-quickbar">
              {!over ? (
                <>
                  {canAbort ? (
                    <Button size="sm" onClick={() => void act(lichessApi.action(id, 'abort'), 'Partie abgebrochen')}>
                      <Icon name="x" size={14} /> Abbrechen
                    </Button>
                  ) : (
                    <Button size="sm" disabled={!!myTakeback || moves.length < 1} onClick={() => void act(lichessApi.takeback(id, true), 'Zurücknahme angefragt')}>
                      <Icon name="undo" size={14} /> Zurücknahme
                    </Button>
                  )}
                  <Button size="sm" disabled={!!myDraw || moves.length < 2} onClick={() => void act(lichessApi.draw(id, true), 'Remis angeboten')}>
                    <Icon name="handshake" size={14} /> Remis
                  </Button>
                  <Button size="sm" variant="danger" onClick={() => setConfirm('resign')}>
                    <Icon name="flag" size={14} /> Aufgeben
                  </Button>
                </>
              ) : (
                <>
                  {savedRecord && (
                    <Button variant="primary" size="sm" onClick={() => navigate(`/review/${savedRecord.id}`)} disabled={lock}>
                      <Icon name="search" size={14} /> Analysieren
                    </Button>
                  )}
                  <Button size="sm" onClick={() => navigate('/lichess')}>
                    Neue Partie
                  </Button>
                </>
              )}
            </div>
          )}
        </div>

        <div className="side-panel">
          <div className="notice is-warning small">
            <Icon name="eye" size={16} />
            <span>
              {correspondence
                ? 'Fernschach auf Lichess: Engine-Hilfe ist auch hier verboten – nutze für diese Stellung keine Analyse.'
                : 'Fair Play: Während der Partie sind Engine, Tutor und Eröffnungsbaum in der ganzen App gesperrt. Danach wird automatisch ausgewertet.'}
            </span>
          </div>

          <div className="card col gap-6">
            <div className="spread">
              <b>
                {full.rated ? 'Gewertet' : 'Ungewertet'} · {full.perf?.name ?? full.speed}
                {full.clock ? ` · ${full.clock.initial / 60000}+${full.clock.increment / 1000}` : full.daysPerTurn ? ` · ${full.daysPerTurn} Tage/Zug` : ''}
              </b>
              <a className="tiny" href={`https://lichess.org/${full.id}${myColor === 'black' ? '/black' : ''}`} target="_blank" rel="noreferrer">
                Auf Lichess öffnen
              </a>
            </div>
            {over ? (
              <div className="small">
                <b>{resultTitle}</b> · {STATUS_LABEL[status] ?? status}
              </div>
            ) : myColor ? (
              <div className="small muted">{myTurn ? 'Du bist am Zug.' : pending ? 'Zug wird gesendet …' : 'Gegner ist am Zug.'}</div>
            ) : (
              <div className="small muted">Du schaust zu.</div>
            )}
            {error && <div className="tiny sa-text-danger">{error}</div>}
          </div>

          {!over && oppDraw && (
            <div className="feedback info fade-in sa-align-center">
              <div className="icon">
                <Icon name="handshake" size={16} />
              </div>
              <div className="grow">
                <h3>Remis angeboten</h3>
                <p>{playerName(opp)} bietet Remis an.</p>
              </div>
              <div className="row gap-6">
                <Button variant="primary" size="sm" onClick={() => void act(lichessApi.draw(id, true))}>
                  Annehmen
                </Button>
                <Button size="sm" onClick={() => void act(lichessApi.draw(id, false))}>
                  Ablehnen
                </Button>
              </div>
            </div>
          )}
          {!over && oppTakeback && (
            <div className="feedback warn fade-in sa-align-center">
              <div className="icon">
                <Icon name="undo" size={16} />
              </div>
              <div className="grow">
                <h3>Zurücknahme gewünscht</h3>
                <p>{playerName(opp)} möchte einen Zug zurücknehmen.</p>
              </div>
              <div className="row gap-6">
                <Button variant="primary" size="sm" onClick={() => void act(lichessApi.takeback(id, true))}>
                  Erlauben
                </Button>
                <Button size="sm" onClick={() => void act(lichessApi.takeback(id, false))}>
                  Ablehnen
                </Button>
              </div>
            </div>
          )}
          {!over && gone?.gone && (
            <div className="feedback warn fade-in sa-feedback-col">
              <div>
                <h3>Gegner hat die Partie verlassen</h3>
                <p>{claimIn ? `Du kannst in ${claimIn} s den Sieg beanspruchen.` : 'Du kannst jetzt den Sieg oder ein Remis beanspruchen.'}</p>
              </div>
              {!claimIn && (
                <div className="row gap-6 sa-mt-8">
                  <Button variant="primary" size="sm" className="grow" onClick={() => void act(lichessApi.action(id, 'claim-victory'))}>
                    Sieg beanspruchen
                  </Button>
                  <Button size="sm" className="grow" onClick={() => void act(lichessApi.action(id, 'claim-draw'))}>
                    Remis beanspruchen
                  </Button>
                </div>
              )}
            </div>
          )}

          {!over && myColor && (
            <div className="board-controls">
              {canAbort ? (
                <Button onClick={() => void act(lichessApi.action(id, 'abort'), 'Partie abgebrochen')}>
                  <Icon name="x" /> Abbrechen
                </Button>
              ) : (
                <Button disabled={!!myTakeback || moves.length < 1} onClick={() => void act(lichessApi.takeback(id, true), 'Zurücknahme angefragt')}>
                  <Icon name="undo" /> {myTakeback ? 'Angefragt' : 'Zurücknahme'}
                </Button>
              )}
              <Button disabled={!!myDraw || moves.length < 2} onClick={() => void act(lichessApi.draw(id, true), 'Remis angeboten')}>
                <Icon name="handshake" /> {myDraw ? 'Angeboten' : 'Remis'}
              </Button>
              <Button variant="danger" onClick={() => setConfirm('resign')}>
                <Icon name="flag" /> Aufgeben
              </Button>
            </div>
          )}

          {over && (
            <div className="board-controls">
              {savedRecord && (
                <Button variant="primary" onClick={() => navigate(`/review/${savedRecord.id}`)} disabled={lock}>
                  <Icon name="search" /> Analysieren
                </Button>
              )}
              {myColor && status !== 'aborted' && !opp?.aiLevel && (
                <Button onClick={() => void rematch()}>
                  <Icon name="refresh" /> Revanche
                </Button>
              )}
              <Button onClick={() => navigate('/lichess')}>
                <Icon name="play" /> Neue Partie
              </Button>
            </div>
          )}

          {myColor && (
            <div className="card col gap-12">
              <div className="spread">
                <div>
                  <div className="sa-semibold">Blind spielen</div>
                  <div className="tiny muted">Figuren verdeckt – Züge per Text oder Stimme</div>
                </div>
                <Switch
                  checked={blind}
                  label="Blind spielen"
                  onChange={(v) => {
                    setBlind(v);
                    if (v) setAnnounce(true);
                  }}
                />
              </div>
              <div className="spread">
                <div>
                  <div className="sa-semibold">Züge ansagen</div>
                  <div className="tiny muted">Gegnerzüge werden vorgelesen</div>
                </div>
                <Switch checked={announce} label="Züge ansagen" onChange={setAnnounce} />
              </div>
              {blind && !over && (
                <Button
                  size="sm"
                  onClick={() => {
                    setPeek(true);
                    window.setTimeout(() => setPeek(false), 3500);
                  }}
                  disabled={peek}
                >
                  <Icon name="eye" /> Kurz zeigen (3,5 s)
                </Button>
              )}
              {!over && (
                <form
                  className="row gap-6"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (moveText.trim() && tryTextMove([moveText.trim()])) setMoveText('');
                  }}
                >
                  <input className="input grow" placeholder="Zug, z. B. Sf3 oder e4" value={moveText} onChange={(e) => setMoveText(e.target.value)} autoCapitalize="none" autoCorrect="off" spellCheck={false} />
                  <Button size="sm" type="submit" disabled={!moveText.trim() || !myTurn || !isLive}>
                    Ziehen
                  </Button>
                  {speechInputSupported() && (
                    <Button
                      type="button"
                      size="sm"
                      variant={dictation.listening ? 'primary' : 'secondary'}
                      onClick={() => (dictation.listening ? dictation.stop() : dictation.start())}
                      title="Züge per Stimme"
                    >
                      <Icon name="mic" /> {dictation.listening ? 'Hört zu' : 'Stimme'}
                    </Button>
                  )}
                </form>
              )}
              {dictation.error && <div className="tiny sa-text-danger">{dictation.error}</div>}
              {dictation.listening && <div className="tiny muted">Sag z. B. „Springer f drei“, „e vier“, „Läufer schlägt c sechs“ oder „kurze Rochade“.</div>}
            </div>
          )}

          {myColor && (
            <div className="card col gap-8">
              <b className="small">Chat</b>
              <div className="col gap-4 sa-chat-scroll">
                {chat.length ? (
                  chat.map((c, i) => (
                    <div key={i} className="small">
                      <b className={c.username === 'lichess' ? 'dim' : undefined}>{c.username}:</b> <span className="muted">{c.text}</span>
                    </div>
                  ))
                ) : (
                  <div className="tiny dim">Noch keine Nachrichten.</div>
                )}
              </div>
              <form
                className="row gap-6"
                onSubmit={(e) => {
                  e.preventDefault();
                  const t = chatText.trim();
                  if (!t) return;
                  setChatText('');
                  void act(lichessApi.chat(id, t));
                }}
              >
                <input className="input grow" placeholder="Nachricht an den Gegner" maxLength={140} value={chatText} onChange={(e) => setChatText(e.target.value)} />
                <Button size="sm" type="submit" disabled={!chatText.trim()}>
                  Senden
                </Button>
              </form>
            </div>
          )}
        </div>
      </div>

      {/* Kompakte mobile Aktionsleiste unten (< 1024 px): kein Scrollen */}
      {myColor && (
        <div className="sa-mobile-dock" role="toolbar" aria-label="Lichess-Partie-Steuerung">
          {!over ? (
            <>
              <div className="sa-dock-group">
                {canAbort ? (
                  <button
                    type="button"
                    className="sa-dock-btn"
                    onClick={() => void act(lichessApi.action(id, 'abort'), 'Partie abgebrochen')}
                    aria-label="Abbrechen"
                    title="Abbrechen"
                  >
                    <Icon name="x" size={20} />
                    <span className="sa-dock-label">Abbrechen</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    className="sa-dock-btn"
                    disabled={!!myTakeback || moves.length < 1}
                    onClick={() => void act(lichessApi.takeback(id, true), 'Zurücknahme angefragt')}
                    aria-label="Zurücknahme"
                    title="Zurücknahme"
                  >
                    <Icon name="undo" size={20} />
                    <span className="sa-dock-label">Zurück</span>
                  </button>
                )}
                <button
                  type="button"
                  className="sa-dock-btn"
                  disabled={!!myDraw || moves.length < 2}
                  onClick={() => void act(lichessApi.draw(id, true), 'Remis angeboten')}
                  aria-label="Remis anbieten"
                  title="Remis anbieten"
                >
                  <Icon name="handshake" size={20} />
                  <span className="sa-dock-label">Remis</span>
                </button>
                {blind && (
                  <button
                    type="button"
                    className="sa-dock-btn"
                    disabled={peek}
                    onClick={() => {
                      setPeek(true);
                      window.setTimeout(() => setPeek(false), 3500);
                    }}
                    aria-label="Kurz zeigen"
                    title="Kurz zeigen"
                  >
                    <Icon name="eye" size={20} />
                    <span className="sa-dock-label">Zeigen</span>
                  </button>
                )}
              </div>
              <div className="sa-dock-group">
                <button
                  type="button"
                  className="sa-dock-btn"
                  onClick={() => setToolsOpen(true)}
                  aria-label="Chat und Optionen"
                  title="Chat & Optionen"
                >
                  <Icon name="more" size={20} />
                  <span className="sa-dock-label">Mehr</span>
                  {chat.length > 0 && <span className="sa-dock-badge">{chat.length}</span>}
                </button>
                <button
                  type="button"
                  className="sa-dock-btn is-danger"
                  onClick={() => setConfirm('resign')}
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
                {status !== 'aborted' && !opp?.aiLevel && (
                  <button type="button" className="sa-dock-btn" onClick={() => void rematch()} aria-label="Revanche">
                    <Icon name="refresh" size={20} />
                    <span className="sa-dock-label">Revanche</span>
                  </button>
                )}
                <button type="button" className="sa-dock-btn" onClick={() => navigate('/lichess')} aria-label="Neue Partie">
                  <Icon name="play" size={20} />
                  <span className="sa-dock-label">Neu</span>
                </button>
              </div>
              {savedRecord && (
                <button
                  type="button"
                  className="sa-dock-btn is-primary"
                  onClick={() => navigate(`/review/${savedRecord.id}`)}
                  disabled={lock}
                  aria-label="Analysieren"
                >
                  <Icon name="search" size={18} />
                  <span>Analysieren</span>
                </button>
              )}
            </>
          )}
        </div>
      )}

      <Dialog open={toolsOpen} onClose={() => setToolsOpen(false)} title="Chat & Optionen">
        {toolsContent}
      </Dialog>

      <Dialog
        open={!!confirm}
        onClose={() => setConfirm(null)}
        title="Wirklich aufgeben?"
        actions={
          <>
            <Button onClick={() => setConfirm(null)}>Weiterspielen</Button>
            <Button
              variant="danger"
              onClick={() => {
                setConfirm(null);
                void act(lichessApi.action(id, 'resign'));
              }}
            >
              Aufgeben
            </Button>
          </>
        }
      >
        <p className="muted">Die Partie wird auf Lichess als Niederlage gewertet.</p>
      </Dialog>

      <Dialog open={showResult && over} onClose={() => setShowResult(false)} title={resultTitle || 'Partie beendet'}>
        <div className="sa-center-hero">
          <div className={`sa-result-icon ${won ? 'is-win' : ''}`}>
            <Icon name={won ? 'trophy' : !state?.winner ? 'handshake' : 'sword'} size={28} />
          </div>
          <p className="muted">{STATUS_LABEL[status] ?? status}</p>
          {ratingDiff !== null && full.rated && (
            <div className="row sa-center-row sa-my-12 gap-8">
              <span className="muted small">Lichess-Wertung</span>
              <b className={`sa-result-diff ${ratingDiff >= 0 ? 'up' : 'down'}`}>
                {ratingDiff >= 0 ? '+' : ''}
                {ratingDiff}
              </b>
            </div>
          )}
          {repertoire && !repertoire.empty && (
            <div className="card-flat small sa-repertoire-box">
              <b>Repertoire-Check</b>
              <p className="muted sa-mt-4">
                {repertoire.deviation
                  ? repertoire.deviation.byUser
                    ? `Zug ${repertoire.deviation.moveNo}: Du hast ${repertoire.deviation.played} gespielt – dein Repertoire sagt ${repertoire.deviation.expected.join(' oder ')} (${repertoire.deviation.source}).`
                    : `Zug ${repertoire.deviation.moveNo}: Der Gegner hat mit ${repertoire.deviation.played} dein Repertoire verlassen (${repertoire.inBook} Halbzüge im Repertoire).`
                  : repertoire.inBook
                    ? `Du bist ${repertoire.inBook} Halbzüge in deinem Repertoire geblieben.`
                    : 'Diese Eröffnung kommt in deinem Repertoire nicht vor.'}
              </p>
            </div>
          )}
          {savedRecord && (
            <p className="small muted sa-my-12">
              {lock
                ? 'Auswertung startet, sobald Lichess die Partie freigibt …'
                : review.status === 'running'
                  ? `Stockfish wertet aus … ${Math.round(review.pct * 100)} %`
                  : review.status === 'done'
                    ? review.mistakes
                      ? `Ausgewertet – ${review.mistakes} ${review.mistakes === 1 ? 'Fehler wurde' : 'Fehler wurden'} zu Trainingsaufgaben.`
                      : 'Ausgewertet – keine groben Fehler gefunden.'
                    : review.status === 'error'
                      ? 'Die Auswertung ist fehlgeschlagen – in der Analyse erneut versuchen.'
                      : ''}
            </p>
          )}
          <div className="col gap-8 sa-full-width">
            {savedRecord && (
              <Button variant="primary" size="lg" block onClick={() => navigate(`/review/${savedRecord.id}`)} disabled={lock}>
                <Icon name="search" /> Partie analysieren
              </Button>
            )}
            {myColor && status !== 'aborted' && !opp?.aiLevel && (
              <Button block onClick={() => void rematch()}>
                <Icon name="refresh" /> Revanche
              </Button>
            )}
            <Button block onClick={() => setShowResult(false)}>
              Brett ansehen
            </Button>
          </div>
        </div>
      </Dialog>
    </Page>
  );
}
