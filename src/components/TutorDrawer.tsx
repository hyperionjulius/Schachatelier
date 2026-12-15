import { useCallback, useEffect, useRef, useState } from 'react';
import { Button, Icon, IconButton, type IconName } from '../design/react/index.ts';
import { formatSan } from '../lib/chess';
import type { MoveFeedbackData } from '../lib/moveFeedback';
import {
  askTutor,
  clearTutorHistory,
  getTutorHistory,
  getTutorStatus,
  type TutorAction,
  type TutorEvidence,
  type TutorLineInput,
  type TutorMessage,
  type TutorStatus,
} from '../lib/tutorClient';
import { useVoiceTutor } from '../lib/useVoiceTutor';

/**
 * App-Aktionen, die der KI-Tutor am Brett auslösen kann – Vertrag aus tutorClient.ts
 * (`actions` in /api/tutor/ask). Hier re-exportiert, damit Seiten nur den Drawer importieren.
 */
export type { TutorAction };
export type TutorArrowColor = 'green' | 'red' | 'blue' | 'yellow';
type StartBotAction = Extract<TutorAction, { type: 'start_bot_game' }>;

const SQUARE_RE = /^[a-h][1-8]$/;
const ARROW_COLORS: readonly TutorArrowColor[] = ['green', 'red', 'blue', 'yellow'];

/** Liest `actions` defensiv aus einer Tutor-Antwort und verwirft alles, was nicht dem Vertrag entspricht. */
function sanitizeTutorActions(raw: unknown): TutorAction[] {
  if (!Array.isArray(raw)) return [];
  const out: TutorAction[] = [];
  for (const item of raw.slice(0, 12)) {
    if (!item || typeof item !== 'object') continue;
    const a = item as Record<string, unknown>;
    switch (a.type) {
      case 'toggle_engine':
        if (typeof a.on === 'boolean') out.push({ type: 'toggle_engine', on: a.on });
        break;
      case 'start_bot_game': {
        const color = a.color === 'white' || a.color === 'black' ? a.color : undefined;
        const elo = typeof a.elo === 'number' && Number.isFinite(a.elo) ? Math.round(a.elo) : undefined;
        out.push({ type: 'start_bot_game', ...(color ? { color } : {}), ...(elo ? { elo } : {}) });
        break;
      }
      case 'play_moves': {
        const sans = Array.isArray(a.sans) ? a.sans.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).slice(0, 24) : [];
        if (sans.length) out.push({ type: 'play_moves', sans, ...(typeof a.fork === 'boolean' ? { fork: a.fork } : {}) });
        break;
      }
      case 'draw_arrows': {
        const arrows = Array.isArray(a.arrows)
          ? a.arrows
              .map((x) => (x && typeof x === 'object' ? (x as Record<string, unknown>) : null))
              .filter((x): x is Record<string, unknown> => x !== null)
              .map((x) => ({
                from: String(x.from ?? '').toLowerCase(),
                to: String(x.to ?? '').toLowerCase(),
                color: ARROW_COLORS.includes(x.color as TutorArrowColor) ? (x.color as TutorArrowColor) : undefined,
              }))
              .filter((x) => SQUARE_RE.test(x.from) && SQUARE_RE.test(x.to))
              .slice(0, 8)
              .map((x) => (x.color ? x : { from: x.from, to: x.to }))
          : [];
        if (arrows.length) out.push({ type: 'draw_arrows', arrows });
        break;
      }
      case 'navigate':
        if (a.direction === 'first' || a.direction === 'prev' || a.direction === 'next' || a.direction === 'last') {
          out.push({ type: 'navigate', direction: a.direction });
        }
        break;
      case 'flip_board': {
        const orientation = a.orientation === 'white' || a.orientation === 'black' ? a.orientation : undefined;
        out.push({ type: 'flip_board', ...(orientation ? { orientation } : {}) });
        break;
      }
      default:
        break;
    }
  }
  return out;
}

