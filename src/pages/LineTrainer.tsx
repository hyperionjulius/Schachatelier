import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import type { Key } from '@lichess-org/chessground/types';
import Board, { type DrawShape } from '../components/Board';
import Icon from '../components/Icon';
import TutorDrawer from '../components/TutorDrawer';
import { Seg } from '../components/ui';
import { allCourses, findCourse, identifyOpening } from '../lib/openings';
import { parseCoursePgn } from '../lib/coursePgn';
import { lineKey, useStore } from '../lib/store';
import { isDue } from '../lib/srs';
import { navigate, useRoute } from '../lib/router';
import { formatSan, moveToUci, START_FEN } from '../lib/chess';
import { moveSound, playSound } from '../lib/sound';
import { checkAchievements } from '../lib/achievements';
import type { Course, CourseLine } from '../lib/types';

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

interface QueueItem {
  course: Course;
  line: CourseLine;
}

function buildQueue(courseId: string, lineId: string | null, mode: string): QueueItem[] {
  const lines = useStore.getState().lines;
  const courses = courseId === 'all' ? allCourses() : ([findCourse(courseId)].filter(Boolean) as Course[]);
  if (lineId) {
    const c = courses[0];
    const l = c?.lines.find((x) => x.id === lineId);
    return c && l ? [{ course: c, line: l }] : [];
  }
  if (mode === 'learn') {
    for (const c of courses) {
      const l = c.lines.find((x) => !lines[lineKey(c.id, x.id)]?.learned);
      if (l) return [{ course: c, line: l }];
    }
    return [];
  }
  const due: QueueItem[] = [];
  const learned: QueueItem[] = [];
  for (const c of courses)
    for (const l of c.lines) {
      const p = lines[lineKey(c.id, l.id)];
      if (!p?.learned) continue;
      if (isDue(p.card)) due.push({ course: c, line: l });
      else learned.push({ course: c, line: l });
    }
  if (due.length) return due.sort(() => Math.random() - 0.5);
  // nichts fällig: freies Üben, am längsten nicht gesehene zuerst
  return learned
    .sort((a, b) => (lines[lineKey(a.course.id, a.line.id)]?.card?.due ?? 0) - (lines[lineKey(b.course.id, b.line.id)]?.card?.due ?? 0))
    .slice(0, 5);
}

