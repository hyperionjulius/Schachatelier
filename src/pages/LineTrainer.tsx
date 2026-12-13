import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import type { Key } from '@lichess-org/chessground/types';
import Board, { type DrawShape } from '../components/Board';
import Icon from '../components/Icon';
import { allCourses, findCourse, identifyOpening } from '../lib/openings';
import { parseCoursePgn } from '../lib/coursePgn';
import { lineKey, useStore } from '../lib/store';
import { isDue } from '../lib/srs';
import { navigate, useRoute } from '../lib/router';
import { formatSan, moveToUci, START_FEN } from '../lib/chess';
import { moveSound, playSound } from '../lib/sound';
import { checkAchievements } from '../lib/achievements';
import type { Course, CourseLine } from '../lib/types';

interface QueueItem {
  course: Course;
  line: CourseLine;
}

function buildQueue(courseId: string, lineId: string | null, mode: string): QueueItem[] {
  const lines = useStore.getState().lines;
  const courses = courseId === 'all' ? allCourses() : [findCourse(courseId)].filter(Boolean) as Course[];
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
  return learned.sort((a, b) => (lines[lineKey(a.course.id, a.line.id)]?.card?.due ?? 0) - (lines[lineKey(b.course.id, b.line.id)]?.card?.due ?? 0)).slice(0, 5);
}