export interface TutorDrawerProps {
  mode?: 'drawer' | 'docked';
  open: boolean;
  onClose: () => void;
  fen: string;
  lines: TutorLineInput[];
  opening?: string;
  moveComparison?: MoveFeedbackData | null;
  sessionKey: string;
  onPreviewLine?: (uciMoves: string[], label?: string) => void;
  initialQuestion?: string | null;
  onConsumeInitialQuestion?: () => void;
  focused?: boolean;
  onToggleFocus?: () => void;
  onCollapse?: () => void;
  hasMove?: boolean;
  positionLabel?: string;
  /** Aktuelle Partie als PGN – gibt dem Tutor den Partiekontext. */
  pgn?: string;
  /** Lädt einen Lichess-/Chess.com-Link, ein PGN oder einen FEN aufs Brett. */
  onImportGame?: (textOrUrl: string) => Promise<boolean> | boolean;
  /**
   * Führt vom Tutor gelieferte App-Aktionen am Brett aus und liefert deutsche Bestätigungen
   * (z. B. „Stockfish eingeschaltet“, „2 Pfeile gezeichnet“) für die Badges unter der Antwort.
   */
  onExecuteActions?: (actions: TutorAction[]) => string[];
}

interface DisplayMessage extends TutorMessage {
  fromVoice?: boolean;
  positionLabel?: string;
  /** Am Brett ausgeführte Tutor-Aktionen (Bestätigungstexte) */
  executed?: string[];
  /** Vorgeschlagene Partie gegen Stockfish – startet erst auf Klick */
  botAction?: StartBotAction;
}

interface ArchivedRound {
  id: string;
  archivedAt: number;
  label: string;
  messages: DisplayMessage[];
}

const SUGGESTIONS: readonly { label: string; prompt: string; icon: IconName; requiresMove: boolean }[] = [
  { label: 'Was ist der Plan?', prompt: 'Was ist hier der beste Plan?', icon: 'target', requiresMove: false },
  { label: 'Droht etwas?', prompt: 'Droht meinem Gegner etwas?', icon: 'zap', requiresMove: false },
  { label: 'Letzten Zug prüfen', prompt: 'Erkläre meinen letzten Zug', icon: 'search', requiresMove: true },
];

const DEFAULT_GAME_QUESTION =
  'Analysiere diese Partie: Wie ist sie verlaufen, wo lagen die entscheidenden Fehler und was kann ich daraus lernen?';

