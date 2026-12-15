import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import type { Key } from '@lichess-org/chessground/types';
import Board, { type DrawShape } from '../components/Board';
import TutorDrawer from '../components/TutorDrawer';
import { Button, Dialog, EmptyState, Icon, IconButton, Page, PageHeader, Seg, Spinner, back, navigate, useRoute } from '../design/react/index.ts';
import { allCourses, findCourse, identifyOpening, parseMoveQuery } from '../lib/openings';
import { parseCoursePgn } from '../lib/coursePgn';
import { lineKey, useStore } from '../lib/store';
import { isDue } from '../lib/srs';
import { formatSan, moveToUci, START_FEN } from '../lib/chess';
import { moveSound, playSound } from '../lib/sound';
import { checkAchievements } from '../lib/achievements';
import { useBoardLayout, useBoardShortcuts, useIsWideStudio } from '../lib/useBoardLayout';
import type { Course, CourseLine } from '../lib/types';

interface QueueItem {
  course: Course;
  line: CourseLine;
}

/**
 * Baut aus einer beliebigen ECO-Zugfolge (?ecoMoves=…) einen flüchtigen Kurs mit genau einer Linie.
 * Ungültige Züge kürzen die Linie auf den spielbaren Anfang.
 */
function ecoCourse(ecoMoves: string, name: string, eco: string, side: Course['side']): Course | null {
  const tokens = ecoMoves.replace(/[{}]/g, ' ').replace(/\b\d+\.+/g, ' ').split(/\s+/).filter(Boolean);
  const chess = new Chess();
  const sans: string[] = [];
  for (const token of tokens) {
    const san = parseMoveQuery(token)?.[0];
    if (!san) break;
    try {
      sans.push(chess.move(san).san);
    } catch {
      break;
    }
  }
  if (!sans.length) return null;
  const title = name.trim() || 'ECO-Variante';
  const pgn = sans.map((san, i) => (i % 2 ? san : `${i / 2 + 1}.${san}`)).join(' ');
  const intro = `{${eco ? `${eco} · ` : ''}${title.replace(/[{}]/g, '')} – Theorievariante aus der Eröffnungsdatenbank.}`;
  let hash = 0;
  for (const ch of sans.join(' ')) hash = (hash * 31 + ch.charCodeAt(0)) | 0;
  return {
    id: `eco-${(hash >>> 0).toString(36)}`,
    name: title,
    side,
    level: 2,
    eco,
    emoji: '',
    color: '',
    tagline: '',
    description: '',
    ideas: [],
    lines: [{ id: 'eco', name: title.split(': ').pop() || title, pgn: `${intro} ${pgn}` }],
  };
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
function restoreSession(
  courseId: string,
  lineId: string | null,
  mode: string,
  side: string | null,
  eco: { course: Course | null } | null,
): RestoredSession {
  // ECO-Modus: genau die angefragte Variante – oder nichts, wenn sie unlesbar ist.
  const synthetic = eco?.course ?? null;
  const queue = eco ? (synthetic ? [{ course: synthetic, line: synthetic.lines[0] }] : []) : buildQueue(courseId, lineId, mode);
  const saved = readProgress(progressKey(courseId, lineId, mode));
  // Ein Seitenwechsel innerhalb der Runde darf beim Neuladen die Variante nicht zurücksetzen.
  const changedSide = (side === 'white' || side === 'black') && side !== (saved?.requestedSide ?? saved?.side);
  if (!saved || (saved.done && !lineId) || changedSide) return { queue, qi: 0, progress: null };
  let idx = queue.findIndex((q) => q.course.id === saved.course && q.line.id === saved.lineId);
  let nextQueue = queue;
  if (idx < 0) {
    const course = synthetic ? undefined : findCourse(saved.course);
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
  const ecoMoves = query.get('ecoMoves');
  const sideParam = query.get('side');
  // Flüchtiger Kurs für eine beliebige ECO-Variante; ohne ecoMoves bleibt alles beim Kursverhalten.
  const [synthetic] = useState(() =>
    ecoMoves
      ? ecoCourse(ecoMoves, query.get('ecoName') ?? '', query.get('eco')?.trim().toUpperCase() ?? '', sideParam === 'black' ? 'black' : 'white')
      : null,
  );
  const isEco = !!ecoMoves;
  const courseId = synthetic?.id ?? query.get('course') ?? 'all';
  const lineId = isEco ? null : query.get('line');
  const mode = (query.get('mode') ?? (isEco ? 'learn' : 'review')) as 'learn' | 'review';
  const notation = useStore((s) => s.settings.notation);
  const wideStudio = useIsWideStudio();
  const { deskFocus, setDeskFocus, tutorCollapsed, toggleTutor, panelCollapsed, togglePanel, zenActive, toggleZen } = useBoardLayout();

  const storageKey = progressKey(courseId, lineId, mode);
  const [restored] = useState(() => restoreSession(courseId, lineId, mode, sideParam, isEco ? { course: synthetic } : null));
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

  const [tutorOpen, setTutorOpen] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [ply, setPly] = useState(restored.progress?.ply ?? 0); // Anzahl gespielter Züge
  const [mistakes, setMistakes] = useState<number[]>(restored.progress?.mistakes ?? []);
  const [wrong, setWrong] = useState<{ san: string } | null>(null);
  const [showHint, setShowHint] = useState(false);
  const [done, setDone] = useState(restored.progress?.done ?? false);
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

  // Kurs beim Lernen oben im Schnellzugriff vormerken
  useEffect(() => {
    if (mode === 'learn' && item && !isEco) {
      useStore.getState().markCourseLearning(item.course.id);
    }
  }, [mode, item, isEco]);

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
    // ECO-Varianten sind flüchtig: kein Wiederholungsplan im Store.
    if (!isEco) {
      if (mode === 'learn' && !prev?.learned) st.lineLearned(item.course.id, item.line.id, unique);
      else st.lineReviewed(item.course.id, item.line.id, unique);
    }
    setResults((r) => [...r, { name: item.line.name, mistakes: unique.length }]);
    if (!unique.length) {
      playSound('success');
    } else playSound('notify');
    checkAchievements();
  }, [finished, parsed, done, item, mistakes, mode, isEco]);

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

  const backPath = isEco || courseId === 'all' ? '/openings' : `/openings/${courseId}`;

  useBoardShortcuts({
    onHint: () => {
      if (!done && mode !== 'learn' && userTurn && !finished && !showHint) triggerHint();
    },
    onRestart: () => {
      if (item) restart();
    },
    onTutor: () => {
      if (!item || (mode !== 'learn' && !done)) return;
      if (wideStudio) toggleTutor();
      else setTutorOpen((v) => !v);
    },
  });

  if (!item || !parsed) {
    return (
      <Page>
        <PageHeader title="Eröffnungstraining" back={backPath} />
        <div className="card">
          <EmptyState
            icon={isEco ? 'alert' : 'check'}
            title={isEco ? 'Variante nicht lesbar' : mode === 'learn' ? 'Alle Linien gelernt!' : 'Nichts zu wiederholen'}
            text={
              isEco
                ? 'Die Zugfolge dieser ECO-Variante ließ sich nicht auf dem Brett nachspielen.'
                : mode === 'learn'
                ? 'Du kennst jede Linie dieses Kurses. Wiederhole sie regelmäßig, damit sie sitzen.'
                : 'Lerne zuerst ein paar Linien – dann erscheinen sie hier zur Wiederholung.'
            }
            action={
              <Button variant="primary" onClick={() => navigate(backPath)}>
                Zurück
              </Button>
            }
          />
        </div>
      </Page>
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

  const startReviewNow = () => {
    if (isEco) {
      const params = new URLSearchParams(query);
      params.set('mode', 'review');
      params.set('side', side);
      params.set('r', String(Date.now()));
      writeProgress(progressKey(courseId, null, 'review'), null);
      navigate(`/openings-train?${params}`);
      return;
    }
    writeProgress(progressKey(item.course.id, item.line.id, 'review'), null);
    navigate(`/openings-train?course=${item.course.id}&mode=review&line=${item.line.id}&r=${Date.now()}`);
  };

  const playVsStockfish = () => {
    navigate('/play/coach?fen=' + encodeURIComponent(fen) + '&color=' + side + '&assist=1&tc=none');
  };

  return (
    <div className="page-studio">
      {/* Kompakte einzeilige Kopfzeile für Handy & Hochformat-iPad (< 1024 px) */}
      <header className="sa-mobile-topbar">
        <IconButton icon="left" size="sm" label="Zurück" onClick={() => back(backPath)} />
        <div className="sa-mobile-top-main">
          <span className="sa-mobile-top-title">{item.line.name}</span>
          <span className="badge sa-tnum">
            {completedUserPlies}/{userPlies.length}
          </span>
          {done && <span className={`badge ${uniqueMistakes ? 'is-warning' : 'is-success'}`}>{uniqueMistakes ? `${uniqueMistakes}×` : '✓'}</span>}
        </div>
        <div className="sa-mobile-top-actions">
          {tutorAllowed && <IconButton icon="sparkle" size="sm" label="KI-Tutor" onClick={() => setTutorOpen(true)} />}
          <IconButton icon="list" size="sm" label="Varianten und Züge" onClick={() => setDetailsOpen(true)} />
        </div>
      </header>

      <div
        className="desk"
        data-focus={deskFocus}
        data-tutor-collapsed={tutorCollapsed ? '' : undefined}
        data-panel-collapsed={panelCollapsed ? '' : undefined}
      >
        {/* Col 1: KI-Tutor oder Abruf-Schutz (einklappbar ab 1360 px) */}
        <div className="desk-tutor">
          {isBlindRecall ? (
            <div className="sa-tutor-paused">
              <div className="tutor-title">
                <div className="row gap-8">
                  <Icon name="bulb" size={16} />
                  <h3 className="sa-desk-title">KI-Tutor</h3>
                </div>
                <div className="row gap-4">
                  <span className="badge">Pausiert</span>
                  <IconButton icon="panelLeft" size="sm" label="Tutor einklappen" onClick={toggleTutor} />
                </div>
              </div>
              <div className="sa-tutor-paused-body">
                <div className="sa-tutor-paused-icon">
                  <Icon name="target" size={20} />
                </div>
                <p className="small muted sa-tutor-paused-text">
                  Dein Zug zählt — Der Tutor pausiert während des Abrufs, damit nichts verraten wird.
                </p>
                <Button size="sm" onClick={triggerHint} disabled={!userTurn || finished || showHint}>
                  <Icon name="bulb" size={14} /> Hinweis am Brett anzeigen
                </Button>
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
              onToggleFocus={() => setDeskFocus(deskFocus === 'chat' ? 'balanced' : 'chat')}
              onCollapse={toggleTutor}
              hasMove={ply > 0}
              positionLabel={positionLabel}
            />
          )}
        </div>

        {/* Col 2: Brett + segmentierter Zug-Fortschritt */}
        <div className="desk-stage">
          <div className="desk-stage-inner">
            <div className="sa-stage-topbar">
              <div className="row gap-8 sa-min-0">
                {wideStudio && tutorCollapsed && (
                  <IconButton icon="panelLeft" size="sm" label="KI-Tutor einblenden" onClick={toggleTutor} />
                )}
                {!wideStudio && tutorAllowed && (
                  <IconButton icon="sparkle" size="sm" label="KI-Tutor öffnen" onClick={() => setTutorOpen(true)} />
                )}
                <span className="small sa-semibold sa-ellipsis">{item.line.name}</span>
                {opening && <span className="tiny dim sa-ellipsis">· {opening}</span>}
              </div>
              <div className="row gap-8 sa-shrink-0">
                <span className="tiny muted sa-tnum">
                  {completedUserPlies} / {userPlies.length} Züge
                </span>
                <IconButton
                  icon="expand"
                  size="sm"
                  label={zenActive ? 'Fokusmodus beenden (Z)' : 'Fokusmodus (Z)'}
                  active={zenActive}
                  onClick={toggleZen}
                />
                {panelCollapsed && (
                  <IconButton icon="panelRight" size="sm" label="Steuerleiste einblenden" onClick={togglePanel} />
                )}
              </div>
            </div>

            <div aria-label="Fortschritt der Variante" className="sa-line-progress">
              <div className="sa-seg-bar">
                {userPlies.map((p) => {
                  const isCompleted = ply > p;
                  const isActive = !done && ply === p;
                  return <div key={p} className={`sa-seg-step ${isCompleted ? 'is-done' : isActive ? 'is-active' : ''}`} />;
                })}
              </div>
            </div>

            {/* Mobil: kompakte 1-Zeilen-Status/Kommentar-Zeile (antippbar für Volltext) */}
            {!done && wrong && (
              <div className="only-mobile sa-inline-bar is-warn">
                <span className="sa-semibold sa-ellipsis">{formatSan(wrong.san, notation)} weicht ab</span>
                <span className="tiny">Nochmal</span>
              </div>
            )}
            {commentNow && !(wrong && !done) && (
              <button type="button" className="only-mobile sa-inline-bar" onClick={() => setDetailsOpen(true)}>
                <span className="sa-ellipsis" style={{ textAlign: 'left' }}>
                  {commentNow.ply >= 0 && <b className="sa-text-main">{formatSan(moves[commentNow.ply].san, notation)}: </b>}
                  <span className="muted">{commentNow.text}</span>
                </span>
                <Icon name="right" size={14} />
              </button>
            )}

            <div className="sa-board-fit">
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

            {panelCollapsed && (
              <div className="sa-stage-quickbar">
                {done ? (
                  <>
                    {!isLast ? (
                      <Button variant="primary" size="sm" onClick={nextItem}>
                        Nächste Linie <Icon name="right" size={14} />
                      </Button>
                    ) : mode === 'learn' ? (
                      <Button variant="primary" size="sm" onClick={startReviewNow}>
                        <Icon name="repeat" size={14} /> Abrufen
                      </Button>
                    ) : null}
                    <Button size="sm" onClick={playVsStockfish}>
                      <Icon name="bot" size={14} /> Ausspielen
                    </Button>
                    <Button size="sm" onClick={restart}>
                      <Icon name="refresh" size={14} /> Wiederholen
                    </Button>
                  </>
                ) : (
                  <>
                    <Button size="sm" onClick={triggerHint} disabled={mode === 'learn' || !userTurn || finished || showHint}>
                      <Icon name="bulb" size={14} /> Tipp
                    </Button>
                    <Button size="sm" onClick={restart}>
                      <Icon name="refresh" size={14} /> Neustart
                    </Button>
                  </>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Col 3: Studio-Steuerung, Kommentar, Zugtabelle & Aktionen (Desktop / iPad-Querformat, einklappbar) */}
        <div className="desk-moves">
          <div className="side-heading">
            <div className="col sa-min-0">
              <h3 className="sa-desk-title">Eröffnungstraining</h3>
              <span className="tiny muted sa-ellipsis">
                {item.course.name}
                {queue.length > 1 ? ` · ${qi + 1}/${queue.length}` : ''}
              </span>
            </div>
            <div className="row gap-4 sa-shrink-0">
              <IconButton icon="x" size="sm" label="Zur Übersicht" onClick={() => navigate(backPath)} />
              <IconButton
                className="sa-desk-focus-btn"
                icon="expand"
                size="sm"
                label={deskFocus === 'moves' ? 'Zugliste verkleinern' : 'Zugliste vergrößern'}
                active={deskFocus === 'moves'}
                onClick={() => setDeskFocus(deskFocus === 'moves' ? 'balanced' : 'moves')}
              />
              <IconButton icon="panelRight" size="sm" label="Steuerleiste einklappen" onClick={togglePanel} />
            </div>
          </div>

          {/* Flush Control Strip: Varianten-Auswahl + Seiten-Umschalter */}
          <div className="sa-desk-strip">
            <div className="spread gap-8">
              <span className="row gap-4">
                <span className={`badge ${mode === 'learn' ? 'is-info' : 'is-warning'}`}>
                  {mode === 'learn' ? 'Lernen' : 'Abruf'}
                </span>
                {isEco && <span className="badge num" title="Theorievariante aus der ECO-Datenbank">{item.course.eco || 'ECO'}</span>}
              </span>
              <Seg<'white' | 'black'>
                label="Seite"
                value={side}
                options={[
                  { value: 'white', label: 'Weiß' },
                  { value: 'black', label: 'Schwarz' },
                ]}
                onChange={handleFlipSide}
              />
            </div>
            <label className="col gap-4">
              <span className="tiny dim">Variante</span>
              <select className="input sa-select-sm" value={item.line.id} onChange={(e) => handleSelectLine(e.target.value)}>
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
            <div className="fade-in desk-note sa-desk-banner is-warning">
              <div className="small sa-semibold sa-mb-4">{formatSan(wrong.san, notation)} weicht ab</div>
              <p className="tiny muted sa-no-margin">
                {mode === 'review'
                  ? 'Legal, aber die gewählte Variante geht anders weiter. Versuche es noch einmal — oder nutze die Glühbirne für einen Hinweis.'
                  : 'Folge dem markierten Zug auf dem Brett.'}
              </p>
            </div>
          )}

          {!done && !wrong && (
            <div className="sa-desk-status">
              {userTurn ? (
                <>
                  <Icon name="target" size={14} className="sa-text-accent sa-shrink-0" />
                  <span className="tiny muted">
                    {mode === 'learn'
                      ? 'Spiele den markierten Zug und lies die Erklärung.'
                      : 'Spiele den nächsten Zug aus dem Gedächtnis.'}
                  </span>
                </>
              ) : (
                <>
                  <Spinner size="sm" />
                  <span className="tiny muted">Gegner zieht …</span>
                </>
              )}
            </div>
          )}

          {done && (
            <div className={`fade-in desk-note sa-desk-banner ${uniqueMistakes ? 'is-warning' : 'is-success'}`}>
              <div className="row gap-6 sa-mb-4">
                <Icon name={uniqueMistakes ? 'info' : 'check'} size={15} className={uniqueMistakes ? 'sa-text-warn' : 'sa-text-ok'} />
                <span className="small sa-semibold">
                  {uniqueMistakes
                    ? `Linie beendet · ${uniqueMistakes} ${uniqueMistakes === 1 ? 'Hinweis/Fehler' : 'Hinweise/Fehler'}`
                    : mode === 'learn'
                      ? 'Linie gelernt'
                      : 'Fehlerfrei abgerufen'}
                </span>
              </div>
              <p className="tiny muted sa-no-margin">
                {uniqueMistakes
                  ? 'Diese Variante kommt bald wieder dran. Du kannst jetzt auch direkt gegen Stockfish weiterspielen.'
                  : 'Der nächste Wiederholungstermin wurde nach hinten verschoben.'}
              </p>
            </div>
          )}

          {/* Flush Kommentar / Anleitung (im Lernmodus oder nach Abschluss) */}
          {commentNow && (
            <div key={commentNow.ply} className="fade-in desk-note sa-desk-comment">
              {commentNow.ply >= 0 && (
                <b className="sa-text-main">{formatSan(moves[commentNow.ply].san, notation)}: </b>
              )}
              {commentNow.text}
            </div>
          )}

          {/* Flush 2-Spalten Zugtabelle */}
          <div className="desk-scroll">
            <div className="moves sa-moves-flush">
              <div className="moves-grid">
                <div className="num tiny dim moves-head">Nr.</div>
                <div className="tiny dim moves-head">Weiß</div>
                <div className="tiny dim moves-head">Schwarz</div>
                {Array.from({ length: Math.ceil(playedMoves.length / 2) }, (_, i) => (
                  <div key={i} className="sa-contents">
                    <div className="num">{i + 1}.</div>
                    {[0, 1].map((k) => {
                      const idx = i * 2 + k;
                      if (idx >= playedMoves.length) return <div key={k} />;
                      const isLatest = idx === playedMoves.length - 1;
                      const hadMistake = mistakes.includes(idx);
                      return (
                        <div key={k} className={`mv sa-mv-static ${isLatest ? 'active' : ''} ${hadMistake ? 'sa-text-warn' : ''}`}>
                          {formatSan(playedMoves[idx].san, notation)}
                        </div>
                      );
                    })}
                  </div>
                ))}
              </div>
              {!playedMoves.length && (
                <div className="small dim sa-pad-14">
                  {side === 'white' ? 'Du beginnst.' : 'Gegner beginnt …'}
                </div>
              )}
            </div>
          </div>

          {results.length > 1 && done && isLast && (
            <div className="desk-note sa-desk-session">
              <div className="tiny dim sa-semibold sa-mb-6">Sitzung</div>
              {results.map((r, i) => (
                <div key={i} className="spread tiny sa-session-line">
                  <span>{r.name}</span>
                  <span className={r.mistakes ? 'down' : 'up'}>{r.mistakes ? `${r.mistakes} Fehler` : 'Fehlerfrei'}</span>
                </div>
              ))}
            </div>
          )}

          {/* Flush Aktionen: feste Fußleiste */}
          <div className="desk-footer desk-actions">
            {done && (
              <Button variant="primary" block onClick={playVsStockfish}>
                <Icon name="bot" size={15} /> Gegen Stockfish weiterspielen
              </Button>
            )}

            {done && !isLast && (
              <Button block onClick={nextItem}>
                Nächste Linie <Icon name="right" size={15} />
              </Button>
            )}

            {done && isLast && mode === 'learn' && (
              <Button block onClick={startReviewNow}>
                <Icon name="repeat" size={14} /> Gleich abrufen
              </Button>
            )}

            <div className="row gap-8">
              <Button
                className="grow"
                onClick={triggerHint}
                disabled={done || mode === 'learn' || !userTurn || finished || showHint}
                title="Hinweis am Brett anzeigen"
              >
                <Icon name="bulb" size={15} /> Hinweis
              </Button>
              <Button className="grow" onClick={restart} title="Linie von vorne beginnen">
                <Icon name="refresh" size={15} /> Wiederholen
              </Button>
            </div>

            {tutorAllowed && (
              <Button className="only-narrow" block onClick={() => setTutorOpen(true)}>
                <Icon name="sparkle" size={15} /> KI-Tutor
              </Button>
            )}
          </div>
        </div>
      </div>

      {/* Kompakte feste Aktionsleiste unten für Handy & Hochformat-iPad (< 1024 px): kein Scrollen */}
      <div className="sa-mobile-dock" role="toolbar" aria-label="Eröffnungstraining-Steuerung">
        {!done ? (
          <>
            <div className="sa-dock-group">
              <button
                type="button"
                className="sa-dock-btn"
                onClick={triggerHint}
                disabled={mode === 'learn' || !userTurn || finished || showHint}
                aria-label="Hinweis"
                title="Hinweis"
              >
                <Icon name="bulb" size={20} />
                <span className="sa-dock-label">Hinweis</span>
              </button>
              <button
                type="button"
                className="sa-dock-btn"
                onClick={restart}
                aria-label="Linie wiederholen"
                title="Wiederholen"
              >
                <Icon name="refresh" size={20} />
                <span className="sa-dock-label">Neustart</span>
              </button>
            </div>
            <div className="sa-dock-group">
              {tutorAllowed && (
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
              )}
              <button
                type="button"
                className="sa-dock-btn"
                onClick={() => setDetailsOpen(true)}
                aria-label="Varianten und Erklärung"
                title="Varianten und Erklärung"
              >
                <Icon name="list" size={20} />
                <span className="sa-dock-label">Varianten</span>
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="sa-dock-group">
              <button
                type="button"
                className="sa-dock-btn"
                onClick={restart}
                aria-label="Wiederholen"
                title="Wiederholen"
              >
                <Icon name="refresh" size={20} />
                <span className="sa-dock-label">Neustart</span>
              </button>
              <button
                type="button"
                className="sa-dock-btn"
                onClick={playVsStockfish}
                aria-label="Gegen Stockfish ausspielen"
                title="Gegen Stockfish"
              >
                <Icon name="bot" size={20} />
                <span className="sa-dock-label">Bot</span>
              </button>
              {tutorAllowed && (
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
              )}
            </div>
            {!isLast ? (
              <button type="button" className="sa-dock-btn is-primary" onClick={nextItem} aria-label="Nächste Linie">
                <span>Weiter</span>
                <Icon name="right" size={18} />
              </button>
            ) : mode === 'learn' ? (
              <button type="button" className="sa-dock-btn is-primary" onClick={startReviewNow} aria-label="Gleich abrufen">
                <Icon name="repeat" size={18} />
                <span>Abrufen</span>
              </button>
            ) : (
              <button type="button" className="sa-dock-btn is-primary" onClick={playVsStockfish} aria-label="Weiterspielen">
                <Icon name="bot" size={18} />
                <span>Ausspielen</span>
              </button>
            )}
          </>
        )}
      </div>

      {/* Zusatzfenster für Varianten, Kommentar & Zugtabelle (Handy/Tablet) */}
      <Dialog open={detailsOpen} onClose={() => setDetailsOpen(false)} title={item.course.name}>
        <div className="col gap-12">
          <div className="spread gap-8">
            <span className={`badge ${mode === 'learn' ? 'is-info' : 'is-warning'}`}>
              {mode === 'learn' ? 'Lernen' : 'Abruf'}
            </span>
            <Seg<'white' | 'black'>
              label="Seite"
              value={side}
              options={[
                { value: 'white', label: 'Weiß' },
                { value: 'black', label: 'Schwarz' },
              ]}
              onChange={(s) => {
                handleFlipSide(s);
                setDetailsOpen(false);
              }}
            />
          </div>
          <label className="col gap-4">
            <span className="tiny dim">Variante</span>
            <select
              className="input sa-select-sm"
              value={item.line.id}
              onChange={(e) => {
                handleSelectLine(e.target.value);
                setDetailsOpen(false);
              }}
            >
              {item.course.lines.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
          </label>
          {commentNow && (
            <div className="comment-box">
              {commentNow.ply >= 0 && <b>{formatSan(moves[commentNow.ply].san, notation)}: </b>}
              {commentNow.text}
            </div>
          )}
          {playedMoves.length > 0 && (
            <div className="moves">
              <div className="moves-grid">
                <div className="num tiny dim moves-head">Nr.</div>
                <div className="tiny dim moves-head">Weiß</div>
                <div className="tiny dim moves-head">Schwarz</div>
                {Array.from({ length: Math.ceil(playedMoves.length / 2) }, (_, i) => (
                  <div key={i} className="sa-contents">
                    <div className="num">{i + 1}.</div>
                    {[0, 1].map((k) => {
                      const idx = i * 2 + k;
                      if (idx >= playedMoves.length) return <div key={k} />;
                      return (
                        <div key={k} className={`mv sa-mv-static ${idx === playedMoves.length - 1 ? 'active' : ''}`}>
                          {formatSan(playedMoves[idx].san, notation)}
                        </div>
                      );
                    })}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </Dialog>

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
