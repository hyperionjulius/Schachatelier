// Echte Lichess-Partie über die Board-API. Fair Play: hier gibt es bewusst keine Engine, keinen Tutor
// und keinen Eröffnungsbaum – erst nach der Partie wird ausgewertet.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chess, type Square } from 'chess.js';
import Board from '../components/Board';
import Icon from '../components/Icon';
import MoveStrip from '../components/MoveStrip';
import { Captured, Modal, Toggle, toast } from '../components/ui';
import { START_FEN, opposite, type Color } from '../lib/chess';
import { moveSound, playSound } from '../lib/sound';
import { navigate } from '../lib/router';
import { useStore } from '../lib/store';
import { FINISHED_STATUS, STATUS_LABEL, lichessApi, normalizeCastling, useLichess } from '../lib/lichess';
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
  speed: string;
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

export default function LichessGame({ id }: { id: string }) {
  const account = useLichess((s) => s.account);
  const lock = useLichess((s) => s.live.lock);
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
  const shownPly = viewPly ?? fens.length - 1;
  const shownFen = viewPly === null ? liveFen : fens[viewPly];
  const shownLast = viewPly === null ? liveLast : lasts[viewPly];
  const correspondence = full?.speed === 'correspondence';
  const opp = myColor ? full?.[opposite(myColor)] : undefined;
  const oppColor: Color | null = myColor ? opposite(myColor) : null;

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
      setViewPly(null);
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
      if (!myTurn || pending || viewPly !== null) return false;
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
        toast({ icon: '!', title: 'Zug nicht angenommen', text: e.message });
      });
      return true;
    },
    [myTurn, pending, viewPly, liveFen, id],
  );

  const tryTextMove = useCallback(
    (inputs: string[]) => {
      if (!myTurn) {
        if (announce) speak('Du bist nicht am Zug.');
        toast({ icon: '…', title: 'Du bist nicht am Zug' });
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
      toast({ icon: '?', title: 'Zug nicht erkannt', text: inputs[0] });
      return false;
    },
    [myTurn, liveFen, sendMove, announce],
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
    p.then(() => okText && toast({ icon: '✓', title: okText })).catch((e: Error) => toast({ icon: '!', title: 'Lichess lehnt ab', text: e.message }));

  const rematch = async () => {
    if (!full || !myColor || !opp) return;
    const color = opposite(myColor);
    const tc = full.clock
      ? { time: full.clock.initial / 60000, increment: full.clock.increment / 1000 }
      : full.daysPerTurn
        ? { days: full.daysPerTurn }
        : { time: 15, increment: 10 };
    try {
      if (opp.aiLevel) {
        const r = await lichessApi.challengeAi({ level: opp.aiLevel, color, ...tc });
        if (r.gameId) navigate(`/lichess/game/${r.gameId}`, { replace: true });
      } else if (opp.name) {
        await lichessApi.challenge({ username: opp.name, rated: full.rated, color, ...tc });
        toast({ icon: '⚔', title: 'Revanche angefragt', text: `Warte auf ${opp.name} …` });
        setShowResult(false);
      }
    } catch (e) {
      toast({ icon: '!', title: 'Revanche nicht möglich', text: (e as Error).message });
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

  const Strip = ({ color }: { color: Color }) => {
    const p = full?.[color];
    const isMe = color === myColor;
    return (
      <div className="player-strip">
        <div className="avatar" style={{ background: color === 'white' ? '#e9ebee' : '#15171c', color: color === 'white' ? '#111' : '#eee', border: '1px solid var(--line-2)' }}>
          {p?.aiLevel ? <Icon name="bot" size={16} /> : isMe ? <Icon name="user" size={16} /> : color === 'white' ? '♔' : '♚'}
        </div>
        <div className="grow" style={{ minWidth: 0 }}>
          <div className="row" style={{ gap: 8 }}>
            <span className="name" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {playerName(p)}
              {isMe ? ' (du)' : ''}
            </span>
            {p?.rating ? (
              <span className="sub">
                ({p.rating}
                {p.provisional ? '?' : ''})
              </span>
            ) : null}
            {!over && turn === color && <span className="badge green">am Zug</span>}
            {color === oppColor && gone?.gone && <span className="badge red">weg</span>}
          </div>
          {!blind && <Captured fen={shownFen} color={color} />}
        </div>
        {full?.clock && state && (
          <div className={`clock ${turn === color && !over ? 'active' : ''} ${remaining(color) < 20_000 && !over ? 'low' : ''}`}>{fmtClock(remaining(color))}</div>
        )}
      </div>
    );
  };

  if (!full) {
    return (
      <div className="page">
        <div className="card empty">
          {error ? (
            <>
              <p>{error}</p>
              <button className="btn" style={{ marginTop: 12 }} onClick={() => navigate('/lichess')}>
                Zur Lichess-Übersicht
              </button>
            </>
          ) : (
            <>
              <span className="spinner" />
              <p style={{ marginTop: 10 }}>Verbinde mit der Lichess-Partie …</p>
            </>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="page page-wide">
      <div className="board-layout">
        <div className="board-col">
          <Strip color={opposite(orientation)} />
          <div className="board-size no-eval">
            <Board
              fen={shownFen}
              orientation={orientation}
              movable={!over && myColor && viewPly === null && !pending ? myColor : null}
              premovable={!over && !!myColor && viewPly === null}
              lastMove={shownLast}
              check={new Chess(shownFen).inCheck()}
              onMove={(f, t, p) => void sendMove(f, t, p)}
              className={blind && !peek && !over ? 'board-blind' : ''}
              onNavigate={(d) => setViewPly(d === 'prev' ? Math.max(0, shownPly - 1) : shownPly + 1 >= fens.length - 1 ? null : shownPly + 1)}
            />
          </div>
          <Strip color={orientation} />
          <MoveStrip startFen={startFen} sans={liveSans} shown={viewPly ?? liveSans.length} onSelect={(i) => setViewPly(i >= fens.length - 1 ? null : Math.max(0, i))} />
        </div>

        <div className="side-panel">
          <div className="card-flat small row" style={{ gap: 8, alignItems: 'flex-start' }}>
            <Icon name="eye" size={15} style={{ color: 'var(--gold)', flexShrink: 0, marginTop: 2 }} />
            <span className="muted">
              {correspondence
                ? 'Fernschach auf Lichess: Engine-Hilfe ist auch hier verboten – nutze für diese Stellung keine Analyse.'
                : 'Fair Play: Während der Partie sind Engine, Tutor und Eröffnungsbaum in der ganzen App gesperrt. Danach wird automatisch ausgewertet.'}
            </span>
          </div>

          <div className="card col" style={{ gap: 6 }}>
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
            {error && <div className="tiny" style={{ color: 'var(--red)' }}>{error}</div>}
          </div>

          {!over && oppDraw && (
            <div className="feedback info fade-in" style={{ alignItems: 'center' }}>
              <div className="icon">
                <Icon name="handshake" size={16} />
              </div>
              <div className="grow">
                <h3>Remis angeboten</h3>
                <p>{playerName(opp)} bietet Remis an.</p>
              </div>
              <div className="row" style={{ gap: 6 }}>
                <button className="btn btn-primary btn-sm" onClick={() => void act(lichessApi.draw(id, true))}>
                  Annehmen
                </button>
                <button className="btn btn-sm" onClick={() => void act(lichessApi.draw(id, false))}>
                  Ablehnen
                </button>
              </div>
            </div>
          )}
          {!over && oppTakeback && (
            <div className="feedback warn fade-in" style={{ alignItems: 'center' }}>
              <div className="icon">
                <Icon name="undo" size={16} />
              </div>
              <div className="grow">
                <h3>Zurücknahme gewünscht</h3>
                <p>{playerName(opp)} möchte einen Zug zurücknehmen.</p>
              </div>
              <div className="row" style={{ gap: 6 }}>
                <button className="btn btn-primary btn-sm" onClick={() => void act(lichessApi.takeback(id, true))}>
                  Erlauben
                </button>
                <button className="btn btn-sm" onClick={() => void act(lichessApi.takeback(id, false))}>
                  Ablehnen
                </button>
              </div>
            </div>
          )}
          {!over && gone?.gone && (
            <div className="feedback warn fade-in" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
              <div>
                <h3>Gegner hat die Partie verlassen</h3>
                <p>{claimIn ? `Du kannst in ${claimIn} s den Sieg beanspruchen.` : 'Du kannst jetzt den Sieg oder ein Remis beanspruchen.'}</p>
              </div>
              {!claimIn && (
                <div className="row" style={{ gap: 6, marginTop: 8 }}>
                  <button className="btn btn-primary btn-sm grow" onClick={() => void act(lichessApi.action(id, 'claim-victory'))}>
                    Sieg beanspruchen
                  </button>
                  <button className="btn btn-sm grow" onClick={() => void act(lichessApi.action(id, 'claim-draw'))}>
                    Remis beanspruchen
                  </button>
                </div>
              )}
            </div>
          )}

          {!over && myColor && (
            <div className="board-controls">
              {canAbort ? (
                <button className="btn" onClick={() => void act(lichessApi.action(id, 'abort'), 'Partie abgebrochen')}>
                  <Icon name="x" /> Abbrechen
                </button>
              ) : (
                <button className="btn" disabled={!!myTakeback || moves.length < 1} onClick={() => void act(lichessApi.takeback(id, true), 'Zurücknahme angefragt')}>
                  <Icon name="undo" /> {myTakeback ? 'Angefragt' : 'Zurücknahme'}
                </button>
              )}
              <button className="btn" disabled={!!myDraw || moves.length < 2} onClick={() => void act(lichessApi.draw(id, true), 'Remis angeboten')}>
                <Icon name="handshake" /> {myDraw ? 'Angeboten' : 'Remis'}
              </button>
              <button className="btn btn-danger" onClick={() => setConfirm('resign')}>
                <Icon name="flag" /> Aufgeben
              </button>
            </div>
          )}

          {over && (
            <div className="board-controls">
              {savedRecord && (
                <button className="btn btn-primary" onClick={() => navigate(`/review/${savedRecord.id}`)} disabled={lock}>
                  <Icon name="search" /> Analysieren
                </button>
              )}
              {myColor && status !== 'aborted' && (
                <button className="btn" onClick={() => void rematch()}>
                  <Icon name="refresh" /> Revanche
                </button>
              )}
              <button className="btn" onClick={() => navigate('/lichess')}>
                <Icon name="play" /> Neue Partie
              </button>
            </div>
          )}

          {myColor && (
            <div className="card col" style={{ gap: 10 }}>
              <div className="spread">
                <div>
                  <div style={{ fontWeight: 600 }}>Blind spielen</div>
                  <div className="tiny muted">Figuren verdeckt – Züge per Text oder Stimme</div>
                </div>
                <Toggle
                  on={blind}
                  onChange={(v) => {
                    setBlind(v);
                    if (v) setAnnounce(true);
                  }}
                />
              </div>
              <div className="spread">
                <div>
                  <div style={{ fontWeight: 600 }}>Züge ansagen</div>
                  <div className="tiny muted">Gegnerzüge werden vorgelesen</div>
                </div>
                <Toggle on={announce} onChange={setAnnounce} />
              </div>
              {blind && !over && (
                <button
                  className="btn btn-sm"
                  onClick={() => {
                    setPeek(true);
                    window.setTimeout(() => setPeek(false), 3500);
                  }}
                  disabled={peek}
                >
                  <Icon name="eye" /> Kurz zeigen (3,5 s)
                </button>
              )}
              {!over && (
                <form
                  className="row"
                  style={{ gap: 6 }}
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (moveText.trim() && tryTextMove([moveText.trim()])) setMoveText('');
                  }}
                >
                  <input className="input grow" placeholder="Zug, z. B. Sf3 oder e4" value={moveText} onChange={(e) => setMoveText(e.target.value)} autoCapitalize="none" autoCorrect="off" spellCheck={false} />
                  <button className="btn btn-sm" type="submit" disabled={!moveText.trim() || !myTurn}>
                    Ziehen
                  </button>
                  {speechInputSupported() && (
                    <button
                      type="button"
                      className={`btn btn-sm ${dictation.listening ? 'btn-blue' : ''}`}
                      onClick={() => (dictation.listening ? dictation.stop() : dictation.start())}
                      title="Züge per Stimme"
                    >
                      <Icon name="sound" /> {dictation.listening ? 'Hört zu' : 'Stimme'}
                    </button>
                  )}
                </form>
              )}
              {dictation.error && <div className="tiny" style={{ color: 'var(--red)' }}>{dictation.error}</div>}
              {dictation.listening && <div className="tiny muted">Sag z. B. „Springer f drei“, „e vier“, „Läufer schlägt c sechs“ oder „kurze Rochade“.</div>}
            </div>
          )}

          {myColor && (
            <div className="card col" style={{ gap: 8 }}>
              <b className="small">Chat</b>
              <div className="col" style={{ gap: 4, maxHeight: 160, overflowY: 'auto' }}>
                {chat.length ? (
                  chat.map((c, i) => (
                    <div key={i} className="small">
                      <b style={{ color: c.username === 'lichess' ? 'var(--text-3)' : undefined }}>{c.username}:</b> <span className="muted">{c.text}</span>
                    </div>
                  ))
                ) : (
                  <div className="tiny dim">Noch keine Nachrichten.</div>
                )}
              </div>
              <form
                className="row"
                style={{ gap: 6 }}
                onSubmit={(e) => {
                  e.preventDefault();
                  const t = chatText.trim();
                  if (!t) return;
                  setChatText('');
                  void act(lichessApi.chat(id, t));
                }}
              >
                <input className="input grow" placeholder="Nachricht an den Gegner" maxLength={140} value={chatText} onChange={(e) => setChatText(e.target.value)} />
                <button className="btn btn-sm" type="submit" disabled={!chatText.trim()}>
                  Senden
                </button>
              </form>
            </div>
          )}
        </div>
      </div>

      {confirm && (
        <Modal onClose={() => setConfirm(null)}>
          <h2>Wirklich aufgeben?</h2>
          <p className="muted" style={{ margin: '10px 0 18px' }}>
            Die Partie wird auf Lichess als Niederlage gewertet.
          </p>
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <button className="btn" onClick={() => setConfirm(null)}>
              Weiterspielen
            </button>
            <button
              className="btn btn-danger"
              onClick={() => {
                setConfirm(null);
                void act(lichessApi.action(id, 'resign'));
              }}
            >
              Aufgeben
            </button>
          </div>
        </Modal>
      )}

      {showResult && over && (
        <Modal onClose={() => setShowResult(false)}>
          <div style={{ textAlign: 'center' }}>
            <div style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 56, height: 56, borderRadius: 999, background: 'var(--panel-2)', border: '1px solid var(--line)', color: won ? 'var(--accent)' : 'var(--text-2)', marginBottom: 10 }}>
              <Icon name={won ? 'trophy' : !state?.winner ? 'handshake' : 'sword'} size={28} />
            </div>
            <h2 style={{ fontSize: 26 }}>{resultTitle}</h2>
            <p className="muted">{STATUS_LABEL[status] ?? status}</p>
            {ratingDiff !== null && full.rated && (
              <div className="row" style={{ justifyContent: 'center', margin: '12px 0', gap: 8 }}>
                <span className="muted small">Lichess-Wertung</span>
                <b className={ratingDiff >= 0 ? 'up' : 'down'} style={{ fontSize: 20 }}>
                  {ratingDiff >= 0 ? '+' : ''}
                  {ratingDiff}
                </b>
              </div>
            )}
            {repertoire && !repertoire.empty && (
              <div className="card-flat small" style={{ textAlign: 'left', margin: '12px 0' }}>
                <b>Repertoire-Check</b>
                <p className="muted" style={{ marginTop: 4 }}>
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
              <p className="small muted" style={{ margin: '8px 0 16px' }}>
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
            <div className="col">
              {savedRecord && (
                <button className="btn btn-primary btn-lg" onClick={() => navigate(`/review/${savedRecord.id}`)} disabled={lock}>
                  <Icon name="search" /> Partie analysieren
                </button>
              )}
              {myColor && status !== 'aborted' && (
                <button className="btn" onClick={() => void rematch()}>
                  <Icon name="refresh" /> Revanche
                </button>
              )}
              <button className="btn" onClick={() => setShowResult(false)}>
                Brett ansehen
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