const GAME_URL_RE = /https?:\/\/(?:www\.)?(?:lichess\.org|chess\.com)\/[^\s<>"')\]]+/i;
const FEN_RE =
  /(?:[rnbqkpRNBQKP1-8]{1,8}\/){7}[rnbqkpRNBQKP1-8]{1,8}\s+[wb]\s+(?:-|[KQkq]{1,4})\s+(?:-|[a-h][36])(?:\s+\d+\s+\d+)?/;
const PGN_START_RE = /\[\s*(?:Event|Site|White|Black|FEN)\s+"|(?:^|\s)1\.\s*(?:[KQRBN]?[a-h]?[1-8]?x?[a-h][1-8]|O-O)/;

interface GameInput {
  kind: 'url' | 'pgn' | 'fen';
  source: string;
  question: string;
}

/** Erkennt einen Partie-Link, ein PGN oder einen FEN in einer Chat-Nachricht; der Rest ist die Frage. */
function extractGameInput(text: string): GameInput | null {
  const t = text.trim();
  if (!t) return null;

  const url = GAME_URL_RE.exec(t);
  if (url) {
    const source = url[0].replace(/[.,;:!?]+$/, '');
    const question = `${t.slice(0, url.index)} ${t.slice(url.index + url[0].length)}`.replace(/\s+/g, ' ').trim();
    return { kind: 'url', source, question };
  }

  const fen = FEN_RE.exec(t);
  if (fen) {
    const question = `${t.slice(0, fen.index)} ${t.slice(fen.index + fen[0].length)}`.replace(/\s+/g, ' ').trim();
    return { kind: 'fen', source: fen[0].trim(), question };
  }

  const pgnStart = PGN_START_RE.exec(t);
  if (pgnStart) {
    const offset = pgnStart[0].startsWith('[') ? 0 : Math.max(0, pgnStart[0].search(/1\./));
    const idx = pgnStart.index + offset;
    const pgn = t.slice(idx).trim();
    // Eine kurze Frage wie "Ist 1. e4 gut?" ist kein PGN: mindestens zwei Zugnummern oder ein Header nötig
    if (!pgn.startsWith('[') && !/\b2\.\s*\S/.test(pgn)) return null;
    return { kind: 'pgn', source: pgn, question: t.slice(0, idx).trim() };
  }

  return null;
}

function readArchive(sessionKey: string): ArchivedRound[] {
  try {
    const raw = localStorage.getItem(`atelier-tutor-archive:${sessionKey}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as ArchivedRound[]) : [];
  } catch {
    return [];
  }
}

function writeArchive(sessionKey: string, rounds: ArchivedRound[]): void {
  try {
    localStorage.setItem(`atelier-tutor-archive:${sessionKey}`, JSON.stringify(rounds.slice(0, 20)));
  } catch {
    // ignore storage errors
  }
}

function formatEvidence(ev: TutorEvidence): { moves: string; score: string | null } {
  const scoreMatch = ev.label.match(/\(([^)]+)\)\s*$/);
  const score = scoreMatch ? scoreMatch[1] : null;
  if (ev.san && ev.san.length > 0) {
    const moves = ev.san
      .slice(0, 4)
      .map((s) => formatSan(s, 'de'))
      .join(' · ');
    return { moves, score };
  }
  const cleanLabel = score ? ev.label.replace(/\s*\([^)]+\)\s*$/, '').trim() : ev.label;
  return { moves: cleanLabel, score };
}

function formatTime(ts: number): string {
  try {
    return new Date(ts).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

export default function TutorDrawer({
  mode = 'drawer',
  open,
  onClose,
  fen,
  lines,
  opening,
  moveComparison,
  sessionKey,
  onPreviewLine,
  initialQuestion,
  onConsumeInitialQuestion,
  focused = false,
  onToggleFocus,
  onCollapse,
  hasMove = true,
  positionLabel,
  pgn,
  onImportGame,
  onExecuteActions,
}: TutorDrawerProps) {
  const isDocked = mode === 'docked';
  const isActive = isDocked || open;
  const [status, setStatus] = useState<TutorStatus>({
    available: true,
    mode: 'local',
    label: 'Stockfish · lokal',
  });
  const [style, setStyle] = useState<'brief' | 'detailed'>('brief');
  const [messages, setMessages] = useState<DisplayMessage[]>([]);
  const [archivedRounds, setArchivedRounds] = useState<ArchivedRound[]>(() => readArchive(sessionKey));
  const [showArchive, setShowArchive] = useState(false);
  const [paused, setPaused] = useState(false);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [importing, setImporting] = useState(false);
  const [pendingAsk, setPendingAsk] = useState<{ question: string; fenBefore: string; at: number } | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [speakingMsgId, setSpeakingMsgId] = useState<string | null>(null);

  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const messagesRef = useRef(messages);
  const pausedRef = useRef(paused);
  const abortRef = useRef<AbortController | null>(null);
  const inputFromVoiceRef = useRef(false);
  const importGenRef = useRef(0);

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);

  // Sync archive when sessionKey changes
  useEffect(() => {
    setArchivedRounds(readArchive(sessionKey));
    setShowArchive(false);
  }, [sessionKey]);

  // Load status once on open
  useEffect(() => {
    if (!isActive) return;
    let alive = true;
    void getTutorStatus().then((st) => {
      if (alive) setStatus(st);
    });
    return () => {
      alive = false;
    };
  }, [isActive]);

  // Load history when sessionKey changes (and reset stale messages from previous session)
  const prevSessionRef = useRef(sessionKey);
  useEffect(() => {
    if (prevSessionRef.current !== sessionKey) {
      prevSessionRef.current = sessionKey;
      abortRef.current?.abort();
      abortRef.current = null;
      setLoading(false);
      messagesRef.current = [];
      setMessages([]);
    }
    if (!isActive) return;
    let alive = true;
    void getTutorHistory(sessionKey).then((hist) => {
      if (alive && hist.length > 0 && messagesRef.current.length === 0) {
        setMessages(hist);
      }
    });
    return () => {
      alive = false;
    };
  }, [isActive, sessionKey]);

  // Close on Escape (drawer mode only)
  useEffect(() => {
    if (isDocked || !open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isDocked, open, onClose]);

  // Scroll to bottom when messages update
  useEffect(() => {
    if (!isActive || showArchive) return;
    const node = listRef.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [messages, loading, importing, isActive, showArchive]);

  // Abort any in-flight request on unmount
  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const cancelRequest = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setLoading(false);
    importGenRef.current += 1;
    setPendingAsk(null);
    setImporting(false);
  }, []);

  const makeUserMessage = useCallback(
    (text: string, fromVoice: boolean): DisplayMessage => ({
      id: `u-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      role: 'user',
      text,
      createdAt: Date.now(),
      fromVoice,
      positionLabel: positionLabel || 'Aktuelle Stellung',
    }),
    [positionLabel],
  );

  const sendQuestion = useCallback(
    async (rawQuestion: string, opts: { fromVoice?: boolean; skipUserMessage?: boolean } = {}) => {
      const q = rawQuestion.trim();
      if (!q || loading || pausedRef.current) return;

      const controller = new AbortController();
      abortRef.current?.abort();
      abortRef.current = controller;

      // Bei einem Partie-Import steht die Nutzernachricht (mit Link/PGN) schon im Verlauf
      const base = opts.skipUserMessage ? messagesRef.current.slice(0, -1) : messagesRef.current;
      const historySnapshot = base.slice(-6).map((m) => ({
        role: m.role,
        text: m.text,
      }));

      setShowArchive(false);
      if (!opts.skipUserMessage) {
        const userMsg = makeUserMessage(q, Boolean(opts.fromVoice));
        setMessages((prev) => [...prev, userMsg]);
        setInput('');
      }
      setLoading(true);

      try {
        const res = await askTutor({
          sessionKey,
          question: q,
          fen,
          lines,
          opening,
          moveComparison,
          style,
          history: historySnapshot,
          ...(pgn ? { pgn } : {}),
        });

        if (controller.signal.aborted) return;

        // Aktionen defensiv lesen – der Typ in tutorClient.ts kann parallel noch wachsen
        const actions = sanitizeTutorActions(res.actions);
        const botAction = actions.find((a): a is StartBotAction => a.type === 'start_bot_game');
        const boardActions = actions.filter((a) => a.type !== 'start_bot_game');
        let executed: string[] = [];
        if (onExecuteActions && boardActions.length) {
          try {
            executed = onExecuteActions(boardActions);
          } catch {
            executed = ['Aktion konnte nicht ausgeführt werden'];
          }
        }

        const botMsg: DisplayMessage = {
          id: `a-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          role: 'assistant',
          text: res.reply,
          createdAt: Date.now(),
          source: res.source,
          evidence: res.evidence,
          ...(executed.length ? { executed } : {}),
          ...(botAction && onExecuteActions ? { botAction } : {}),
        };

        setMessages((prev) => [...prev, botMsg]);
        setStatus((prev) => ({
          ...prev,
          mode: res.source,
          label: res.source === 'cloud' ? (res.provider ? `Cloud AI · ${res.provider}` : 'Cloud AI') : 'Stockfish · lokal',
        }));

      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null;
          setLoading(false);
        }
      }
    },
    [fen, lines, loading, makeUserMessage, moveComparison, onExecuteActions, opening, pgn, sessionKey, style],
  );

  const sendQuestionRef = useRef(sendQuestion);
  useEffect(() => {
    sendQuestionRef.current = sendQuestion;
  }, [sendQuestion]);

  // Nach einem Partie-Import warten, bis Brett und Engine-Linien zur neuen Stellung passen, dann fragen
  useEffect(() => {
    if (!pendingAsk) return;
    const boardUpdated = fen !== pendingAsk.fenBefore;
    const ready = boardUpdated && lines.length > 0;
    const wait = ready ? 700 : Math.max(0, 3500 - (Date.now() - pendingAsk.at));
    const timer = window.setTimeout(() => {
      setPendingAsk(null);
      setImporting(false);
      void sendQuestionRef.current(pendingAsk.question, { skipUserMessage: true });
    }, wait);
    return () => window.clearTimeout(timer);
  }, [pendingAsk, fen, lines.length]);

  const submitText = useCallback(
    async (raw: string, fromVoice = false) => {
      const text = raw.trim();
      if (!text || loading || importing || pausedRef.current) return;
      setHint(null);

      const game = onImportGame ? extractGameInput(text) : null;
      if (!game || !onImportGame) {
        await sendQuestion(text, { fromVoice });
        return;
      }

      setShowArchive(false);
      setMessages((prev) => [...prev, makeUserMessage(text, fromVoice)]);
      setInput('');
      setImporting(true);
      const gen = ++importGenRef.current;

      let ok = false;
      try {
        ok = await onImportGame(game.source);
      } catch {
        ok = false;
      }
      if (gen !== importGenRef.current) return; // abgebrochen

      if (!ok) {
        setImporting(false);
        if (game.kind !== 'url') {
          // Sah nur aus wie PGN/FEN – als normale Frage behandeln
          await sendQuestion(text, { fromVoice, skipUserMessage: true });
          return;
        }
        setMessages((prev) => [
          ...prev,
          {
            id: `a-${Date.now()}-import`,
            role: 'assistant',
            text: 'Die Partie konnte über den Link nicht geladen werden. Prüfe, ob die Partie öffentlich ist, oder füge das PGN direkt hier ein.',
            createdAt: Date.now(),
            source: 'local',
          },
        ]);
        return;
      }

      setPendingAsk({ question: game.question || DEFAULT_GAME_QUESTION, fenBefore: fen, at: Date.now() });
    },
    [fen, importing, loading, makeUserMessage, onImportGame, sendQuestion],
  );

  const voice = useVoiceTutor({
    // Diktat: erkannter Text landet im Eingabefeld, gesendet wird erst auf Wunsch
    onTranscript: (text) => {
      if (pausedRef.current) return;
      inputFromVoiceRef.current = true;
      setInput((prev) => (prev.trim() ? `${prev.trimEnd()} ${text}` : text));
    },
  });
  const { stop: stopVoice, cut: cutVoice } = voice;
  const activeSpeakId = voice.speaking ? speakingMsgId : null;

  // Stop voice when drawer closes or paused
  useEffect(() => {
    if (!isActive || paused) {
      stopVoice();
      cutVoice();
    }
  }, [isActive, paused, stopVoice, cutVoice]);

  // Consume initialQuestion when active
  useEffect(() => {
    if (!isActive || !initialQuestion || paused) return;
    const q = initialQuestion;
    const timer = window.setTimeout(() => {
      onConsumeInitialQuestion?.();
      void sendQuestion(q);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [isActive, initialQuestion, onConsumeInitialQuestion, paused, sendQuestion]);

  const handleNewConversation = async () => {
    cancelRequest();
    voice.cut();
    if (messages.length > 0) {
      const round: ArchivedRound = {
        id: `r-${Date.now()}`,
        archivedAt: Date.now(),
        label: positionLabel || 'Gespräch',
        messages,
      };
      const next = [round, ...archivedRounds];
      setArchivedRounds(next);
      writeArchive(sessionKey, next);
    }
    setMessages([]);
    setShowArchive(false);
    await clearTutorHistory(sessionKey);
  };

  const handleCopy = (msg: DisplayMessage) => {
    void navigator.clipboard?.writeText(msg.text);
    setCopiedId(msg.id);
    window.setTimeout(() => {
      setCopiedId((cur) => (cur === msg.id ? null : cur));
    }, 1800);
  };

  const submitInput = () => {
    if (voice.listening) voice.stop();
    const fromVoice = inputFromVoiceRef.current;
    inputFromVoiceRef.current = false;
    void submitText(input, fromVoice);
  };

  const toggleDictation = () => {
    if (voice.listening) {
      voice.stop();
      inputRef.current?.focus();
      return;
    }
    voice.cut();
    voice.start();
  };

  const toggleSpeakMessage = (m: DisplayMessage) => {
    if (activeSpeakId === m.id) {
      voice.cut();
      return;
    }
    voice.speak(m.text);
    setSpeakingMsgId(m.id);
  };

  const handleImportButton = async () => {
    let clip = '';
    try {
      clip = (await navigator.clipboard?.readText?.()) ?? '';
    } catch {
      clip = '';
    }
    if (clip && extractGameInput(clip)) {
      setInput((prev) => (prev.trim() ? `${prev.trimEnd()} ${clip.trim()}` : clip.trim()));
      setHint('Partie aus der Zwischenablage eingefügt – optional Frage ergänzen und senden.');
    } else {
      setHint('Lichess-/Chess.com-Link oder PGN ins Feld einfügen, optional mit Frage – dann senden.');
    }
    inputRef.current?.focus();
  };

  const togglePause = () => {
    setPaused((p) => {
      const next = !p;
      if (next) {
        cancelRequest();
        voice.stop();
        voice.cut();
      }
      return next;
    });
  };

  if (!isActive) return null;

  const isCloud = status.mode === 'cloud';
  const busy = loading || importing;
  const showSuggestions = messages.length === 0 && !showArchive;

  const renderMessage = (m: DisplayMessage) => {
    const isUser = m.role === 'user';
    if (isUser) {
      return (
        <div key={m.id} className="tutor-msg-user">
          <div className="chat-marker">
            {m.fromVoice ? `Voice · ${m.positionLabel || positionLabel || 'Aktuelle Stellung'}` : 'Du'}
          </div>
          <div style={{ whiteSpace: 'pre-wrap' }}>{m.text}</div>
        </div>
      );
    }

    return (
      <div key={m.id} className="tutor-msg-assistant">
        <div style={{ whiteSpace: 'pre-wrap' }}>{m.text}</div>

        {m.evidence && m.evidence.length > 0 && (
          <div className="row wrap" style={{ gap: 6, marginTop: 8 }}>
            {m.evidence.map((ev, idx) => {
              const formatted = formatEvidence(ev);
              return (
                <button
                  key={idx}
                  type="button"
                  className="evidence-btn"
                  disabled={!onPreviewLine || ev.uci.length === 0}
                  onClick={() => onPreviewLine?.(ev.uci, ev.label)}
                  title="Variante auf dem Brett ansehen"
                >
                  <Icon name="play" size={10} />
                  <span>{formatted.moves}</span>
                  {formatted.score && (
                    <small style={{ fontVariantNumeric: 'tabular-nums' }}>{formatted.score}</small>
                  )}
                </button>
              );
            })}
          </div>
        )}

        {m.botAction && onExecuteActions && (
          <div style={{ marginTop: 10 }}>
            <Button
              size="sm"
              variant="primary"
              icon="bot"
              onClick={() => {
                if (m.botAction) onExecuteActions([m.botAction]);
              }}
              title="Partie ab der aktuellen Stellung gegen Stockfish starten"
            >
              Gegen Stockfish spielen
              {m.botAction.color ? ` (${m.botAction.color === 'white' ? 'mit Weiß' : 'mit Schwarz'})` : ''}
            </Button>
          </div>
        )}

        {m.executed && m.executed.length > 0 && (
          <div className="row wrap" style={{ gap: 5, marginTop: 8 }} aria-label="Vom Tutor am Brett ausgeführt">
            {m.executed.map((label, idx) => (
              <span
                key={idx}
                className="badge is-success"
                style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
                title="Vom KI-Tutor am Brett ausgeführt"
              >
                <Icon name="check" size={11} />
                {label}
              </span>
            ))}
          </div>
        )}

        <div className="chat-sign">
          <span>{m.source === 'cloud' ? 'KI · Cloud' : 'Stockfish · lokal'}</span>
          <div className="row" style={{ gap: 4 }}>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              style={{ padding: '2px 6px', fontSize: 11.5 }}
              onClick={() => handleCopy(m)}
              title="Antwort kopieren"
            >
              <Icon name={copiedId === m.id ? 'check' : 'copy'} size={12} />
              {copiedId === m.id ? 'Kopiert' : 'Kopieren'}
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              style={{ padding: '2px 6px', fontSize: 11.5 }}
              onClick={() => toggleSpeakMessage(m)}
              title={activeSpeakId === m.id ? 'Vorlesen stoppen' : 'Antwort vorlesen'}
              aria-pressed={activeSpeakId === m.id}
            >
              <Icon name={activeSpeakId === m.id ? 'mute' : 'volume'} size={14} />
              {activeSpeakId === m.id ? 'Stopp' : 'Vorlesen'}
            </button>
          </div>
        </div>
      </div>
    );
  };

  const content = (
    <aside
      aria-label="KI-Schachtutor"
      className={isDocked ? 'sa-tutor-aside is-docked' : 'sa-tutor-aside is-drawer'}
      onClick={isDocked ? undefined : (e) => e.stopPropagation()}
    >
      {/* Header */}
      <div className="tutor-title">
        <div className="cluster">
          <h3 className="sa-tutor-heading">KI-Tutor</h3>
          <span
            className={`badge ${isCloud ? 'is-success' : ''}`}
            title={isCloud ? `KI-Antworten aus der Cloud${status.model ? ` (${status.model})` : ''}` : 'Lokale Stockfish-Erklärungen, keine Cloud-KI'}
          >
            {isCloud ? 'KI' : 'Lokal'}
          </span>
        </div>

        <div className="cluster">
          <IconButton
            icon="clock"
            size="sm"
            label={showArchive ? 'Zurück zur aktuellen Runde' : `Gesprächsverlauf (${archivedRounds.length})`}
            active={showArchive}
            onClick={() => setShowArchive((v) => !v)}
          />
          <IconButton
            icon={paused ? 'play' : 'pause'}
            size="sm"
            label={paused ? 'Tutor fortsetzen' : 'Tutor pausieren'}
            active={paused}
            onClick={togglePause}
          />
          {isDocked && onToggleFocus ? (
            <IconButton
              icon="expand"
              size="sm"
              label={focused ? 'Tutor verkleinern' : 'Tutor vergrößern'}
              active={focused}
              onClick={onToggleFocus}
            />
          ) : null}
          {isDocked && onCollapse ? (
            <IconButton icon="panelLeft" size="sm" label="Tutor einklappen" onClick={onCollapse} />
          ) : null}
          {!isDocked ? <IconButton icon="x" size="sm" label="Schließen" onClick={onClose} /> : null}
        </div>
      </div>

      {/* Chat Ribbon */}
      <div className="chat-ribbon">
        <span className="tiny muted" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {showArchive
            ? `Verlauf · ${archivedRounds.length}`
            : paused
              ? `${positionLabel || 'Aktuelle Stellung'} · Pausiert`
              : positionLabel || 'Aktuelle Stellung'}
        </span>

        <div className="row" style={{ gap: 8, flexShrink: 0 }}>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            style={{ padding: '2px 6px', fontSize: 11.5 }}
            onClick={() => setStyle((s) => (s === 'brief' ? 'detailed' : 'brief'))}
            title="Antwortlänge umschalten"
          >
            {style === 'brief' ? 'Kurz' : 'Ausführlich'}
          </button>

          {showArchive ? (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              style={{ padding: '2px 6px', fontSize: 11.5 }}
              onClick={() => setShowArchive(false)}
            >
              Aktuelle Runde
            </button>
          ) : messages.length > 0 ? (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              style={{ padding: '2px 6px', fontSize: 11.5 }}
              onClick={() => void handleNewConversation()}
            >
              Neues Gespräch
            </button>
          ) : archivedRounds.length > 0 ? (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              style={{ padding: '2px 6px', fontSize: 11.5 }}
              onClick={() => setShowArchive(true)}
            >
              Verlauf · {archivedRounds.length}
            </button>
          ) : null}
        </div>
      </div>

      {/* Message List */}
      <div
        ref={listRef}
        style={{
          flex: 1,
          overflowY: 'auto',
          padding: '14px 16px',
          display: 'flex',
          flexDirection: 'column',
          gap: 14,
          minHeight: 0,
        }}
      >
        {showArchive ? (
          archivedRounds.length === 0 ? (
            <div className="small muted" style={{ padding: '8px 0' }}>
              Noch keine archivierten Gespräche in dieser Sitzung. Mit „Neues Gespräch“ wird die aktuelle Runde hier abgelegt.
            </div>
          ) : (
            archivedRounds.map((round) => (
              <div key={round.id} className="col" style={{ gap: 10 }}>
                <div className="spread text-xs muted sa-archive-head">
                  <span>{round.label}</span>
                  <span>{formatTime(round.archivedAt)}</span>
                </div>
                {round.messages.map((m) => renderMessage(m))}
              </div>
            ))
          )
        ) : (
          <>
            {messages.length === 0 && !busy && (
              <div className="tutor-msg-assistant">
                <p className="small muted" style={{ margin: 0, lineHeight: 1.55 }}>
                  Stelle eine Frage zur aktuellen Stellung{opening ? ` (${opening})` : ''}. Ich prüfe Varianten mit Stockfish und erkläre Pläne, Drohungen und Alternativen direkt am Brett.
                  {onImportGame && ' Du kannst auch einen Lichess-/Chess.com-Link oder ein PGN einfügen – ich lade die Partie aufs Brett und analysiere sie.'}
                </p>
              </div>
            )}

            {messages.map((m) => renderMessage(m))}

            {importing && (
              <div className="tutor-msg-assistant small muted">
                {pendingAsk ? 'Partie geladen – analysiere…' : 'Lade Partie…'}
              </div>
            )}

            {loading && (
              <div className="tutor-msg-assistant small muted">
                Analysiere Stellung…
              </div>
            )}
          </>
        )}
      </div>

      {/* Footer: Status-Zeilen + Vorschläge (nur vor dem ersten Beitrag) + Composer */}
      <div className="sa-tutor-footer">
        {voice.error && <div className="text-xs text-danger">{voice.error}</div>}

        {voice.listening && (
          <div className="row tiny muted" style={{ gap: 8, minWidth: 0 }} aria-live="polite">
            <span style={{ color: 'var(--accent)', display: 'inline-flex' }}>
              <Icon name="mic" size={14} />
            </span>
            <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {voice.partial ? <em>„{voice.partial}…“</em> : 'Diktat läuft – sprich, der Text landet im Feld.'}
            </span>
            <Button size="sm" variant="ghost" onClick={toggleDictation}>
              Fertig
            </Button>
          </div>
        )}

        {voice.speaking && (
          <div className="row tiny muted" style={{ gap: 8 }}>
            <Icon name="volume" size={14} />
            <span style={{ flex: 1 }}>Liest vor…</span>
            <Button size="sm" variant="ghost" icon="mute" onClick={voice.cut}>
              Stopp
            </Button>
          </div>
        )}

        {hint && !voice.listening && (
          <div className="tiny muted" role="status">
            {hint}
          </div>
        )}

        {showSuggestions && (
          <div className="suggestions chip-row">
            {SUGGESTIONS.map((item) => {
              const disabled = busy || paused || (item.requiresMove && !hasMove);
              return (
                <button
                  key={item.label}
                  type="button"
                  className="chip"
                  disabled={disabled}
                  onClick={() => void sendQuestion(item.prompt)}
                >
                  <Icon name={item.icon} size={16} />
                  {item.label}
                </button>
              );
            })}
          </div>
        )}

        <form
          className="chat-composer"
          onSubmit={(e) => {
            e.preventDefault();
            submitInput();
          }}
        >
          <textarea
            ref={inputRef}
            rows={2}
            placeholder={
              paused
                ? 'Tutor ist pausiert…'
                : voice.listening
                  ? 'Sprich jetzt – der Text erscheint hier…'
                  : onImportGame
                    ? 'Frage, Lichess-Link oder PGN… (Enter sendet)'
                    : 'Frage zur Stellung… (Enter sendet, Shift+Enter Zeilenumbruch)'
            }
            value={input}
            onChange={(e) => {
              setInput(e.target.value);
              if (!e.target.value.trim()) inputFromVoiceRef.current = false;
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                submitInput();
              }
            }}
            disabled={paused}
          />
          <div className="cluster sa-self-end">
            {onImportGame && (
              <IconButton
                icon="link"
                size="sm"
                disabled={paused || busy}
                label="Lichess-Link oder PGN laden"
                onClick={() => void handleImportButton()}
              />
            )}

            <IconButton
              icon="mic"
              size="sm"
              active={voice.listening}
              aria-pressed={voice.listening}
              disabled={!voice.supported || paused}
              label={
                !voice.supported
                  ? 'Browser unterstützt keine Spracherkennung'
                  : voice.listening
                    ? 'Diktat beenden'
                    : 'Diktieren – Sprache wird ins Textfeld geschrieben'
              }
              onClick={toggleDictation}
            />

            {busy ? (
              <IconButton icon="x" size="sm" danger label="Anfrage abbrechen" onClick={cancelRequest} />
            ) : (
              <IconButton
                type="submit"
                icon="up"
                size="sm"
                filled
                disabled={paused || !input.trim()}
                label="Frage senden"
              />
            )}
          </div>
        </form>
      </div>
    </aside>
  );

  if (isDocked) return content;

  return (
    <div className="sa-tutor-backdrop" onClick={onClose}>
      {content}
    </div>
  );
}