export default function LineTrainer() {
  const { query } = useRoute();
  const courseId = query.get('course') ?? 'all';
  const lineId = query.get('line');
  const mode = (query.get('mode') ?? 'review') as 'learn' | 'review';
  const notation = useStore((s) => s.settings.notation);

  const [queue, setQueue] = useState<QueueItem[]>(() => buildQueue(courseId, lineId, mode));
  const [qi, setQi] = useState(0);
  const item = queue[qi];
  const parsed = useMemo(() => (item ? parseCoursePgn(item.line.pgn) : null), [item]);
  const sideParam = query.get('side');
  const [side, setSide] = useState<'white' | 'black'>(() =>
    sideParam === 'black' || sideParam === 'white' ? sideParam : (queue[0]?.course.side ?? 'white'),
  );

  const [deskFocus, setDeskFocus] = useState<DeskFocus>(readDeskFocus);
  const setFocus = useCallback((next: DeskFocus) => {
    setDeskFocus(next);
    try {
      localStorage.setItem('atelier-desk-focus', next);
    } catch {
      // ignore storage errors
    }
  }, []);

  const [tutorOpen, setTutorOpen] = useState(false);
  const [ply, setPly] = useState(0); // Anzahl gespielter Züge
  const [mistakes, setMistakes] = useState<number[]>([]);
  const [wrong, setWrong] = useState<{ san: string } | null>(null);
  const [showHint, setShowHint] = useState(false);
  const [done, setDone] = useState(false);
  const [results, setResults] = useState<{ name: string; mistakes: number }[]>([]);
  const [opening, setOpening] = useState<string>('');
  const timer = useRef<number | undefined>(undefined);

  const moves = useMemo(() => parsed?.moves ?? [], [parsed]);
  const fen = ply === 0 ? START_FEN : moves[ply - 1].fen;
  const lastMove = ply > 0 ? [moves[ply - 1].uci.slice(0, 2), moves[ply - 1].uci.slice(2, 4)] : null;
  const userTurn = (ply % 2 === 0) === (side === 'white');
  const finished = ply >= moves.length;

  const userPlies = useMemo(
    () => moves.map((_, idx) => idx).filter((idx) => (idx % 2 === 0) === (side === 'white')),
    [moves, side],
  );

  const resetLineState = useCallback(() => {
    clearTimeout(timer.current);
    setPly(0);
    setMistakes([]);
    setWrong(null);
    setShowHint(false);
    setDone(false);
  }, []);

  // Gegnerzüge automatisch spielen
  useEffect(() => {
    if (!parsed || finished || userTurn || done) return;
    timer.current = window.setTimeout(
      () => {
        moveSound(moves[ply].san);
        setPly((p) => p + 1);
      },
      ply === 0 ? 700 : mode === 'learn' ? 900 : 500,
    );
    return () => clearTimeout(timer.current);
  }, [parsed, ply, userTurn, finished, done, mode, moves]);

  // Linie abgeschlossen
  useEffect(() => {
    if (!parsed || !finished || done || !item) return;
    setDone(true);
    const st = useStore.getState();
    const unique = [...new Set(mistakes)];
    const prev = st.lines[lineKey(item.course.id, item.line.id)];
    if (mode === 'learn' && !prev?.learned) st.lineLearned(item.course.id, item.line.id, unique);
    else st.lineReviewed(item.course.id, item.line.id, unique);
    setResults((r) => [...r, { name: item.line.name, mistakes: unique.length }]);
    if (!unique.length) {
      playSound('success');
    } else playSound('notify');
    checkAchievements();
  }, [finished, parsed, done, item, mistakes, mode]);

  useEffect(() => {
    void identifyOpening(moves.slice(0, ply).map((m) => m.fen)).then((o) => setOpening(o ? o.name : ''));
  }, [ply, moves]);

  const onMove = useCallback(
    (from: string, to: string, promotion?: string) => {
      if (!parsed || finished || !userTurn) return;
      const expected = moves[ply];
      const chess = new Chess(fen);
      let mv;
      try {
        mv = chess.move({ from, to, promotion });
      } catch {
        return;
      }
      if (moveToUci(mv) === expected.uci) {
        moveSound(mv.san);
        setWrong(null);
        setShowHint(false);
        setPly((p) => p + 1);
      } else {
        playSound('error');
        setWrong({ san: mv.san });
        if (!mistakes.includes(ply)) setMistakes((m) => [...m, ply]);
      }
    },
    [parsed, finished, userTurn, moves, ply, fen, mistakes],
  );

  const triggerHint = useCallback(() => {
    if (done || !userTurn || finished) return;
    setShowHint(true);
    if (!mistakes.includes(ply)) setMistakes((m) => [...m, ply]);
  }, [done, userTurn, finished, mistakes, ply]);

  const nextItem = () => {
    const nextIdx = qi + 1;
    const next = queue[nextIdx];
    setQi(nextIdx);
    if (next && sideParam !== 'white' && sideParam !== 'black') {
      setSide(next.course.side);
    }
    resetLineState();
  };

  const restart = () => {
    resetLineState();
  };

  const handleSelectLine = (nextLineId: string) => {
    if (!item || nextLineId === item.line.id) return;
    const nextLine = item.course.lines.find((l) => l.id === nextLineId);
    if (!nextLine) return;
    setQueue((prev) => prev.map((entry, idx) => (idx === qi ? { course: item.course, line: nextLine } : entry)));
    resetLineState();
  };

  const handleFlipSide = (nextSide: 'white' | 'black') => {
    if (nextSide === side) return;
    setSide(nextSide);
    resetLineState();
  };

  // Pfeile: im Lernmodus oder bei explizit angefordertem Hinweis
  const shapes = useMemo<DrawShape[]>(() => {
    if (!parsed || finished || !userTurn) return [];
    if (mode === 'learn' || showHint) {
      const u = moves[ply].uci;
      return [{ orig: u.slice(0, 2) as Key, dest: u.slice(2, 4) as Key, brush: mode === 'learn' && !wrong ? 'paleGreen' : 'green' }];
    }
    return [];
  }, [parsed, finished, userTurn, mode, showHint, moves, ply, wrong]);

  if (!item || !parsed) {
    return (
      <div className="page">
        <div className="card empty">
          <div className="big" style={{ color: 'var(--accent)' }}>
            <Icon name="check" size={32} />
          </div>
          <h2>{mode === 'learn' ? 'Alle Linien gelernt!' : 'Nichts zu wiederholen'}</h2>
          <p className="muted" style={{ margin: '8px 0 18px' }}>
            {mode === 'learn'
              ? 'Du kennst jede Linie dieses Kurses. Wiederhole sie regelmäßig, damit sie sitzen.'
              : 'Lerne zuerst ein paar Linien – dann erscheinen sie hier zur Wiederholung.'}
          </p>
          <button className="btn btn-primary" onClick={() => navigate(courseId === 'all' ? '/openings' : `/openings/${courseId}`)}>
            Zurück
          </button>
        </div>
      </div>
    );
  }

  // Kommentar: der zuletzt gespielte Zug mit Kommentar
  let comment: { text: string; ply: number } | null = null;
  for (let i = ply - 1; i >= 0; i--) {
    if (moves[i].comment) {
      comment = { text: moves[i].comment!, ply: i };
      break;
    }
    if (ply - i > 2) break;
  }
  if (!comment && ply === 0 && parsed.intro) comment = { text: parsed.intro, ply: -1 };
  const commentNow = mode === 'learn' || done ? comment : null;

  const isBlindRecall = mode === 'review' && !done;
  const tutorAllowed = mode === 'learn' || done;
  const isLast = qi >= queue.length - 1;
  const uniqueMistakes = [...new Set(mistakes)].length;
  const positionLabel = ply > 0 ? `Nach ${formatSan(moves[ply - 1].san, notation)}` : 'Startstellung';
  const completedUserPlies = userPlies.filter((p) => ply > p).length;
  const playedMoves = moves.slice(0, ply);

  return (
    <div className="page-studio">
      <div className="desk" data-focus={deskFocus}>
        {/* Col 1: KI-Tutor oder Abruf-Schutz */}
        <div className="desk-tutor">
          {isBlindRecall ? (
            <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
              <div className="tutor-title">
                <div className="row" style={{ gap: 8 }}>
                  <Icon name="bulb" size={16} />
                  <h3 style={{ fontSize: 15, margin: 0 }}>KI-Tutor</h3>
                </div>
                <span className="badge gray">Pausiert</span>
              </div>
              <div
                style={{
                  flex: 1,
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  textAlign: 'center',
                  padding: '28px 24px',
                  gap: 14,
                }}
              >
                <div
                  style={{
                    width: 44,
                    height: 44,
                    borderRadius: 10,
                    border: '1px solid var(--line)',
                    background: 'var(--panel-2)',
                    color: 'var(--text-2)',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Icon name="target" size={20} />
                </div>
                <p className="small muted" style={{ maxWidth: 270, lineHeight: 1.55, margin: 0 }}>
                  Dein Zug zählt — Der Tutor pausiert während des Abrufs, damit nichts verraten wird.
                </p>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={triggerHint}
                  disabled={!userTurn || finished || showHint}
                >
                  <Icon name="bulb" size={14} /> Hinweis am Brett anzeigen
                </button>
              </div>
            </div>
          ) : (
            <TutorDrawer
              mode="docked"
              open={true}
              onClose={() => {}}
              fen={fen}
              lines={[]}
              opening={opening || item.course.name}
              sessionKey={`opening-${item.course.id}-${item.line.id}`}
              focused={deskFocus === 'chat'}
              onToggleFocus={() => setFocus(deskFocus === 'chat' ? 'balanced' : 'chat')}
              hasMove={ply > 0}
              positionLabel={positionLabel}
            />
          )}
        </div>

        {/* Col 2: Brett + segmentierter Zug-Fortschritt */}
        <div className="desk-stage">
          <div className="desk-stage-inner">
            <div style={{ width: '100%', maxWidth: 'min(100%, 700px)', display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div className="spread" style={{ gap: 8 }}>
                <div className="row" style={{ gap: 8, minWidth: 0 }}>
                  <span className="small" style={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {item.line.name}
                  </span>
                  {opening && (
                    <span className="tiny dim" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      · {opening}
                    </span>
                  )}
                </div>
                <span className="tiny muted" style={{ fontVariantNumeric: 'tabular-nums', flexShrink: 0 }}>
                  {completedUserPlies} / {userPlies.length} Züge
                </span>
              </div>
              <div
                aria-label="Fortschritt der Variante"
                style={{
                  display: 'flex',
                  gap: 4,
                  width: '100%',
                  alignItems: 'center',
                }}
              >
                {userPlies.map((p) => {
                  const isCompleted = ply > p;
                  const isActive = !done && ply === p;
                  const bg = isCompleted
                    ? 'var(--accent)'
                    : isActive
                      ? 'var(--text)'
                      : 'var(--panel-3)';
                  return (
                    <div
                      key={p}
                      style={{
                        flex: 1,
                        height: 5,
                        borderRadius: 99,
                        background: bg,
                        opacity: isActive ? 0.9 : 1,
                        transition: 'background 0.2s ease',
                      }}
                    />
                  );
                })}
              </div>
            </div>

            <div className="board-row">
              <div className="board-size no-eval">
                <Board
                  fen={fen}
                  orientation={side}
                  movable={userTurn && !finished ? side : null}
                  lastMove={lastMove}
                  onMove={onMove}
                  shapes={shapes}
                  className={wrong ? 'shake' : ''}
                />
              </div>
            </div>
          </div>
        </div>

        {/* Col 3: Studio-Steuerung, Kommentar, Zugtabelle & Aktionen */}
        <div className="desk-moves">
          <div className="side-heading">
            <div className="col" style={{ gap: 2, minWidth: 0 }}>
              <h3 style={{ fontSize: 15, margin: 0 }}>Eröffnungstraining</h3>
              <span className="tiny muted" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {item.course.name}
                {queue.length > 1 ? ` · ${qi + 1}/${queue.length}` : ''}
              </span>
            </div>
            <div className="row" style={{ gap: 4, flexShrink: 0 }}>
              <button
                type="button"
                className="btn btn-ghost btn-icon btn-sm"
                onClick={() => navigate(courseId === 'all' ? '/openings' : `/openings/${courseId}`)}
                title="Zur Übersicht"
                aria-label="Zur Übersicht"
              >
                <Icon name="x" size={14} />
              </button>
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
          </div>

          {/* Flush Control Strip: Varianten-Auswahl + Seiten-Umschalter */}
          <div
            style={{
              padding: '10px 14px',
              borderBottom: '1px solid var(--line)',
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
            }}
          >
            <div className="spread" style={{ gap: 8 }}>
              <span className={`badge ${mode === 'learn' ? 'blue' : 'gold'}`}>
                {mode === 'learn' ? 'Lernen' : 'Abruf'}
              </span>
              <Seg
                value={side}
                options={[
                  { v: 'white', l: '♔ Weiß' },
                  { v: 'black', l: '♚ Schwarz' },
                ]}
                onChange={handleFlipSide}
              />
            </div>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <span className="tiny dim">Variante</span>
              <select
                className="input"
                value={item.line.id}
                onChange={(e) => handleSelectLine(e.target.value)}
                style={{ width: '100%', fontSize: 13, padding: '6px 10px' }}
              >
                {item.course.lines.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {/* Status / Feedback */}
          {!done && wrong && (
            <div
              className="fade-in"
              style={{
                padding: '10px 14px',
                borderBottom: '1px solid var(--line)',
                background: 'rgba(230, 179, 77, 0.08)',
              }}
            >
              <div className="small" style={{ fontWeight: 600, marginBottom: 3 }}>
                {formatSan(wrong.san, notation)} weicht ab
              </div>
              <p className="tiny muted" style={{ margin: 0, lineHeight: 1.45 }}>
                {mode === 'review'
                  ? 'Legal, aber die gewählte Variante geht anders weiter. Versuche es noch einmal — oder nutze die Glühbirne für einen Hinweis.'
                  : 'Folge dem markierten Zug auf dem Brett.'}
              </p>
            </div>
          )}

          {!done && !wrong && (
            <div
              style={{
                padding: '9px 14px',
                borderBottom: '1px solid var(--line)',
                display: 'flex',
                alignItems: 'center',
                gap: 8,
              }}
            >
              {userTurn ? (
                <>
                  <Icon name="target" size={14} style={{ color: 'var(--accent)', flexShrink: 0 }} />
                  <span className="tiny muted">
                    {mode === 'learn'
                      ? 'Spiele den markierten Zug und lies die Erklärung.'
                      : 'Spiele den nächsten Zug aus dem Gedächtnis.'}
                  </span>
                </>
              ) : (
                <>
                  <span className="spinner" style={{ width: 13, height: 13, flexShrink: 0 }} />
                  <span className="tiny muted">Gegner zieht …</span>
                </>
              )}
            </div>
          )}

          {done && (
            <div
              className="fade-in"
              style={{
                padding: '10px 14px',
                borderBottom: '1px solid var(--line)',
                background: uniqueMistakes ? 'rgba(230, 179, 77, 0.08)' : 'rgba(92, 184, 128, 0.1)',
              }}
            >
              <div className="row" style={{ gap: 6, marginBottom: 2 }}>
                <Icon name={uniqueMistakes ? 'info' : 'check'} size={15} style={{ color: uniqueMistakes ? 'var(--gold)' : 'var(--accent)' }} />
                <span className="small" style={{ fontWeight: 650 }}>
                  {uniqueMistakes
                    ? `Linie beendet · ${uniqueMistakes} ${uniqueMistakes === 1 ? 'Hinweis/Fehler' : 'Hinweise/Fehler'}`
                    : mode === 'learn'
                      ? 'Linie gelernt'
                      : 'Fehlerfrei abgerufen'}
                </span>
              </div>
              <p className="tiny muted" style={{ margin: 0, lineHeight: 1.45 }}>
                {uniqueMistakes
                  ? 'Diese Variante kommt bald wieder dran. Du kannst jetzt auch direkt gegen Stockfish weiterspielen.'
                  : 'Der nächste Wiederholungstermin wurde nach hinten verschoben.'}
              </p>
            </div>
          )}

          {/* Flush Kommentar / Anleitung (im Lernmodus oder nach Abschluss) */}
          {commentNow && (
            <div
              key={commentNow.ply}
              className="fade-in"
              style={{
                padding: '10px 14px',
                borderBottom: '1px solid var(--line)',
                fontSize: 13,
                lineHeight: 1.5,
                color: 'var(--text-2)',
              }}
            >
              {commentNow.ply >= 0 && (
                <b style={{ color: 'var(--text)' }}>{formatSan(moves[commentNow.ply].san, notation)}: </b>
              )}
              {commentNow.text}
            </div>
          )}

          {/* Flush 2-Spalten Zugtabelle */}
          <div className="fill" style={{ display: 'flex', flexDirection: 'column', minHeight: 0, flex: 1 }}>
            <div className="moves" style={{ flex: 1, minHeight: 120, border: 0, borderRadius: 0 }}>
              <div className="moves-grid">
                <div className="num tiny dim" style={{ fontWeight: 600 }}>Nr.</div>
                <div className="tiny dim" style={{ fontWeight: 600, padding: '2px 6px' }}>Weiß</div>
                <div className="tiny dim" style={{ fontWeight: 600, padding: '2px 6px' }}>Schwarz</div>
                {Array.from({ length: Math.ceil(playedMoves.length / 2) }, (_, i) => (
                  <div key={i} style={{ display: 'contents' }}>
                    <div className="num">{i + 1}.</div>
                    {[0, 1].map((k) => {
                      const idx = i * 2 + k;
                      if (idx >= playedMoves.length) return <div key={k} />;
                      const isLatest = idx === playedMoves.length - 1;
                      const hadMistake = mistakes.includes(idx);
                      return (
                        <div
                          key={k}
                          className={`mv ${isLatest ? 'active' : ''}`}
                          style={{ color: hadMistake ? 'var(--gold)' : undefined, cursor: 'default' }}
                        >
                          {formatSan(playedMoves[idx].san, notation)}
                        </div>
                      );
                    })}
                  </div>
                ))}
              </div>
              {!playedMoves.length && (
                <div className="small dim" style={{ padding: '10px 14px' }}>
                  {side === 'white' ? 'Du beginnst.' : 'Gegner beginnt …'}
                </div>
              )}
            </div>
          </div>

          {results.length > 1 && done && isLast && (
            <div style={{ padding: '10px 14px', borderTop: '1px solid var(--line)' }}>
              <div className="tiny dim" style={{ fontWeight: 600, marginBottom: 6 }}>
                Sitzung
              </div>
              {results.map((r, i) => (
                <div key={i} className="spread tiny" style={{ padding: '2px 0' }}>
                  <span>{r.name}</span>
                  <span className={r.mistakes ? 'down' : 'up'}>{r.mistakes ? `${r.mistakes} Fehler` : 'Fehlerfrei'}</span>
                </div>
              ))}
            </div>
          )}

          {/* Flush Aktionen */}
          <div
            style={{
              padding: '12px 14px',
              borderTop: '1px solid var(--line)',
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
            }}
          >
            {done && (
              <button
                type="button"
                className="btn btn-primary wide"
                onClick={() => navigate('/play/coach?fen=' + encodeURIComponent(fen) + '&color=' + side + '&assist=1&tc=none')}
              >
                <Icon name="bot" size={15} /> Gegen Stockfish weiterspielen
              </button>
            )}

            {done && !isLast && (
              <button type="button" className="btn wide" onClick={nextItem} autoFocus>
                Nächste Linie <Icon name="right" size={15} />
              </button>
            )}

            {done && isLast && mode === 'learn' && (
              <button
                type="button"
                className="btn wide"
                onClick={() => navigate(`/openings-train?course=${item.course.id}&mode=review&line=${item.line.id}&r=${Date.now()}`)}
              >
                <Icon name="repeat" size={14} /> Gleich abrufen
              </button>
            )}

            <div className="row" style={{ gap: 8 }}>
              <button
                type="button"
                className="btn grow"
                onClick={triggerHint}
                disabled={done || mode === 'learn' || !userTurn || finished || showHint}
                title="Hinweis am Brett anzeigen"
              >
                <Icon name="bulb" size={15} /> Hinweis
              </button>
              <button type="button" className="btn grow" onClick={restart} title="Linie von vorne beginnen">
                <Icon name="refresh" size={15} /> Wiederholen
              </button>
            </div>

            {tutorAllowed && (
              <button type="button" className="btn only-narrow wide" onClick={() => setTutorOpen(true)}>
                <Icon name="bulb" size={15} /> KI-Tutor
              </button>
            )}
          </div>
        </div>
      </div>

      {tutorAllowed && (
        <TutorDrawer
          mode="drawer"
          open={tutorOpen}
          onClose={() => setTutorOpen(false)}
          fen={fen}
          lines={[]}
          opening={opening || item.course.name}
          sessionKey={`opening-${item.course.id}-${item.line.id}`}
          hasMove={ply > 0}
          positionLabel={positionLabel}
        />
      )}
    </div>
  );
}