export default function LineTrainer() {
  const { query } = useRoute();
  const courseId = query.get('course') ?? 'all';
  const lineId = query.get('line');
  const mode = (query.get('mode') ?? 'review') as 'learn' | 'review';
  const notation = useStore((s) => s.settings.notation);

  const [queue] = useState(() => buildQueue(courseId, lineId, mode));
  const [qi, setQi] = useState(0);
  const item = queue[qi];
  const parsed = useMemo(() => (item ? parseCoursePgn(item.line.pgn) : null), [item]);
  const sideParam = query.get('side');
  const side: 'white' | 'black' = sideParam === 'black' || sideParam === 'white' ? sideParam : (item?.course.side ?? 'white');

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
        if (mode === 'review') setShowHint(true);
      }
    },
    [parsed, finished, userTurn, moves, ply, fen, mistakes, mode],
  );

  const nextItem = () => {
    setQi((i) => i + 1);
    setPly(0);
    setMistakes([]);
    setWrong(null);
    setShowHint(false);
    setDone(false);
  };

  const restart = () => {
    setPly(0);
    setMistakes([]);
    setWrong(null);
    setShowHint(false);
    setDone(false);
  };

  // Pfeile: im Lernmodus wird der richtige Zug gezeigt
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
            {mode === 'learn' ? 'Du kennst jede Linie dieses Kurses. Wiederhole sie regelmäßig, damit sie sitzen.' : 'Lerne zuerst ein paar Linien – dann erscheinen sie hier zur Wiederholung.'}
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

  const sideName = side === 'white' ? 'Weiß' : 'Schwarz';
  const isLast = qi >= queue.length - 1;

  return (
    <div className="page page-wide">
      <div className="board-layout">
        <div className="board-col">
          <div className="board-size">
            <Board fen={fen} orientation={side} movable={userTurn && !finished ? side : null} lastMove={lastMove} onMove={onMove} shapes={shapes} className={wrong ? 'shake' : ''} />
          </div>
        </div>
        <div className="side-panel">
          <div className="card">
            <div className="spread">
              <div className="row" style={{ gap: 6 }}>
                <span className={`badge ${mode === 'learn' ? 'blue' : 'gold'}`}>{mode === 'learn' ? 'Lernen' : 'Wiederholen'}</span>
                {queue.length > 1 && (
                  <span className="tiny dim">
                    {qi + 1} / {queue.length}
                  </span>
                )}
              </div>
              <button className="btn btn-ghost btn-sm only-desktop" onClick={() => navigate(courseId === 'all' ? '/openings' : `/openings/${courseId}`)} aria-label="Schließen">
                <Icon name="x" />
              </button>
            </div>
            <h2 style={{ marginTop: 8 }}>{item.line.name}</h2>
            <div className="small muted">
              {item.course.name} · du spielst {sideName}
            </div>
            <div className="progress" style={{ marginTop: 12 }}>
              <div style={{ width: `${(ply / moves.length) * 100}%`, background: item.course.color }} />
            </div>
            {opening && (
              <div className="row tiny dim" style={{ marginTop: 8, gap: 6 }}>
                <Icon name="book" size={13} />
                <span>{opening}</span>
              </div>
            )}
          </div>

          {commentNow ? (
            <div className="comment-box fade-in" key={commentNow.ply}>
              {commentNow.ply >= 0 && <b>{formatSan(moves[commentNow.ply].san, notation)}: </b>}
              {commentNow.text}
            </div>
          ) : null}

          {!done &&
            (wrong ? (
              <div className="feedback bad fade-in">
                <div className="icon">✕</div>
                <div>
                  <h3>{formatSan(wrong.san, notation)} ist nicht die Repertoire-Fortsetzung</h3>
                  <p>{mode === 'review' ? 'Der grüne Pfeil zeigt den richtigen Zug.' : 'Folge dem Pfeil.'}</p>
                </div>
              </div>
            ) : userTurn ? (
              <div className="feedback info">
                <div className="icon">♞</div>
                <div>
                  <h3>{mode === 'learn' ? 'Spiele den markierten Zug' : 'Wie geht es weiter?'}</h3>
                  <p>{mode === 'learn' ? 'Lies die Erklärung und führe den Zug aus.' : `Spiele den nächsten Zug für ${sideName} aus dem Gedächtnis.`}</p>
                </div>
              </div>
            ) : (
              <div className="feedback">
                <div className="icon" style={{ background: 'var(--panel-3)' }}>
                  <span className="spinner" />
                </div>
                <div>
                  <h3>Gegner zieht …</h3>
                  <p>Achte auf den Zug.</p>
                </div>
              </div>
            ))}

          {done && (
            <div className={`feedback ${mistakes.length ? 'warn' : 'good'} fade-in`}>
              <div className="icon">{mistakes.length ? '!' : '✓'}</div>
              <div>
                <h3>{mistakes.length ? `Linie beendet – ${[...new Set(mistakes)].length} Fehler` : mode === 'learn' ? 'Linie gelernt!' : 'Fehlerfrei!'}</h3>
                <p>{mistakes.length ? 'Diese Linie kommt bald wieder dran.' : 'Der nächste Wiederholungstermin wurde nach hinten verschoben.'}</p>
              </div>
            </div>
          )}

          <div className={done || (mode === 'review' && userTurn && !finished) ? 'board-controls' : 'row'}>
            {!done && mode === 'review' && userTurn && !finished && (
              <button
                className="btn wide"
                onClick={() => {
                  setShowHint(true);
                  if (!mistakes.includes(ply)) setMistakes((m) => [...m, ply]);
                }}
              >
                <Icon name="bulb" /> Zug zeigen
              </button>
            )}
            {done && !isLast && (
              <button className="btn btn-primary btn-lg wide" onClick={nextItem} autoFocus>
                Nächste Linie <Icon name="right" />
              </button>
            )}
            {done && isLast && mode === 'learn' && (
              <>
                <button className="btn btn-primary wide" onClick={() => navigate(`/openings-train?course=${item.course.id}&mode=review&line=${item.line.id}&r=${Date.now()}`)}>
                  <Icon name="repeat" /> Gleich festigen
                </button>
                <button className="btn" onClick={() => navigate(`/openings/${item.course.id}`)}>
                  Zum Kurs
                </button>
              </>
            )}
            {done && isLast && mode === 'review' && (
              <>
                <button className="btn btn-primary wide" onClick={() => navigate(courseId === 'all' ? '/openings' : `/openings/${courseId}`)}>
                  Fertig
                </button>
                <button className="btn" onClick={restart} title="Nochmal">
                  <Icon name="refresh" />
                </button>
              </>
            )}
          </div>

          <div className="card" style={{ padding: 12 }}>
            <div className="tiny dim" style={{ marginBottom: 6 }}>
              Zugfolge
            </div>
            <div className="row wrap" style={{ gap: 2, fontSize: 14 }}>
              {moves.slice(0, ply).map((m, i) => (
                <span key={i} className="mv-inline" style={{ color: mistakes.includes(i) ? 'var(--red)' : undefined }}>
                  {i % 2 === 0 && <span className="dim">{i / 2 + 1}.</span>}
                  {formatSan(m.san, notation)}
                </span>
              ))}
              {!ply && <span className="dim small">–</span>}
            </div>
          </div>

          {results.length > 1 && done && isLast && (
            <div className="card">
              <h3 style={{ marginBottom: 8 }}>Sitzung</h3>
              {results.map((r, i) => (
                <div key={i} className="spread small" style={{ padding: '3px 0' }}>
                  <span>{r.name}</span>
                  <span className={r.mistakes ? 'down' : 'up'}>{r.mistakes ? `${r.mistakes} Fehler` : '✓'}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
