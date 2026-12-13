import { useCallback, useEffect, useRef, useState } from 'react';
import Icon from './Icon';
import { formatSan } from '../lib/chess';
import type { MoveFeedbackData } from '../lib/moveFeedback';
import {
  askTutor,
  clearTutorHistory,
  getTutorHistory,
  getTutorStatus,
  type TutorEvidence,
  type TutorLineInput,
  type TutorMessage,
  type TutorStatus,
} from '../lib/tutorClient';
import { useVoiceTutor } from '../lib/useVoiceTutor';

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
  hasMove?: boolean;
  positionLabel?: string;
}

interface DisplayMessage extends TutorMessage {
  fromVoice?: boolean;
  positionLabel?: string;
}

interface ArchivedRound {
  id: string;
  archivedAt: number;
  label: string;
  messages: DisplayMessage[];
}

const SUGGESTIONS = [
  { label: 'Was ist der Plan?', prompt: 'Was ist hier der beste Plan?', icon: 'target', requiresMove: false },
  { label: 'Droht etwas?', prompt: 'Droht meinem Gegner etwas?', icon: 'zap', requiresMove: false },
  { label: 'Letzten Zug prüfen', prompt: 'Erkläre meinen letzten Zug', icon: 'search', requiresMove: true },
] as const;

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

function MicSvg({ size = 15 }: { size?: number }) {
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
      <rect x="9" y="2" width="6" height="12" rx="3" />
      <path d="M5 10a7 7 0 0 0 14 0" />
      <path d="M12 17v5" />
      <path d="M8 22h8" />
    </svg>
  );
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

function SendSvg({ size = 15 }: { size?: number }) {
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
      <path d="M12 19V5" />
      <path d="M5 12l7-7 7 7" />
    </svg>
  );
}

