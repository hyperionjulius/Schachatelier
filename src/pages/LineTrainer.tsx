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

/** Laufender Linien-Stand für die Browsersitzung (zweite Sicherung neben dem Store). */
interface LineProgress {
  course: string;
  lineId: string;
  side: 'white' | 'black';
  requestedSide?: string | null;
  ply: number;
  mistakes: number[];
  done: boolean;
}

function progressKey(courseId: string, lineId: string | null, mode: string): string {
  return `atelier-line-progress:${courseId}:${lineId ?? '*'}:${mode}`;
}

function readProgress(key: string): LineProgress | null {
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return null;
    const v = JSON.parse(raw) as Partial<LineProgress>;
    if (
      typeof v.course !== 'string' ||
      typeof v.lineId !== 'string' ||
      (v.side !== 'white' && v.side !== 'black') ||
      typeof v.ply !== 'number' ||
      !Array.isArray(v.mistakes)
    )
      return null;
    return {
      course: v.course,
      lineId: v.lineId,
      side: v.side,
      requestedSide: v.requestedSide,
      ply: v.ply,
      mistakes: v.mistakes.filter((m): m is number => Number.isInteger(m) && m >= 0),
      done: v.done === true,
    };
  } catch {
    return null;
  }
}

function writeProgress(key: string, value: LineProgress | null) {
  try {
    if (value) sessionStorage.setItem(key, JSON.stringify(value));
    else sessionStorage.removeItem(key);
  } catch {
    // jsdom / privater Modus: ohne Sicherung weiter
  }
}

interface RestoredSession {
  queue: QueueItem[];
  qi: number;
  progress: LineProgress | null;
}

/** Baut die Queue und setzt einen gespeicherten Linien-Stand wieder ein, sofern er noch passt. */
function restoreSession(courseId: string, lineId: string | null, mode: string, side: string | null): RestoredSession {
  const queue = buildQueue(courseId, lineId, mode);
  const saved = readProgress(progressKey(courseId, lineId, mode));
  // Ein Seitenwechsel innerhalb der Runde darf beim Neuladen die Variante nicht zurücksetzen.
  const changedSide = (side === 'white' || side === 'black') && side !== (saved?.requestedSide ?? saved?.side);
  if (!saved || (saved.done && !lineId) || changedSide) return { queue, qi: 0, progress: null };
  let idx = queue.findIndex((q) => q.course.id === saved.course && q.line.id === saved.lineId);
  let nextQueue = queue;
  if (idx < 0) {
    const course = findCourse(saved.course);
    const line = course?.lines.find((l) => l.id === saved.lineId);
    // Nur Linien des angefragten Kurses (oder „alle“) übernehmen
    if (!course || !line || (courseId !== 'all' && courseId !== course.id)) return { queue, qi: 0, progress: null };
    nextQueue = [{ course, line }, ...queue];
    idx = 0;
  }
  const total = parseCoursePgn(nextQueue[idx].line.pgn).moves.length;
  const ply = Math.max(0, Math.min(Math.floor(saved.ply), total));
  return {
    queue: nextQueue,
    qi: idx,
    progress: { ...saved, ply, mistakes: saved.mistakes.filter((m) => m < total), done: saved.done && ply >= total },
  };
}

