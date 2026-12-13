import { useCallback, useEffect, useRef, useState } from 'react';
import Icon from './Icon';
import type { MoveFeedbackData } from '../lib/moveFeedback';
import {
  askTutor,
  clearTutorHistory,
  getTutorHistory,
  getTutorStatus,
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
  onPreviewLine?: (uciMoves: string[]) => void;
  initialQuestion?: string | null;
  onConsumeInitialQuestion?: () => void;
}

const QUICK_CHIPS = [
  'Was ist hier der beste Plan?',
  'Droht meinem Gegner etwas?',
  'Erkläre meinen letzten Zug',
];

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
}: TutorDrawerProps) {
  const isDocked = mode === 'docked';
  const isActive = isDocked || open;
  const [status, setStatus] = useState<TutorStatus>({
    available: true,
    mode: 'local',
    label: 'Stockfish · lokal',
  });
  const [style, setStyle] = useState<'brief' | 'detailed'>('brief');
  const [messages, setMessages] = useState<TutorMessage[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [autoSpeak, setAutoSpeak] = useState(false);

  const listRef = useRef<HTMLDivElement>(null);
  const messagesRef = useRef(messages);
  const autoSpeakRef = useRef(autoSpeak);

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  useEffect(() => {
    autoSpeakRef.current = autoSpeak;
  }, [autoSpeak]);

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
    if (!isActive) return;
    const node = listRef.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [messages, loading, isActive]);

  const voiceSpeakRef = useRef<(text: string) => void>(() => {});

  const sendQuestion = useCallback(
    async (rawQuestion: string, fromVoice = false) => {
      const q = rawQuestion.trim();
      if (!q || loading) return;

      const userMsg: TutorMessage = {
        id: `u-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        role: 'user',
        text: q,
        createdAt: Date.now(),
      };

      const historySnapshot = messagesRef.current.slice(-8).map((m) => ({
        role: m.role,
        text: m.text,
      }));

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

        const botMsg: TutorMessage = {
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

        if (fromVoice || autoSpeakRef.current) {
          voiceSpeakRef.current(res.reply);
        }
      } finally {
        setLoading(false);
      }
    },
    [fen, lines, loading, moveComparison, opening, sessionKey, style],
  );

  const voice = useVoiceTutor({
    onTranscript: (text) => {
      void sendQuestion(text, true);
    },
  });
  const { stop: stopVoice, cut: cutVoice, speak: speakVoice } = voice;

  useEffect(() => {
    voiceSpeakRef.current = speakVoice;
  }, [speakVoice]);

  // Stop voice when drawer closes
  useEffect(() => {
    if (!isActive) {
      stopVoice();
      cutVoice();
    }
  }, [isActive, stopVoice, cutVoice]);

  // Consume initialQuestion when active
  useEffect(() => {
    if (!isActive || !initialQuestion) return;
    const q = initialQuestion;
    const timer = window.setTimeout(() => {
      onConsumeInitialQuestion?.();
      void sendQuestion(q, false);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [isActive, initialQuestion, onConsumeInitialQuestion, sendQuestion]);

  const handleReset = async () => {
    voice.cut();
    setMessages([]);
    await clearTutorHistory(sessionKey);
  };

  if (!isActive) return null;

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
              background: 'var(--panel)',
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
      <div
        style={{
          padding: '14px 16px',
          borderBottom: '1px solid var(--line)',
          background: 'var(--panel-2)',
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
        }}
      >
        <div className="spread">
          <div className="row" style={{ gap: 8 }}>
            <Icon name="sparkle" size={18} style={{ color: 'var(--accent)' }} />
            <h3 style={{ fontSize: 16 }}>Schach-Tutor</h3>
            <span className={`badge ${status.mode === 'cloud' ? 'blue' : 'green'}`}>
              {status.label}
            </span>
          </div>
          {!isDocked && (
            <button className="btn btn-ghost btn-icon" onClick={onClose} aria-label="Schließen">
              <Icon name="x" size={18} />
            </button>
          )}
        </div>

          <div className="spread" style={{ gap: 8, flexWrap: 'wrap' }}>
            <div className="seg">
              <button
                type="button"
                className={style === 'brief' ? 'on' : ''}
                onClick={() => setStyle('brief')}
              >
                Kurz
              </button>
              <button
                type="button"
                className={style === 'detailed' ? 'on' : ''}
                onClick={() => setStyle('detailed')}
              >
                Ausführlich
              </button>
            </div>

            <div className="row" style={{ gap: 6 }}>
              <button
                type="button"
                className={`btn btn-sm ${voice.listening ? 'btn-primary' : ''}`}
                disabled={!voice.supported}
                title={voice.supported ? 'Sprach-Tutor starten/stoppen' : 'Browser unterstützt keine Spracherkennung'}
                onClick={() => {
                  if (voice.listening) {
                    voice.stop();
                  } else {
                    setAutoSpeak(true);
                    voice.start();
                  }
                }}
              >
                <Icon name="sound" size={15} />
                {voice.listening ? 'Hört zu…' : 'Sprache'}
              </button>

              {voice.speaking && (
                <button
                  type="button"
                  className="btn btn-sm btn-danger"
                  onClick={voice.cut}
                  title="Sprachausgabe sofort stoppen"
                >
                  <Icon name="pause" size={14} />
                  Stopp
                </button>
              )}

              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={() => void handleReset()}
                title="Neues Gespräch beginnen"
              >
                <Icon name="refresh" size={14} />
                Neu
              </button>
            </div>
          </div>

          {(voice.partial || voice.error) && (
            <div
              className="tiny"
              style={{
                padding: '6px 10px',
                borderRadius: 8,
                background: voice.error ? 'rgba(239, 91, 87, 0.14)' : 'var(--panel-2)',
                color: voice.error ? 'var(--red)' : 'var(--text-2)',
                border: '1px solid var(--line)',
              }}
            >
              {voice.error ? voice.error : `🎙️ „${voice.partial}…“`}
            </div>
          )}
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
            gap: 12,
          }}
        >
          {messages.length === 0 && !loading && (
            <div className="card" style={{ background: 'var(--panel-2)', border: '1px solid var(--line)', padding: 14 }}>
              <div style={{ fontWeight: 650, marginBottom: 4 }}>Frag deinen Schach-Tutor</div>
              <p className="small muted">
                Ich analysiere die aktuelle Stellung mit Stockfish{opening ? ` (${opening})` : ''} und erkläre dir Pläne, Drohungen und bessere Alternativen.
              </p>
            </div>
          )}

          {messages.map((m) => {
            const isUser = m.role === 'user';
            return (
              <div
                key={m.id}
                style={{
                  alignSelf: isUser ? 'flex-end' : 'flex-start',
                  maxWidth: '90%',
                  background: isUser ? 'var(--accent-soft)' : 'var(--panel-2)',
                  border: `1px solid ${isUser ? 'var(--accent-border)' : 'var(--line)'}`,
                  borderRadius: 12,
                  padding: '10px 12px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                }}
              >
                <div style={{ whiteSpace: 'pre-wrap', fontSize: 14, lineHeight: 1.5 }}>{m.text}</div>

                {!isUser && m.evidence && m.evidence.length > 0 && (
                  <div className="row wrap" style={{ gap: 6 }}>
                    {m.evidence.map((ev, idx) => (
                      <button
                        key={idx}
                        type="button"
                        className="chip"
                        disabled={!onPreviewLine || ev.uci.length === 0}
                        onClick={() => onPreviewLine?.(ev.uci)}
                        title="Variante auf dem Brett ansehen"
                        style={{ fontSize: 12 }}
                      >
                        <Icon name="play" size={11} />
                        {ev.label}
                      </button>
                    ))}
                  </div>
                )}

                {!isUser && (
                  <div className="spread tiny dim">
                    <span>{m.source === 'cloud' ? 'Cloud AI' : 'Stockfish · lokal'}</span>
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
                )}
              </div>
            );
          })}

          {loading && (
            <div
              className="small muted"
              style={{
                alignSelf: 'flex-start',
                background: 'var(--panel-2)',
                border: '1px solid var(--line)',
                borderRadius: 12,
                padding: '10px 12px',
              }}
            >
              Denke über die Stellung nach…
            </div>
          )}
        </div>

        {/* Quick Chips & Input */}
        <div
          style={{
            padding: '10px 14px 14px',
            borderTop: '1px solid var(--line)',
            background: 'var(--panel-2)',
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
          }}
        >
          <div className="row wrap" style={{ gap: 6 }}>
            {QUICK_CHIPS.map((chip) => (
              <button
                key={chip}
                type="button"
                className="chip"
                disabled={loading}
                onClick={() => void sendQuestion(chip, false)}
                style={{ fontSize: 12 }}
              >
                {chip}
              </button>
            ))}
          </div>

          <form
            className="row"
            style={{ gap: 8 }}
            onSubmit={(e) => {
              e.preventDefault();
              void sendQuestion(input, false);
            }}
          >
            <input
              type="text"
              className="input grow"
              placeholder="Frage zur Stellung stellen…"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              disabled={loading}
            />
            <button type="submit" className="btn btn-primary" disabled={loading || !input.trim()}>
              Senden
            </button>
          </form>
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