function StopSvg({ size = 13 }: { size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="currentColor" aria-hidden>
      <rect x="5" y="5" width="14" height="14" rx="2" />
    </svg>
  );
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
  hasMove = true,
  positionLabel,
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
  const [autoSpeak, setAutoSpeak] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const listRef = useRef<HTMLDivElement>(null);
  const messagesRef = useRef(messages);
  const autoSpeakRef = useRef(autoSpeak);
  const pausedRef = useRef(paused);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  useEffect(() => {
    autoSpeakRef.current = autoSpeak;
  }, [autoSpeak]);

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

  // Load history when sessionKey changes
  useEffect(() => {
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
  }, [messages, loading, isActive, showArchive]);

  // Abort any in-flight request on unmount
  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const voiceSpeakRef = useRef<(text: string) => void>(() => {});

  const cancelRequest = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setLoading(false);
  }, []);

  const sendQuestion = useCallback(
    async (rawQuestion: string, fromVoice = false) => {
      const q = rawQuestion.trim();
      if (!q || loading || pausedRef.current) return;

      const controller = new AbortController();
      abortRef.current?.abort();
      abortRef.current = controller;

      const markerLabel = positionLabel || 'Aktuelle Stellung';
      const userMsg: DisplayMessage = {
        id: `u-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        role: 'user',
        text: q,
        createdAt: Date.now(),
        fromVoice,
        positionLabel: markerLabel,
      };

      const historySnapshot = messagesRef.current.slice(-8).map((m) => ({
        role: m.role,
        text: m.text,
      }));

      setShowArchive(false);
      setMessages((prev) => [...prev, userMsg]);
      setInput('');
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
        });

        if (controller.signal.aborted) return;

        const botMsg: DisplayMessage = {
          id: `a-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          role: 'assistant',
          text: res.reply,
          createdAt: Date.now(),
          source: res.source,
          evidence: res.evidence,
        };

        setMessages((prev) => [...prev, botMsg]);
        setStatus((prev) => ({
          ...prev,
          mode: res.source,
          label: res.source === 'cloud' ? (res.provider ? `Cloud AI · ${res.provider}` : 'Cloud AI') : 'Stockfish · lokal',
        }));

        if (!pausedRef.current && (fromVoice || autoSpeakRef.current)) {
          voiceSpeakRef.current(res.reply);
        }
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null;
          setLoading(false);
        }
      }
    },
    [fen, lines, loading, moveComparison, opening, positionLabel, sessionKey, style],
  );

  const voice = useVoiceTutor({
    onTranscript: (text) => {
      if (!pausedRef.current) void sendQuestion(text, true);
    },
  });
  const { stop: stopVoice, cut: cutVoice, speak: speakVoice } = voice;

  useEffect(() => {
    voiceSpeakRef.current = speakVoice;
  }, [speakVoice]);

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
      void sendQuestion(q, false);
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

  const voiceActive = voice.listening || voice.speaking;
  const sourceBadge = status.mode === 'cloud' ? 'Cloud' : 'Lokal';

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

        <div className="chat-sign">
          <span>{m.source === 'cloud' ? 'Cloud AI' : 'Stockfish · lokal'}</span>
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
              onClick={() => voice.speak(m.text)}
              title="Antwort vorlesen"
            >
              <Icon name="sound" size={12} />
              Vorlesen
            </button>
          </div>
        </div>
      </div>
    );
  };

  const content = (
    <aside
      aria-label="KI-Schachtutor"
      onClick={isDocked ? undefined : (e) => e.stopPropagation()}
      style={
        isDocked
          ? {
              height: '100%',
              display: 'flex',
              flexDirection: 'column',
              minHeight: 0,
              overflow: 'hidden',
            }
          : {
              width: 'min(440px, 100vw)',
              height: '100%',
              background: 'var(--panel)',
              borderLeft: '1px solid var(--line-2)',
              boxShadow: 'var(--shadow)',
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
            }
      }
    >
      {/* Header */}
      <div className="tutor-title">
        <div className="row" style={{ gap: 8, minWidth: 0 }}>
          <h3 style={{ fontSize: 15, margin: 0 }}>KI-Tutor</h3>
          <span className={`badge ${status.mode === 'cloud' ? 'blue' : 'gray'}`} style={{ fontSize: 11 }}>
            {sourceBadge}
          </span>
        </div>

        <div className="row" style={{ gap: 4 }}>
          <button
            type="button"
            className={`btn btn-ghost btn-icon btn-sm ${showArchive ? 'on' : ''}`}
            onClick={() => setShowArchive((v) => !v)}
            title={showArchive ? 'Zurück zur aktuellen Runde' : `Gesprächsverlauf (${archivedRounds.length})`}
            aria-label="Verlauf umschalten"
            aria-pressed={showArchive}
          >
            <Icon name="clock" size={14} />
          </button>

          <button
            type="button"
            className={`btn btn-ghost btn-icon btn-sm ${paused ? 'on' : ''}`}
            onClick={togglePause}
            title={paused ? 'Tutor fortsetzen' : 'Tutor pausieren'}
            aria-label={paused ? 'Tutor fortsetzen' : 'Tutor pausieren'}
            aria-pressed={paused}
          >
            <Icon name={paused ? 'play' : 'pause'} size={13} />
          </button>

          {isDocked && onToggleFocus && (
            <button
              type="button"
              className={`btn btn-ghost btn-icon btn-sm ${focused ? 'on' : ''}`}
              onClick={onToggleFocus}
              title={focused ? 'Standardansicht' : 'Tutor vergrößern'}
              aria-label={focused ? 'Tutor verkleinern' : 'Tutor vergrößern'}
              aria-pressed={focused}
            >
              <FocusSvg expanded={focused} size={14} />
            </button>
          )}

          {!isDocked && (
            <button type="button" className="btn btn-ghost btn-icon btn-sm" onClick={onClose} aria-label="Schließen">
              <Icon name="x" size={16} />
            </button>
          )}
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
                <div className="spread tiny dim" style={{ borderBottom: '1px solid var(--line)', paddingBottom: 4 }}>
                  <span>{round.label}</span>
                  <span>{formatTime(round.archivedAt)}</span>
                </div>
                {round.messages.map((m) => renderMessage(m))}
              </div>
            ))
          )
        ) : (
          <>
            {messages.length === 0 && !loading && (
              <div className="tutor-msg-assistant">
                <p className="small muted" style={{ margin: 0, lineHeight: 1.55 }}>
                  Stelle eine Frage zur aktuellen Stellung{opening ? ` (${opening})` : ''}. Ich prüfe Varianten mit Stockfish und erkläre Pläne, Drohungen und Alternativen direkt am Brett.
                </p>
              </div>
            )}

            {messages.map((m) => renderMessage(m))}

            {loading && (
              <div className="tutor-msg-assistant small muted">
                Analysiere Stellung…
              </div>
            )}
          </>
        )}
      </div>

      {/* Footer: Voice Active OR Suggestions + Composer */}
      <div
        style={{
          padding: '10px 14px 12px',
          borderTop: '1px solid var(--line)',
          display: 'flex',
          flexDirection: 'column',
          gap: 8,
        }}
      >
        {voiceActive ? (
          <div className="voice-panel-active">
            <div className="spread" style={{ gap: 8 }}>
              <div className="row" style={{ gap: 8 }}>
                <MicSvg size={15} />
                <strong style={{ fontSize: 13 }}>{voice.speaking ? 'Spricht' : 'Hört zu'}</strong>
              </div>
              <div className="row" style={{ gap: 6 }}>
                <button
                  type="button"
                  className="btn btn-sm"
                  style={{
                    background: 'rgba(217, 155, 42, 0.16)',
                    borderColor: 'rgba(217, 155, 42, 0.45)',
                    color: '#e5b14c',
                  }}
                  onClick={voice.cut}
                >
                  Unterbrechen
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-ghost"
                  onClick={() => {
                    voice.stop();
                    voice.cut();
                    setAutoSpeak(false);
                  }}
                >
                  Voice beenden
                </button>
              </div>
            </div>
            {(voice.partial || voice.error) && (
              <div className="tiny" style={{ color: voice.error ? 'var(--red)' : 'var(--text-2)', marginTop: 6 }}>
                {voice.error ? voice.error : `„${voice.partial}…“`}
              </div>
            )}
          </div>
        ) : (
          <>
            {voice.error && (
              <div className="tiny" style={{ color: 'var(--red)' }}>
                {voice.error}
              </div>
            )}

            <div className="suggestions">
              {SUGGESTIONS.map((item) => {
                const disabled = loading || paused || (item.requiresMove && !hasMove);
                return (
                  <button
                    key={item.label}
                    type="button"
                    className="chip"
                    disabled={disabled}
                    onClick={() => void sendQuestion(item.prompt, false)}
                  >
                    <Icon name={item.icon} size={13} />
                    {item.label}
                  </button>
                );
              })}
            </div>

            <form
              className="chat-composer"
              onSubmit={(e) => {
                e.preventDefault();
                void sendQuestion(input, false);
              }}
            >
              <textarea
                rows={2}
                placeholder={paused ? 'Tutor ist pausiert…' : 'Frage zur Stellung… (Enter sendet, Shift+Enter Zeilenumbruch)'}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void sendQuestion(input, false);
                  }
                }}
                disabled={paused}
              />
              <div className="row" style={{ gap: 6, alignSelf: 'flex-end' }}>
                <button
                  type="button"
                  className="btn btn-ghost btn-icon btn-sm"
                  disabled={!voice.supported || paused}
                  title={voice.supported ? 'Sprach-Tutor starten' : 'Browser unterstützt keine Spracherkennung'}
                  aria-label="Sprach-Tutor starten"
                  onClick={() => {
                    setAutoSpeak(true);
                    voice.start();
                  }}
                >
                  <MicSvg size={15} />
                </button>

                {loading ? (
                  <button
                    type="button"
                    className="btn btn-danger btn-icon btn-sm"
                    onClick={cancelRequest}
                    title="Anfrage abbrechen"
                    aria-label="Anfrage abbrechen"
                  >
                    <StopSvg size={13} />
                  </button>
                ) : (
                  <button
                    type="submit"
                    className="btn btn-primary btn-icon btn-sm"
                    disabled={paused || !input.trim()}
                    title="Frage senden"
                    aria-label="Frage senden"
                  >
                    <SendSvg size={15} />
                  </button>
                )}
              </div>
            </form>
          </>
        )}
      </div>
    </aside>
  );

  if (isDocked) return content;

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 85,
        background: 'rgba(5, 6, 9, 0.5)',
        display: 'flex',
        justifyContent: 'flex-end',
      }}
      onClick={onClose}
    >
      {content}
    </div>
  );
}