export default function LineTrainer() {
  const { query } = useRoute();
  const courseId = query.get('course') ?? 'all';
  const lineId = query.get('line');
  const mode = (query.get('mode') ?? 'review') as 'learn' | 'review';
  const notation = useStore((s) => s.settings.notation);

  const sideParam = query.get('side');
  const storageKey = progressKey(courseId, lineId, mode);
  const [restored] = useState(() => restoreSession(courseId, lineId, mode, sideParam));
  const [queue, setQueue] = useState<QueueItem[]>(restored.queue);
  const [qi, setQi] = useState(restored.qi);
  const item = queue[qi];
  const parsed = useMemo(() => (item ? parseCoursePgn(item.line.pgn) : null), [item]);
  const [side, setSide] = useState<'white' | 'black'>(() =>
    restored.progress
      ? restored.progress.side
      : sideParam === 'black' || sideParam === 'white'
        ? sideParam
        : (restored.queue[restored.qi]?.course.side ?? 'white'),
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
  const [ply, setPly] = useState(restored.progress?.ply ?? 0); // Anzahl gespielter Züge
  const [mistakes, setMistakes] = useState<number[]>(restored.progress?.mistakes ?? []);
  const [wrong, setWrong] = useState<{ san: string } | null>(null);
  const [showHint, setShowHint] = useState(false);
  const [done, setDone] = useState(restored.progress?.done ?? false);
  const [results, setResults] = useState<{ name: string; mistakes: number }[]>([]);
  const [opening, setOpening] = useState<string>('');
  const moveList = useRef<HTMLDivElement>(null);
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

  useEffect(() => {
    const list = moveList.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [ply, done]);

  // Gegnerzüge automatisch spielen
  useEffect(() => {
    if (!parsed || finished || userTurn || done) return;
    timer.current = window.setTimeout(
      () => {
        moveSound(moves[ply].san);
        setPly((p) => p + 1);
      },
      ply === 0 ? 220 : mode === 'learn' ? 260 : 180,
    );
    return () => clearTimeout(timer.current);
  }, [parsed, ply, userTurn, finished, done, mode, moves]);

  // Laufenden Stand sitzungsweit sichern; ein unberührter Start braucht keine Sicherung
  useEffect(() => {
    if (!item) return;
    const pristine = ply === 0 && mistakes.length === 0 && !done;
    writeProgress(
      storageKey,
      pristine ? null : { course: item.course.id, lineId: item.line.id, side, requestedSide: sideParam, ply, mistakes, done },
    );
  }, [storageKey, item, side, sideParam, ply, mistakes, done]);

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
    writeProgress(storageKey, null);
    const nextIdx = qi + 1;
    const next = queue[nextIdx];
    setQi(nextIdx);
    if (next && sideParam !== 'white' && sideParam !== 'black') {
      setSide(next.course.side);
    }
    resetLineState();
  };

  const restart = () => {
    writeProgress(storageKey, null);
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
    // Nur einen Direktlink ersetzen. Eine neue Route würde die laufende Runde neu mischen.
    if (sideParam && lineId && item) {
      const params = new URLSearchParams(query);
      params.set('side', nextSide);
      params.set('line', item.line.id);
      writeProgress(storageKey, null);
      navigate(`/openings-train?${params}`, { replace: true });
      return;
    }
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
        <div className="empty">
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

  const variantNumber = item.course.lines.findIndex((l) => l.id === item.line.id) + 1;
  const isBlindRecall = mode === 'review' && !done;
  const variantTitle = isBlindRecall ? `Variante ${variantNumber}` : item.line.name;
  const tutorAllowed = mode === 'learn' || done;
  const isLast = qi >= queue.length - 1;
  const uniqueMistakes = [...new Set(mistakes)].length;
  const positionLabel = ply > 0 ? `Nach ${formatSan(moves[ply - 1].san, notation)}` : 'Startstellung';
  const completedUserPlies = userPlies.filter((p) => ply > p).length;
  const playedMoves = moves.slice(0, ply);

  return (
    <div className="page-studio line-trainer">
      <div className="desk" data-focus={deskFocus}>
        {/* Col 1: KI-Tutor oder Abruf-Schutz */}
        <div className="desk-tutor">
          {isBlindRecall ? (
            <>
              <div className="tutor-title">
                <h3>KI-Tutor</h3>
                <span className="small muted">Pausiert</span>
              </div>
              <div className="recall-pause">
                <p className="small muted">Beim Abruf pausiert der Tutor. Du kannst dir den nächsten Zug am Brett zeigen lassen.</p>
                <button className="btn btn-sm" onClick={triggerHint} disabled={!userTurn || finished || showHint}>
                  <Icon name="bulb" /> Hinweis anzeigen
                </button>
              </div>
            </>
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
            <div className="trainer-progress">
              <div className="spread small muted">
                <span className="opening-ellipsis">{!isBlindRecall && opening ? opening : side === 'white' ? 'Du spielst Weiß' : 'Du spielst Schwarz'}</span>
                <span>{completedUserPlies} / {userPlies.length} Züge</span>
              </div>
              <div className="trainer-steps" aria-hidden="true">
                {userPlies.map((p) => <i key={p} className={ply > p ? 'complete' : ply === p ? 'current' : undefined} />)}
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
            <div className="grow">
              <h3 className="opening-ellipsis" title={variantTitle}>{variantTitle}</h3>
              <div className="tiny muted opening-ellipsis" title={item.course.name}>
                {item.course.name}{queue.length > 1 && ` · ${qi + 1}/${queue.length}`}
              </div>
            </div>
            <div className="icon-actions">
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
                className={`btn btn-ghost btn-icon btn-sm only-desktop ${deskFocus === 'moves' ? 'on' : ''}`}
                onClick={() => setFocus(deskFocus === 'moves' ? 'balanced' : 'moves')}
                title={deskFocus === 'moves' ? 'Standardansicht' : 'Zugliste vergrößern'}
                aria-label={deskFocus === 'moves' ? 'Zugliste verkleinern' : 'Zugliste vergrößern'}
                aria-pressed={deskFocus === 'moves'}
              >
                <FocusSvg expanded={deskFocus === 'moves'} size={14} />
              </button>
            </div>
          </div>

          <div className="trainer-controls">
            <span className="small muted">{mode === 'learn' ? 'Lernen' : 'Abruf'}</span>
            <Seg
              value={side}
              options={[{ v: 'white', l: 'Weiß' }, { v: 'black', l: 'Schwarz' }]}
              onChange={handleFlipSide}
            />
            <label className="trainer-variant">
              <span aria-hidden="true"><span>Variante </span>{variantNumber}/{item.course.lines.length}</span>
              <Icon name="down" size={14} />
              <select aria-label="Variante" value={item.line.id} onChange={(e) => handleSelectLine(e.target.value)}>
                {item.course.lines.map((l, i) => <option key={l.id} value={l.id}>{i + 1}. {l.name}</option>)}
              </select>
            </label>
          </div>

          <div className="trainer-feedback small" role="status">
            {done ? (
              <>
                <b className={uniqueMistakes ? 'opening-due' : 'up'}>
                  {uniqueMistakes ? `Linie beendet · ${uniqueMistakes} ${uniqueMistakes === 1 ? 'Zug' : 'Züge'} mit Hilfe oder Fehler` : mode === 'learn' ? 'Linie gelernt' : 'Fehlerfrei abgerufen'}
                </b>
                <p className="muted">{uniqueMistakes ? 'Diese Variante kommt bald wieder dran.' : 'Die nächste Wiederholung ist eingeplant.'}</p>
              </>
            ) : wrong ? (
              <>
                <b className="opening-due">{formatSan(wrong.san, notation)} weicht ab</b>
                <p className="muted">{mode === 'learn' || showHint ? 'Folge dem Pfeil auf dem Brett.' : 'Versuch es noch einmal oder nutze den Hinweis.'}</p>
              </>
            ) : !userTurn ? 'Gegner zieht …' : mode === 'learn' || showHint ? 'Spiele den markierten Zug.' : 'Welcher Zug folgt?'}
          </div>
          {commentNow && (
            <div key={commentNow.ply} className="desk-note trainer-comment small muted">
              {commentNow.ply >= 0 && <b>{formatSan(moves[commentNow.ply].san, notation)} </b>}
              {commentNow.text}
            </div>
          )}

          <div className="desk-scroll" ref={moveList}>
            <table className="trainer-table" aria-label="Gespielte Züge">
              <thead>
                <tr><th>Nr.</th><th>Weiß</th><th>Schwarz</th></tr>
              </thead>
              <tbody>
                {Array.from({ length: Math.ceil(playedMoves.length / 2) }, (_, i) => (
                  <tr key={i}>
                    <th scope="row">{i + 1}.</th>
                    {[0, 1].map((k) => {
                      const idx = i * 2 + k;
                      const move = playedMoves[idx];
                      return (
                        <td key={k} aria-current={idx === ply - 1 ? 'step' : undefined} className={mistakes.includes(idx) ? 'opening-due' : undefined}>
                          {move && formatSan(move.san, notation)}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
            {!playedMoves.length && <p className="small muted trainer-empty">{side === 'white' ? 'Du beginnst.' : 'Gegner beginnt …'}</p>}
          </div>

          {results.length > 1 && done && isLast && (
            <div className="desk-note trainer-results">
              <div className="small muted">
                Sitzung
              </div>
              {results.map((r, i) => (
                <div key={i} className="spread tiny">
                  <span>{r.name}</span>
                  <span className={r.mistakes ? 'down' : 'up'}>{r.mistakes ? `${r.mistakes} Fehler` : 'Fehlerfrei'}</span>
                </div>
              ))}
            </div>
          )}

          {/* Flush Aktionen: feste Fußleiste, wird nie von der Zugtabelle überdeckt */}
          <div className="desk-footer desk-actions">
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
                onClick={() => {
                  writeProgress(progressKey(item.course.id, item.line.id, 'review'), null);
                  navigate(`/openings-train?course=${item.course.id}&mode=review&line=${item.line.id}&side=${side}&r=${Date.now()}`);
                }}
              >
                <Icon name="repeat" size={14} /> Gleich abrufen
              </button>
            )}

            <div className="row wrap">
              {isBlindRecall && (
                <button className="btn grow" onClick={triggerHint} disabled={!userTurn || finished || showHint} title="Hinweis am Brett anzeigen">
                  <Icon name="bulb" /> Hinweis
                </button>
              )}
              <button className="btn grow" onClick={restart} title="Linie von vorne beginnen">
                <Icon name="refresh" /> Wiederholen
              </button>
              {tutorAllowed && (
                <button className="btn only-narrow grow" onClick={() => setTutorOpen(true)}>
                  <Icon name="bulb" /> KI-Tutor
                </button>
              )}
            </div>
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
