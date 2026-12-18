import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import type { Key } from '@lichess-org/chessground/types';
import Board from '../components/Board';
import MoveStrip from '../components/MoveStrip';
import TutorDrawer from '../components/TutorDrawer';
import { usePuzzle } from '../components/usePuzzle';
import {
  Button,
  Dialog,
  EmptyState,
  Icon,
  IconButton,
  Page,
  PageHeader,
  Seg,
  Switch,
  back,
  navigate,
  useRoute,
  type IconName,
} from '../design/react/index.ts';
import { dailyPuzzle, pickPuzzle } from '../lib/puzzles';
import { useStore } from '../lib/store';
import { THEMES, themeName } from '../lib/themes';
import type { Puzzle } from '../lib/types';
import { checkAchievements } from '../lib/achievements';
import { useIsMobile } from '../lib/useMedia';
import { useBoardLayout, useBoardShortcuts, useIsWideStudio } from '../lib/useBoardLayout';
import { reportPuzzleToLichess, useLichess, useLichessReady } from '../lib/lichess';
import { playUci, turnColor } from '../lib/chess';
import { moveSound } from '../lib/sound';

interface SessionEntry {
  id: string;
  /** Die Aufgabe selbst – für den Rückblick auf frühere Aufgaben der Sitzung */
  puzzle: Puzzle;
  win: boolean;
  rating: number;
  diff: number;
}

const DIFFICULTY_LABEL: Record<number, string> = {
  [-1]: 'Leichter (−220)',
  0: 'Normal',
  1: 'Schwerer (+220)',
};

const QUICK_MODES = [
  { key: 'rated', label: 'Standard', to: '/puzzles/train' },
  { key: 'daily', label: 'Tagesaufgabe', to: '/puzzles/train?mode=daily' },
  { key: 'mistakes', label: 'Partiefehler', to: '/mistakes' },
  { key: 'storm', label: 'Sturm', to: '/storm' },
  { key: 'coordinates', label: 'Koordinaten', to: '/coordinates' },
] as const;

export default function PuzzleTrainer() {
  const { query } = useRoute();
  const mode = query.get('mode') ?? 'rated';
  const theme = query.get('theme') ?? undefined;
  const opening = query.get('opening') ?? undefined;
  const openingName = query.get('name') ?? undefined;
  const rating = useStore((s) => s.puzzleRating);
  const settings = useStore((s) => s.settings);
  const retry = useStore((s) => s.retry);
  const mobile = useIsMobile();
  const wideStudio = useIsWideStudio();
  const { deskFocus, setDeskFocus, tutorCollapsed, toggleTutor, panelCollapsed, togglePanel, zenActive, toggleZen } = useBoardLayout();

  const [tutorOpen, setTutorOpen] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const [puzzle, setPuzzle] = useState<Puzzle | null>(null);
  const [session, setSession] = useState<SessionEntry[]>([]);
  /** Rückblick: Index der angesehenen früheren Aufgabe (null = aktuelle Aufgabe) und gezeigter Halbzug */
  const [reviewAt, setReviewAt] = useState<number | null>(null);
  const [reviewPly, setReviewPly] = useState(1);
  const [result, setResult] = useState<{ win: boolean; diff: number } | null>(null);
  const [loading, setLoading] = useState(true);
  const [empty, setEmpty] = useState(false);
  /** Ergebnis der Lichess-Wertung für die aktuelle Aufgabe (null = nicht gemeldet) */
  const [lichessRes, setLichessRes] = useState<{ diff: number | null; pending: boolean; error?: string } | null>(null);
  const lichessReady = useLichessReady();
  const lichessPuzzle = useLichess((s) => s.account?.perfs.puzzle);
  // Wiederholungen nicht melden: Lichess wertet jede Aufgabe ohnehin nur beim ersten Versuch
  const lichessOn = lichessReady && settings.lichessPuzzles !== false && mode !== 'retry';
  const puzzleRef = useRef<Puzzle | null>(null);

  const rated = mode === 'rated' || mode === 'theme' || mode === 'opening';

  const fetchPuzzle = useCallback(async (): Promise<Puzzle | null> => {
    const s = useStore.getState();
    if (mode === 'daily') return dailyPuzzle(s.puzzleRating.r);
    if (mode === 'retry') {
      const cur = puzzleRef.current?.id;
      return s.retry.find((r) => r.id !== cur) ?? s.retry[0] ?? null;
    }
    const offset = s.settings.puzzleDifficulty * 220;
    return pickPuzzle({ rating: s.puzzleRating.r + offset, theme, opening, exclude: new Set(s.seen) });
  }, [mode, theme, opening]);

  const loadNext = useCallback(async () => {
    setReviewAt(null);
    setLoading(true);
    setResult(null);
    setLichessRes(null);
    setTutorOpen(false);
    setInfoOpen(false);
    const p = await fetchPuzzle();
    const next = p ? { ...p } : null;
    puzzleRef.current = next;
    setEmpty(!next);
    setPuzzle(next);
    setLoading(false);
  }, [fetchPuzzle]);

  useEffect(() => {
    let cancelled = false;
    void fetchPuzzle().then((p) => {
      if (cancelled) return;
      const next = p ? { ...p } : null;
      puzzleRef.current = next;
      setSession([]);
      setReviewAt(null);
      setResult(null);
      setLichessRes(null);
      setTutorOpen(false);
      setInfoOpen(false);
      setEmpty(!next);
      setPuzzle(next);
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [fetchPuzzle]);

  const onResult = useCallback(
    (win: boolean, usedHint: boolean) => {
      if (!puzzle) return;
      const st = useStore.getState();
      const res = st.recordPuzzle(puzzle, win && !usedHint, rated && !(win && usedHint));
      if (mode === 'retry' && win) st.removeRetry(puzzle.id);
      const diff = res.after - res.before;
      setResult({ win, diff });
      setSession((s) => [...s, { id: puzzle.id, puzzle, win, rating: puzzle.rating, diff }]);
      checkAchievements();
      if (lichessOn) {
        // Tipp oder Lösung zeigen zählt bei Lichess ehrlich als nicht gelöst
        const id = puzzle.id;
        setLichessRes({ diff: null, pending: true });
        reportPuzzleToLichess(id, win && !usedHint)
          .then((r) => puzzleRef.current?.id === id && setLichessRes({ diff: r.diff, pending: false }))
          .catch((e: Error) => puzzleRef.current?.id === id && setLichessRes({ diff: null, pending: false, error: e.message }));
      }
    },
    [puzzle, rated, mode, lichessOn],
  );

  const pz = usePuzzle(puzzle, { onResult });
  const { status: pzStatus, navigate: pzNavigate } = pz;

  // ---------- Rückblick auf frühere Aufgaben (die aktuelle Aufgabe läuft unverändert weiter) ----------
  const reviewEntry = reviewAt !== null ? (session[reviewAt] ?? null) : null;
  const reviewHist = useMemo(() => {
    if (!reviewEntry) return null;
    const c = new Chess(reviewEntry.puzzle.fen);
    const h: { fen: string; lastMove: Key[] | null; san: string; check: boolean }[] = [{ fen: c.fen(), lastMove: null, san: '', check: c.inCheck() }];
    for (const u of reviewEntry.puzzle.moves) {
      const m = playUci(c, u);
      if (!m) break;
      h.push({ fen: c.fen(), lastMove: [m.from as Key, m.to as Key], san: m.san, check: c.inCheck() });
    }
    return h;
  }, [reviewEntry]);
  const reviewColor = reviewEntry ? (turnColor(reviewEntry.puzzle.fen) === 'white' ? 'black' : 'white') : 'white';
  /** Die aktuelle Aufgabe steht schon in der Sitzung, sobald sie gewertet ist */
  const currentInSession = result !== null && session[session.length - 1]?.id === puzzle?.id;
  const prevIdx = session.length - 1 - (currentInSession ? 1 : 0);
  const openReview = useCallback((idx: number) => {
    setReviewAt(idx);
    setReviewPly(1);
    setInfoOpen(false);
  }, []);
  const closeReview = useCallback(() => setReviewAt(null), []);
  const reviewGo = useCallback(
    (dir: 'prev' | 'next' | 'first' | 'last' | number) => {
      if (!reviewHist) return;
      const max = reviewHist.length - 1;
      setReviewPly((p) => {
        const n = typeof dir === 'number' ? dir : dir === 'prev' ? p - 1 : dir === 'next' ? p + 1 : dir === 'first' ? 0 : max;
        const idx = Math.max(0, Math.min(max, n));
        if (idx > p && reviewHist[idx]?.san) moveSound(reviewHist[idx].san);
        return idx;
      });
    },
    [reviewHist],
  );
  const reviewing = !!reviewEntry && !!reviewHist;
  const navAny = reviewing ? reviewGo : pzNavigate;

  useEffect(() => {
    if (pzStatus === 'solved' && !pz.failed && settings.autoNext) {
      const t = setTimeout(() => void loadNext(), 900);
      return () => clearTimeout(t);
    }
  }, [pzStatus, pz.failed, settings.autoNext, loadNext]);

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return;
      if (reviewing && e.key === 'Escape') closeReview();
      else if ((e.key === 'Enter' || e.key === ' ') && pzStatus === 'solved' && !reviewing) {
        e.preventDefault();
        void loadNext();
      } else if (e.key === 'ArrowLeft') navAny('prev');
      else if (e.key === 'ArrowRight') navAny('next');
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [pzStatus, navAny, loadNext, reviewing, closeReview]);

  const modeLabel = useMemo(() => {
    if (mode === 'daily') return 'Tagesaufgabe';
    if (mode === 'retry') return 'Wiederholung';
    if (theme) return themeName(theme);
    if (opening) return openingName ?? 'Eröffnungs-Aufgaben';
    return 'Standard · Gewertet';
  }, [mode, theme, opening, openingName]);

  const done = pz.status === 'solved';
  const tutorUnlocked = !loading && !!puzzle && (pz.status === 'solved' || pz.status === 'viewing' || pz.failed);
  const sideLabel = pz.userColor === 'white' ? 'Weiß' : 'Schwarz';
  const streakNow = (() => {
    let n = 0;
    for (let i = session.length - 1; i >= 0 && session[i].win; i--) n++;
    return n;
  })();

  const tutorOpening = useMemo(() => {
    if (!puzzle?.themes?.length) return undefined;
    const names = puzzle.themes
      .filter((t) => !['short', 'long', 'veryLong', 'oneMove'].includes(t))
      .slice(0, 2)
      .map((t) => THEMES[t]?.name ?? t);
    return names.length ? names.join(' · ') : puzzle.themes.slice(0, 2).join(' · ');
  }, [puzzle]);

  const puzzleThemes = useMemo(
    () => (puzzle ? puzzle.themes.filter((t) => THEMES[t] && !['short', 'long', 'veryLong', 'oneMove'].includes(t)) : []),
    [puzzle],
  );

  const canHint = pz.status === 'playing' || pz.status === 'wrong';
  const canSolve = pz.status !== 'intro' && pz.status !== 'viewing';

  useBoardShortcuts({
    onHint: () => {
      if (!empty && canHint) pz.hint();
    },
    onSolution: () => {
      if (!empty && canSolve) pz.showSolution();
    },
    onTutor: () => {
      if (empty || !tutorUnlocked) return;
      if (wideStudio) toggleTutor();
      else setTutorOpen((v) => !v);
    },
  });

  if (empty && !loading) {
    return (
      <Page>
        <PageHeader title="Taktiktraining" back="/puzzles" />
        <div className="card">
          <EmptyState
            icon="check"
            title={mode === 'retry' ? 'Keine Fehler mehr offen' : 'Keine passenden Aufgaben gefunden'}
            text={mode === 'retry' ? 'Alle verpatzten Aufgaben sind nachgeholt.' : 'Probiere ein anderes Motiv oder einen anderen Modus.'}
            action={
              <Button variant="primary" onClick={() => navigate('/puzzles')}>
                Zurück zur Übersicht
              </Button>
            }
          />
        </div>
      </Page>
    );
  }

  const statusInfo: { tone: 'muted' | 'accent' | 'bad' | 'warn' | 'good'; icon: IconName; title: string; text: string } =
    loading || pz.status === 'intro'
      ? { tone: 'muted', icon: 'clock', title: 'Aufgabe wird geladen', text: 'Achte auf den letzten Zug des Gegners.' }
      : pz.status === 'playing'
        ? { tone: 'accent', icon: 'target', title: `${sideLabel} am Zug`, text: `Finde den besten Zug für ${sideLabel}.` }
        : pz.status === 'wrong'
          ? { tone: 'bad', icon: 'x', title: 'Nicht der beste Zug', text: 'Versuch eine andere Fortsetzung oder zeige die Lösung.' }
          : pz.status === 'viewing'
            ? { tone: 'warn', icon: 'eye', title: 'Lösung wird gezeigt', text: 'Verfolge die Zugfolge am Brett.' }
            : {
                tone: pz.failed ? 'warn' : 'good',
                icon: pz.failed ? 'info' : 'check',
                title: pz.failed ? 'Aufgabe aufgedeckt' : 'Gelöst',
                text: pz.failed
                  ? 'Die Stellung landet in deiner Wiederholungs-Queue.'
                  : streakNow >= 3
                    ? `${streakNow} Aufgaben in Folge gelöst.`
                    : 'Bereit für die nächste Stellung.',
              };

  const toneClass =
    statusInfo.tone === 'good'
      ? 'sa-text-ok'
      : statusInfo.tone === 'bad'
        ? 'sa-text-danger'
        : statusInfo.tone === 'warn'
          ? 'sa-text-warn'
          : statusInfo.tone === 'accent'
            ? 'sa-text-main'
            : 'muted';

  const difficultyText = rated ? (DIFFICULTY_LABEL[settings.puzzleDifficulty] ?? 'Normal') : 'Ungewertet';
  const analysisUrl = puzzle
    ? tutorUnlocked
      ? `/analysis?fen=${encodeURIComponent(puzzle.fen)}&moves=${puzzle.moves.join(',')}`
      : `/analysis?fen=${encodeURIComponent(pz.fen)}`
    : '/analysis';
  // Neue Partie ab der aktuellen Stellung (r = eindeutige Kennung, damit keine alte Partie fortgesetzt wird)
  // Nach einem Matt (oder Patt) gibt es nichts mehr auszuspielen
  const canPlayOut = (() => {
    if (!puzzle) return false;
    try {
      return !new Chess(pz.liveFen).isGameOver();
    } catch {
      return false; // Platzhalter-Stellung, solange die Aufgabe lädt
    }
  })();
  const playOut = () =>
    navigate(`/play/coach?fen=${encodeURIComponent(pz.liveFen)}&color=${pz.userColor}&assist=1&tc=none&r=${Date.now().toString(36)}`);
  const lastIndex = pz.history.length - 1;
  const sessionSep = rated || (lichessReady && mode !== 'retry');

  const reviewBar = reviewing ? (
    <div className="return-line sa-review-line">
      <div className="row gap-8 sa-min-0">
        <Icon name="prev" size={15} className="muted sa-shrink-0" />
        <span className="small sa-semibold sa-ellipsis">
          <span className="only-desktop">Rückblick · </span>Aufgabe {reviewAt! + 1}
          <span className="muted">/{session.length}</span>
        </span>
        <span className={`badge sa-tnum sa-shrink-0 ${reviewEntry!.win ? 'is-success' : 'is-danger'}`}>
          {reviewEntry!.win ? 'Gelöst' : 'Verpatzt'} · {reviewEntry!.rating}
        </span>
      </div>
      <div className="row gap-4 sa-shrink-0">
        <IconButton icon="left" size="sm" label="Frühere Aufgabe" disabled={reviewAt! <= 0} onClick={() => openReview(reviewAt! - 1)} />
        <IconButton icon="right" size="sm" label="Spätere Aufgabe" disabled={reviewAt! >= session.length - 1} onClick={() => openReview(reviewAt! + 1)} />
        <Button size="sm" variant="primary" className="only-desktop" onClick={closeReview}>
          Zur aktuellen
        </Button>
      </div>
    </div>
  ) : null;
  const reviewUrl = reviewEntry ? `/analysis?fen=${encodeURIComponent(reviewEntry.puzzle.fen)}&moves=${reviewEntry.puzzle.moves.join(',')}` : '';
  const shownIdx = reviewing ? reviewPly : pz.shownIndex;
  const lastIdx = reviewing ? reviewHist!.length - 1 : lastIndex;

  const prefsContent = (
    <div className="col gap-12">
      <div className="row wrap gap-6">
        {QUICK_MODES.map((m) => {
          const active = (m.key === 'rated' && mode === 'rated' && !theme && !opening) || (m.key === 'daily' && mode === 'daily');
          return (
            <Button
              key={m.key}
              size="sm"
              variant={active ? 'primary' : 'ghost'}
              onClick={() => {
                setInfoOpen(false);
                navigate(m.to);
              }}
            >
              {m.label}
            </Button>
          );
        })}
      </div>

      {rated && (
        <div className="col gap-10">
          <div className="spread wrap gap-8">
            <span className="tiny muted">Schwierigkeit</span>
            <Seg<'-1' | '0' | '1'>
              label="Schwierigkeit"
              value={String(settings.puzzleDifficulty) as '-1' | '0' | '1'}
              options={[
                { value: '-1', label: 'Leichter' },
                { value: '0', label: 'Normal' },
                { value: '1', label: 'Schwerer' },
              ]}
              onChange={(v) => useStore.getState().setSettings({ puzzleDifficulty: Number(v) as -1 | 0 | 1 })}
            />
          </div>
          <div className="spread">
            <span className="tiny muted">Automatisch weiter</span>
            <Switch
              checked={settings.autoNext}
              label="Automatisch weiter"
              onChange={(v) => useStore.getState().setSettings({ autoNext: v })}
            />
          </div>
        </div>
      )}

      {lichessReady && mode !== 'retry' && (
        <div className={`spread ${rated ? 'sa-desk-sep' : ''}`}>
          <div className="col">
            <span className="tiny muted">Auf Lichess werten</span>
            <span className="tiny dim sa-tnum">
              Lichess-Aufgabenwertung {lichessPuzzle ? `${lichessPuzzle.rating}${lichessPuzzle.prov ? '?' : ''}` : 'noch keine'}
            </span>
          </div>
          <Switch
            checked={settings.lichessPuzzles !== false}
            label="Auf Lichess werten"
            onChange={(v) => useStore.getState().setSettings({ lichessPuzzles: v })}
          />
        </div>
      )}

      {tutorUnlocked && puzzle && (
        <div className="col gap-8 sa-desk-sep">
          <div className="spread tiny muted">
            <span>Aufgabe #{puzzle.id}</span>
            <span className="sa-tnum">
              Wertung <b className="sa-text-main">{puzzle.rating}</b>
            </span>
          </div>
          {puzzleThemes.length > 0 && (
            <div className="tag-list">
              {puzzleThemes.map((t) => (
                <button
                  key={t}
                  type="button"
                  className="chip"
                  onClick={() => {
                    setInfoOpen(false);
                    navigate(`/puzzles/train?mode=theme&theme=${t}`);
                  }}
                >
                  {THEMES[t].name}
                </button>
              ))}
            </div>
          )}
          <div className="row wrap gap-8">
            <Button
              size="sm"
              onClick={() => {
                setInfoOpen(false);
                navigate(analysisUrl);
              }}
            >
              <Icon name="chart" size={14} /> Analysebrett
            </Button>
            {done && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setInfoOpen(false);
                  navigate(`/play/coach?fen=${encodeURIComponent(pz.liveFen)}&color=${pz.userColor}&assist=1&tc=none`);
                }}
              >
                <Icon name="bot" size={14} /> Ausspielen
              </Button>
            )}
            <a className="tiny muted sa-inline-link" href={`https://lichess.org/training/${puzzle.id}`} target="_blank" rel="noreferrer">
              <Icon name="link" size={12} /> Lichess
            </a>
          </div>
        </div>
      )}

      {session.length > 0 && (
        <div className={`col gap-8 ${sessionSep ? 'sa-desk-sep' : ''}`}>
          <div className="spread tiny">
            <span className="muted">Diese Sitzung</span>
            <span className="sa-tnum">
              <b className="up">{session.filter((s) => s.win).length}</b> / {session.length}
            </span>
          </div>
          <div className="row wrap gap-4">
            {session.map((s, i) => (
              <button
                type="button"
                key={`${s.id}-${i}`}
                title={`Aufgabe ${s.rating} (${s.diff >= 0 ? '+' : ''}${s.diff}) – ansehen`}
                aria-label={`Aufgabe ${i + 1} ansehen (${s.win ? 'gelöst' : 'nicht gelöst'})`}
                className={`sa-session-dot ${s.win ? 'is-win' : 'is-loss'} ${reviewAt === i ? 'is-current' : ''}`}
                onClick={() => openReview(i)}
              >
                <Icon name={s.win ? 'check' : 'x'} size={12} />
              </button>
            ))}
          </div>
        </div>
      )}

      {mode === 'retry' && <div className="tiny dim">Noch {retry.length} Aufgaben in der Wiederholungs-Queue.</div>}
    </div>
  );

  return (
    <div className="page-studio">
      {/* Kompakte einzeilige Kopfzeile für Handy & Hochformat-iPad (< 1024 px) */}
      <header className="sa-mobile-topbar">
        <IconButton icon="left" size="sm" label="Zurück" onClick={() => back('/puzzles')} />
        <div className="sa-mobile-top-main">
          <span
            aria-label={`${sideLabel} am Zug`}
            title={`${sideLabel} am Zug`}
            className={`sa-turn-dot ${pz.userColor === 'white' ? 'is-white' : 'is-black'}`}
          />
          <span className="sa-mobile-top-title sa-tnum">{Math.round(rating.r)}</span>
          {result && rated && (
            <span className={`badge sa-tnum ${result.diff >= 0 ? 'is-success' : 'is-danger'}`}>
              {result.diff >= 0 ? '+' : ''}
              {result.diff}
            </span>
          )}
          {pz.status === 'wrong' && <span className="badge is-danger">Falsch</span>}
          {pz.status === 'viewing' && <span className="badge is-warning">Lösung</span>}
          {done && !result && <span className="badge is-success">Gelöst</span>}
          {streakNow >= 2 && (
            <span className="badge is-warning sa-tnum" title={`${streakNow} Aufgaben in Folge gelöst`}>
              <Icon name="flame" size={12} /> {streakNow}
            </span>
          )}
          {lichessOn && lichessRes && (
            <span
              className={`badge sa-tnum ${
                lichessRes.error
                  ? 'is-danger'
                  : lichessRes.pending
                    ? ''
                    : (lichessRes.diff ?? 0) >= 0
                      ? 'is-success'
                      : 'is-danger'
              }`}
              title={
                lichessRes.error
                  ? `Lichess: ${lichessRes.error}`
                  : lichessRes.pending
                    ? 'Wird an Lichess gemeldet …'
                    : 'Auf Lichess gewertet'
              }
            >
              <Icon name="globe" size={11} />{' '}
              {lichessRes.pending
                ? '…'
                : lichessRes.error
                  ? '!'
                  : lichessRes.diff !== null
                    ? `${lichessRes.diff >= 0 ? '+' : ''}${lichessRes.diff}`
                    : 'OK'}
            </span>
          )}
        </div>
        <div className="sa-mobile-top-actions">
          {prevIdx >= 0 && !reviewing && (
            <IconButton icon="prev" size="sm" label="Vorherige Aufgabe ansehen" onClick={() => openReview(prevIdx)} />
          )}
          {tutorUnlocked && (
            <IconButton icon="sparkle" size="sm" label="KI-Tutor" onClick={() => setTutorOpen(true)} />
          )}
          <IconButton icon="more" size="sm" label="Optionen und Sitzung" onClick={() => setInfoOpen(true)} />
        </div>
      </header>

      <div
        className="desk"
        data-focus={deskFocus}
        data-tutor-collapsed={tutorCollapsed ? '' : undefined}
        data-panel-collapsed={panelCollapsed ? '' : undefined}
      >
        {/* Spalte 1: KI-Tutor (einklappbar ab 1360 px) */}
        <div className="desk-tutor">
          {tutorUnlocked ? (
            <TutorDrawer
              mode="docked"
              open={true}
              onClose={() => {}}
              fen={pz.fen}
              lines={[]}
              opening={tutorOpening}
              sessionKey={`puzzle-${puzzle?.id ?? 'none'}`}
              focused={deskFocus === 'chat'}
              onToggleFocus={() => setDeskFocus(deskFocus === 'chat' ? 'balanced' : 'chat')}
              onCollapse={toggleTutor}
              hasMove={true}
              positionLabel={puzzle ? `Aufgabe ${puzzle.rating}` : 'Taktik'}
            />
          ) : (
            <div className="sa-tutor-paused">
              <div className="tutor-title">
                <div className="row gap-8 sa-min-0">
                  <Icon name="bulb" size={16} className="muted" />
                  <h3 className="sa-desk-title">KI-Tutor</h3>
                </div>
                <div className="row gap-4">
                  <IconButton
                    icon="expand"
                    size="sm"
                    label={deskFocus === 'chat' ? 'Tutor-Bereich verkleinern' : 'Tutor-Bereich vergrößern'}
                    active={deskFocus === 'chat'}
                    onClick={() => setDeskFocus(deskFocus === 'chat' ? 'balanced' : 'chat')}
                  />
                  <IconButton icon="panelLeft" size="sm" label="Tutor einklappen" onClick={toggleTutor} />
                </div>
              </div>
              <div className="sa-tutor-paused-note">
                <div className="row gap-8 muted">
                  <Icon name="pause" size={15} />
                  <span className="small sa-semibold sa-text-main">Pausiert während der Aufgabe</span>
                </div>
                <p className="small muted sa-no-margin">
                  Dein Zug zählt — Der Tutor pausiert, bis die Aufgabe gelöst oder aufgedeckt ist.
                </p>
                <p className="tiny dim sa-no-margin">
                  Danach steht der Tutor direkt für Rückfragen bereit, zum Beispiel warum der Lösungszug funktioniert.
                </p>
              </div>
            </div>
          )}
        </div>

        {/* Spalte 2: Brett-Bühne (skaliert automatisch auf vollen verfügbaren Raum) */}
        <div className="desk-stage">
          <div className="desk-stage-inner">
            {/* Desktop-/iPad-Querformat-Leiste mit Panel-Umschaltern */}
            <div className="sa-stage-topbar">
              <div className="row gap-8 sa-min-0">
                {wideStudio && tutorCollapsed && (
                  <IconButton icon="panelLeft" size="sm" label="KI-Tutor einblenden" onClick={toggleTutor} />
                )}
                {!wideStudio && tutorUnlocked && (
                  <IconButton icon="sparkle" size="sm" label="KI-Tutor öffnen" onClick={() => setTutorOpen(true)} />
                )}
                <span aria-hidden className={`sa-turn-dot ${pz.userColor === 'white' ? 'is-white' : 'is-black'}`} />
                <span className="small sa-semibold">{sideLabel} am Zug</span>
                {puzzle && <span className="tiny muted sa-tnum">· {puzzle.rating}</span>}
                {result && rated && (
                  <span className={`badge sa-tnum ${result.diff >= 0 ? 'is-success' : 'is-danger'}`}>
                    {result.diff >= 0 ? '+' : ''}
                    {result.diff}
                  </span>
                )}
              </div>
              <div className="row gap-8 sa-shrink-0">
                <span className="tiny muted">{difficultyText}</span>
                <span className="tiny dim sa-tnum">Wertung {Math.round(rating.r)}</span>
                {lichessOn && lichessPuzzle && (
                  <span className="tiny dim sa-tnum" title="Deine Aufgabenwertung auf Lichess">
                    · Lichess {lichessPuzzle.rating}
                    {lichessPuzzle.prov ? '?' : ''}
                  </span>
                )}
                <IconButton
                  icon="expand"
                  size="sm"
                  label={zenActive ? 'Fokusmodus beenden (Z)' : 'Fokusmodus (Z)'}
                  active={zenActive}
                  onClick={toggleZen}
                />
                {prevIdx >= 0 && !reviewing && (
                  <IconButton icon="prev" size="sm" label="Vorherige Aufgabe ansehen" onClick={() => openReview(prevIdx)} />
                )}
                {panelCollapsed && (
                  <IconButton icon="panelRight" size="sm" label="Steuerleiste einblenden" onClick={togglePanel} />
                )}
              </div>
            </div>
            {reviewBar}

            <div className="sa-board-fit">
              <div className="board-row">
                <div className="board-size no-eval">
                  {reviewing ? (
                    <Board
                      onNavigate={reviewGo}
                      fen={reviewHist![reviewPly].fen}
                      orientation={reviewColor}
                      movable={null}
                      lastMove={reviewHist![reviewPly].lastMove}
                      check={reviewHist![reviewPly].check}
                      onMove={() => {}}
                    />
                  ) : (
                    <Board
                      onNavigate={pz.navigate}
                      fen={pz.fen}
                      orientation={pz.userColor}
                      movable={pz.movable}
                      lastMove={pz.lastMove}
                      check={pz.check}
                      onMove={pz.onMove}
                      shapes={pz.shapes}
                      highlight={pz.highlight}
                      className={pz.status === 'wrong' ? 'shake' : ''}
                    />
                  )}
                </div>
              </div>
            </div>

            {reviewing && (
              <MoveStrip
                startFen={reviewEntry!.puzzle.fen}
                sans={reviewHist!.slice(1).map((h) => h.san)}
                shown={reviewPly}
                onSelect={reviewGo}
                arrows={!mobile}
              />
            )}
            {!reviewing && puzzle && pz.history.length > 1 && (
              <MoveStrip
                startFen={puzzle.fen}
                sans={pz.history.slice(1).map((h) => h.san)}
                shown={pz.shownIndex}
                onSelect={pz.navigate}
                arrows={!mobile}
              />
            )}

            {/* Kompakt-Aktionen am Desktop/iPad-Querformat, wenn rechte Leiste eingeklappt ist */}
            {panelCollapsed && (
              <div className="sa-stage-quickbar">
                {!done ? (
                  <>
                    <Button size="sm" onClick={pz.hint} disabled={!canHint}>
                      <Icon name="bulb" size={15} /> Tipp {pz.hintLevel > 0 ? `${pz.hintLevel}/2` : ''}
                    </Button>
                    <Button size="sm" onClick={pz.showSolution} disabled={!canSolve}>
                      <Icon name="eye" size={15} /> Lösung
                    </Button>
                  </>
                ) : (
                  <Button variant="primary" size="sm" onClick={() => void loadNext()}>
                    Weiter <Icon name="right" size={15} />
                  </Button>
                )}
                <IconButton icon="left" size="sm" label="Zug zurück" disabled={pz.shownIndex <= 0} onClick={() => pz.navigate('prev')} />
                <IconButton icon="right" size="sm" label="Zug vor" disabled={pz.shownIndex >= lastIndex} onClick={() => pz.navigate('next')} />
                <IconButton icon="chart" size="sm" label="Auf dem Analysebrett öffnen" disabled={!puzzle} onClick={() => navigate(analysisUrl)} />
                {tutorUnlocked && (
                  <IconButton
                    icon="sparkle"
                    size="sm"
                    label="KI-Tutor"
                    onClick={() => (wideStudio ? toggleTutor() : setTutorOpen(true))}
                  />
                )}
              </div>
            )}
          </div>
        </div>

        {/* Spalte 3: Taktik-Steuerung (Desktop / iPad Querformat, einklappbar) */}
        <div className="desk-moves">
          <div className="side-heading">
            <div className="col sa-min-0">
              <h3 className="sa-desk-title">Taktiktraining</h3>
              <span className="tiny muted sa-ellipsis">{modeLabel}</span>
            </div>
            <div className="row gap-4 sa-shrink-0">
              <div className="sa-rating-stack">
                <div className="small sa-strong sa-tnum">{Math.round(rating.r)}</div>
                {result && rated ? (
                  <div className={`tiny sa-strong sa-tnum ${result.diff >= 0 ? 'up' : 'down'}`}>
                    {result.diff >= 0 ? '+' : ''}
                    {result.diff}
                  </div>
                ) : (
                  <div className="tiny dim">Wertung</div>
                )}
              </div>
              <IconButton
                className="sa-desk-focus-btn"
                icon="expand"
                size="sm"
                label={deskFocus === 'moves' ? 'Steuerung verkleinern' : 'Steuerung vergrößern'}
                active={deskFocus === 'moves'}
                onClick={() => setDeskFocus(deskFocus === 'moves' ? 'balanced' : 'moves')}
              />
              <IconButton icon="panelRight" size="sm" label="Steuerleiste einklappen" onClick={togglePanel} />
            </div>
          </div>

          {/* Schnellwechsel-Modi */}
          <div className="sa-quick-modes">
            {QUICK_MODES.map((m) => {
              const active = (m.key === 'rated' && mode === 'rated' && !theme && !opening) || (m.key === 'daily' && mode === 'daily');
              return (
                <Button key={m.key} size="sm" variant={active ? 'primary' : 'ghost'} onClick={() => navigate(m.to)}>
                  {m.label}
                </Button>
              );
            })}
          </div>

          {/* Status & Feedback */}
          <div className="sa-desk-strip">
            <div className="row gap-10 sa-align-start">
              <div className={`sa-status-badge ${toneClass}`}>
                <Icon name={statusInfo.icon} size={15} />
              </div>
              <div className="grow sa-min-0">
                <div className="spread gap-8">
                  <div className={`small sa-strong ${toneClass}`}>{statusInfo.title}</div>
                  <div className="row gap-4">
                    {result && rated && (
                      <span className={`badge sa-tnum ${result.diff >= 0 ? 'is-success' : 'is-danger'}`} title="Deine Taktikwertung hier">
                        {result.diff >= 0 ? '+' : ''}
                        {result.diff}
                      </span>
                    )}
                    {lichessRes && !lichessRes.pending && lichessRes.diff !== null && (
                      <span className={`badge sa-tnum ${lichessRes.diff >= 0 ? 'is-success' : 'is-danger'}`} title="Änderung deiner Lichess-Aufgabenwertung">
                        Lichess {lichessRes.diff >= 0 ? '+' : ''}
                        {lichessRes.diff}
                      </span>
                    )}
                  </div>
                </div>
                <p className="small muted sa-mt-4 sa-no-mb">{statusInfo.text}</p>
                {lichessRes && (lichessRes.pending || lichessRes.error || lichessRes.diff === null) && (
                  <p className="tiny dim sa-mt-4 sa-no-mb">
                    {lichessRes.pending
                      ? 'Wird an Lichess gemeldet …'
                      : lichessRes.error
                        ? `Lichess: nicht gemeldet (${lichessRes.error})`
                        : 'Lichess: schon einmal gespielt – zählt dort nicht erneut.'}
                  </p>
                )}
              </div>
            </div>

            {theme && THEMES[theme] && <p className="tiny muted sa-no-margin">{THEMES[theme].desc}</p>}

            {tutorUnlocked && puzzle && (
              <div className="col gap-8 sa-desk-meta">
                <div className="spread tiny muted">
                  <span>Aufgabe #{puzzle.id}</span>
                  <span className="sa-tnum">
                    Wertung <b className="sa-text-main">{puzzle.rating}</b>
                  </span>
                </div>
                {puzzleThemes.length > 0 && (
                  <div className="tag-list">
                    {puzzleThemes.map((t) => (
                      <button key={t} type="button" className="chip" onClick={() => navigate(`/puzzles/train?mode=theme&theme=${t}`)}>
                        {THEMES[t].name}
                      </button>
                    ))}
                  </div>
                )}
                <a className="tiny muted sa-inline-link" href={`https://lichess.org/training/${puzzle.id}`} target="_blank" rel="noreferrer">
                  <Icon name="link" size={12} /> Auf Lichess ansehen
                </a>
              </div>
            )}
          </div>

          {/* Aktionen */}
          <div className="sa-desk-strip">
            {!done ? (
              <div className="grid grid-2 gap-8">
                <Button onClick={pz.hint} disabled={!canHint}>
                  <Icon name="bulb" size={15} /> Hinweis {pz.hintLevel > 0 ? `${pz.hintLevel}/2` : ''}
                </Button>
                <Button onClick={pz.showSolution} disabled={!canSolve} title="Lösung zeigen">
                  <Icon name="eye" size={15} /> Lösung
                </Button>
              </div>
            ) : (
              <Button variant="primary" block onClick={() => void loadNext()}>
                Nächste Aufgabe <Icon name="right" size={15} />
              </Button>
            )}

            <Button block onClick={() => navigate(reviewing ? reviewUrl : analysisUrl)} disabled={!puzzle}>
              <Icon name="chart" size={15} /> {reviewing ? 'Rückblick-Aufgabe analysieren' : 'Auf dem Analysebrett öffnen'}
            </Button>

            {reviewing ? (
              <Button variant="ghost" size="sm" block onClick={closeReview}>
                <Icon name="left" size={14} /> Zurück zur aktuellen Aufgabe
              </Button>
            ) : (
              prevIdx >= 0 && (
                <Button variant="ghost" size="sm" block onClick={() => openReview(prevIdx)}>
                  <Icon name="prev" size={14} /> Vorherige Aufgabe ansehen
                </Button>
              )
            )}

            {done && canPlayOut && (
              <Button
                variant="ghost"
                size="sm"
                block
                onClick={playOut}
              >
                <Icon name="bot" size={14} /> Stellung ausspielen
              </Button>
            )}

            {tutorUnlocked && (
              <Button className="only-narrow" block onClick={() => setTutorOpen(true)}>
                <Icon name="sparkle" size={15} /> KI-Tutor
              </Button>
            )}
          </div>

          {/* Einstellungen & Sitzungsstand */}
          <div className="desk-scroll compact sa-desk-prefs">
            {rated && (
              <div className="col gap-10">
                <div className="col gap-6">
                  <span className="tiny muted">Schwierigkeit</span>
                  <Seg<'-1' | '0' | '1'>
                    block
                    label="Schwierigkeit"
                    value={String(settings.puzzleDifficulty) as '-1' | '0' | '1'}
                    options={[
                      { value: '-1', label: 'Leichter' },
                      { value: '0', label: 'Normal' },
                      { value: '1', label: 'Schwerer' },
                    ]}
                    onChange={(v) => useStore.getState().setSettings({ puzzleDifficulty: Number(v) as -1 | 0 | 1 })}
                  />
                </div>
                <div className="spread">
                  <span className="tiny muted">Automatisch weiter</span>
                  <Switch
                    checked={settings.autoNext}
                    label="Automatisch weiter"
                    onChange={(v) => useStore.getState().setSettings({ autoNext: v })}
                  />
                </div>
              </div>
            )}

            {lichessReady && mode !== 'retry' && (
              <div className={`spread ${rated ? 'sa-desk-sep' : ''}`}>
                <div className="col">
                  <span className="tiny muted">Auf Lichess werten</span>
                  <span className="tiny dim sa-tnum">
                    Lichess-Aufgabenwertung {lichessPuzzle ? `${lichessPuzzle.rating}${lichessPuzzle.prov ? '?' : ''}` : 'noch keine'}
                  </span>
                </div>
                <Switch
                  checked={settings.lichessPuzzles !== false}
                  label="Auf Lichess werten"
                  onChange={(v) => useStore.getState().setSettings({ lichessPuzzles: v })}
                />
              </div>
            )}

            {session.length > 0 && (
              <div className={`col gap-8 ${sessionSep ? 'sa-desk-sep' : ''}`}>
                <div className="spread tiny">
                  <span className="muted">Diese Sitzung</span>
                  <span className="sa-tnum">
                    <b className="up">{session.filter((s) => s.win).length}</b> / {session.length}
                  </span>
                </div>
                <div className="row wrap gap-4">
                  {session.map((s, i) => (
                    <button
                      type="button"
                      key={`${s.id}-${i}`}
                      title={`Aufgabe ${s.rating} (${s.diff >= 0 ? '+' : ''}${s.diff}) – ansehen`}
                      aria-label={`Aufgabe ${i + 1} ansehen (${s.win ? 'gelöst' : 'nicht gelöst'})`}
                      className={`sa-session-dot ${s.win ? 'is-win' : 'is-loss'} ${reviewAt === i ? 'is-current' : ''}`}
                      onClick={() => openReview(i)}
                    >
                      <Icon name={s.win ? 'check' : 'x'} size={12} />
                    </button>
                  ))}
                </div>
              </div>
            )}

            {mode === 'retry' && <div className="tiny dim">Noch {retry.length} Aufgaben in der Wiederholungs-Queue.</div>}
          </div>

          {/* Zug-Navigation (Desktop) */}
          <div className="board-controls desk-footer">
            <Button onClick={() => navAny('first')} disabled={shownIdx <= 0} aria-label="Zum Anfang">
              <Icon name="first" />
            </Button>
            <Button onClick={() => navAny('prev')} disabled={shownIdx <= 0} aria-label="Zug zurück">
              <Icon name="left" />
            </Button>
            <Button onClick={() => navAny('next')} disabled={shownIdx >= lastIdx} aria-label="Zug vor">
              <Icon name="right" />
            </Button>
            <Button onClick={() => navAny('last')} disabled={shownIdx >= lastIdx} aria-label="Zum Ende">
              <Icon name="last" />
            </Button>
          </div>
        </div>
      </div>

      {/* Kompakte feste Aktionsleiste unten für Handy & Hochformat-iPad (< 1024 px): kein Scrollen */}
      <div className="sa-mobile-dock" role="toolbar" aria-label="Taktik-Steuerung">
        {reviewing ? (
          <>
            <div className="sa-dock-group">
              <button type="button" className="sa-dock-btn is-ghost" onClick={() => reviewGo('prev')} disabled={reviewPly <= 0} aria-label="Zug zurück">
                <Icon name="left" size={20} />
              </button>
              <button
                type="button"
                className="sa-dock-btn is-ghost"
                onClick={() => reviewGo('next')}
                disabled={reviewPly >= reviewHist!.length - 1}
                aria-label="Zug vor"
              >
                <Icon name="right" size={20} />
              </button>
              <button type="button" className="sa-dock-btn" onClick={() => navigate(reviewUrl)} aria-label="Analysebrett" title="Analysebrett">
                <Icon name="chart" size={20} />
                <span className="sa-dock-label">Analyse</span>
              </button>
            </div>
            <button type="button" className="sa-dock-btn is-primary" onClick={closeReview} aria-label="Zurück zur aktuellen Aufgabe">
              <span>Zur aktuellen</span>
            </button>
          </>
        ) : !done ? (
          <>
            <div className="sa-dock-group">
              <button
                type="button"
                className="sa-dock-btn"
                onClick={pz.hint}
                disabled={!canHint}
                aria-label="Hinweis"
                title="Hinweis"
              >
                <Icon name="bulb" size={20} />
                <span className="sa-dock-label">Hinweis</span>
                {pz.hintLevel > 0 && <span className="sa-dock-badge">{pz.hintLevel}/2</span>}
              </button>
              <button
                type="button"
                className="sa-dock-btn"
                onClick={pz.showSolution}
                disabled={!canSolve}
                aria-label="Lösung zeigen"
                title="Lösung zeigen"
              >
                <Icon name="eye" size={20} />
                <span className="sa-dock-label">Lösung</span>
              </button>
            </div>
            <div className="sa-dock-group">
              <button
                type="button"
                className="sa-dock-btn is-ghost"
                onClick={() => pz.navigate('prev')}
                disabled={pz.shownIndex <= 0}
                aria-label="Zug zurück"
                title="Zug zurück"
              >
                <Icon name="left" size={20} />
              </button>
              <button
                type="button"
                className="sa-dock-btn is-ghost"
                onClick={() => pz.navigate('next')}
                disabled={pz.shownIndex >= lastIndex}
                aria-label="Zug vor"
                title="Zug vor"
              >
                <Icon name="right" size={20} />
              </button>
              <button
                type="button"
                className="sa-dock-btn is-ghost"
                onClick={() => navigate(analysisUrl)}
                disabled={!puzzle}
                aria-label="Analysebrett"
                title="Analysebrett"
              >
                <Icon name="chart" size={20} />
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="sa-dock-group">
              <button
                type="button"
                className="sa-dock-btn is-ghost"
                onClick={() => pz.navigate('prev')}
                disabled={pz.shownIndex <= 0}
                aria-label="Zug zurück"
                title="Zug zurück"
              >
                <Icon name="left" size={20} />
              </button>
              <button
                type="button"
                className="sa-dock-btn is-ghost"
                onClick={() => pz.navigate('next')}
                disabled={pz.shownIndex >= lastIndex}
                aria-label="Zug vor"
                title="Zug vor"
              >
                <Icon name="right" size={20} />
              </button>
              {tutorUnlocked && (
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
                onClick={() => navigate(analysisUrl)}
                disabled={!puzzle}
                aria-label="Analysebrett"
                title="Analysebrett"
              >
                <Icon name="chart" size={20} />
                <span className="sa-dock-label">Analyse</span>
              </button>
              {canPlayOut && (
                <button
                  type="button"
                  className="sa-dock-btn"
                  onClick={playOut}
                  aria-label="Stellung gegen den Bot ausspielen"
                  title="Stellung ausspielen"
                >
                  <Icon name="bot" size={20} />
                  <span className="sa-dock-label">Spielen</span>
                </button>
              )}
            </div>
            <button
              type="button"
              className="sa-dock-btn is-primary"
              onClick={() => void loadNext()}
              aria-label="Nächste Aufgabe"
            >
              <span>Weiter</span>
              <Icon name="right" size={18} />
            </button>
          </>
        )}
      </div>

      {/* Zusatzfenster für Einstellungen, Modi & Aufgabe (Handy/Tablet) */}
      <Dialog open={infoOpen} onClose={() => setInfoOpen(false)} title={`Taktik · ${modeLabel}`}>
        {prefsContent}
      </Dialog>

      {/* KI-Tutor Drawer (Handy / iPad / schmale Fenster) */}
      {tutorUnlocked && (
        <TutorDrawer
          mode="drawer"
          open={tutorOpen}
          onClose={() => setTutorOpen(false)}
          fen={pz.fen}
          lines={[]}
          opening={tutorOpening}
          sessionKey={`puzzle-${puzzle?.id ?? 'none'}`}
          hasMove={true}
          positionLabel={puzzle ? `Aufgabe ${puzzle.rating}` : 'Taktik'}
        />
      )}
    </div>
  );
}
