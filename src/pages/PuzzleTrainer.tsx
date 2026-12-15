import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Board from '../components/Board';
import MoveStrip from '../components/MoveStrip';
import TutorDrawer from '../components/TutorDrawer';
import { usePuzzle } from '../components/usePuzzle';
import { Button, EmptyState, Icon, IconButton, Page, PageHeader, Seg, Switch, navigate, useRoute, type IconName } from '../design/react/index.ts';
import { dailyPuzzle, pickPuzzle } from '../lib/puzzles';
import { useStore } from '../lib/store';
import { THEMES, themeName } from '../lib/themes';
import type { Puzzle } from '../lib/types';
import { checkAchievements } from '../lib/achievements';
import { useIsMobile } from '../lib/useMedia';
import { reportPuzzleToLichess, useLichess, useLichessReady } from '../lib/lichess';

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

interface SessionEntry {
  id: string;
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

  const [deskFocus, setDeskFocus] = useState<DeskFocus>(readDeskFocus);
  const [tutorOpen, setTutorOpen] = useState(false);
  const [puzzle, setPuzzle] = useState<Puzzle | null>(null);
  const [session, setSession] = useState<SessionEntry[]>([]);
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

  const setFocus = useCallback((next: DeskFocus) => {
    setDeskFocus(next);
    try {
      localStorage.setItem('atelier-desk-focus', next);
    } catch {
      // ignore storage errors
    }
  }, []);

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
    setLoading(true);
    setResult(null);
    setLichessRes(null);
    setTutorOpen(false);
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
      setResult(null);
      setLichessRes(null);
      setTutorOpen(false);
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
      setSession((s) => [...s, { id: puzzle.id, win, rating: puzzle.rating, diff }]);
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
      if ((e.key === 'Enter' || e.key === ' ') && pzStatus === 'solved') {
        e.preventDefault();
        void loadNext();
      } else if (e.key === 'ArrowLeft') pzNavigate('prev');
      else if (e.key === 'ArrowRight') pzNavigate('next');
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [pzStatus, pzNavigate, loadNext]);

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
  const lastIndex = pz.history.length - 1;
  const sessionSep = rated || (lichessReady && mode !== 'retry');

  return (
    <div className="page-studio">
      <PageHeader className="only-mobile sa-studio-header" title="Taktiktraining" back="/puzzles" />
      <div className="desk" data-focus={deskFocus}>
        {/* Spalte 1: KI-Tutor (pausiert während aktiver Aufgabe, angedockt nach Lösung/Fehler) */}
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
              onToggleFocus={() => setFocus(deskFocus === 'chat' ? 'balanced' : 'chat')}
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
                <IconButton
                  icon="expand"
                  label={deskFocus === 'chat' ? 'Tutor-Bereich verkleinern' : 'Tutor-Bereich vergrößern'}
                  active={deskFocus === 'chat'}
                  onClick={() => setFocus(deskFocus === 'chat' ? 'balanced' : 'chat')}
                />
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

        {/* Spalte 2: Brett-Bühne */}
        <div className="desk-stage">
          <div className="desk-stage-inner">
            <div className="board-size no-eval">
              <div className="desk-stage-bar">
                <div className="row gap-8">
                  <span aria-hidden className={`sa-turn-dot ${pz.userColor === 'white' ? 'is-white' : 'is-black'}`} />
                  <span className="small sa-semibold">{sideLabel} am Zug</span>
                  {puzzle && <span className="tiny muted sa-tnum">· Aufgabe {puzzle.rating}</span>}
                </div>
                <div className="row gap-8">
                  <span className="tiny muted">{difficultyText}</span>
                  <span className="tiny dim sa-tnum">Wertung {Math.round(rating.r)}</span>
                  {lichessOn && lichessPuzzle && (
                    <span className="tiny dim sa-tnum" title="Deine Aufgabenwertung auf Lichess">
                      · Lichess {lichessPuzzle.rating}
                      {lichessPuzzle.prov ? '?' : ''}
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="board-size no-eval">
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
            </div>

            {puzzle && pz.history.length > 1 && (
              <div className="board-size no-eval">
                <MoveStrip startFen={puzzle.fen} sans={pz.history.slice(1).map((h) => h.san)} shown={pz.shownIndex} onSelect={pz.navigate} arrows={!mobile} />
              </div>
            )}
          </div>
        </div>

        {/* Spalte 3: Taktik-Steuerung */}
        <div className="desk-moves">
          <div className="side-heading">
            <div className="col sa-min-0">
              <h3 className="sa-desk-title">Taktiktraining</h3>
              <span className="tiny muted sa-ellipsis">{modeLabel}</span>
            </div>
            <div className="row gap-8 sa-shrink-0">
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
                label={deskFocus === 'moves' ? 'Steuerung verkleinern' : 'Steuerung vergrößern'}
                active={deskFocus === 'moves'}
                onClick={() => setFocus(deskFocus === 'moves' ? 'balanced' : 'moves')}
              />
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
                <Button onClick={pz.hint} disabled={pz.status !== 'playing' && pz.status !== 'wrong'}>
                  <Icon name="bulb" size={15} /> Hinweis {pz.hintLevel > 0 ? `${pz.hintLevel}/2` : ''}
                </Button>
                <Button onClick={pz.showSolution} disabled={pz.status === 'intro' || pz.status === 'viewing'}>
                  <Icon name="eye" size={15} /> Lösung zeigen
                </Button>
              </div>
            ) : (
              <Button variant="primary" block onClick={() => void loadNext()} autoFocus>
                Nächste Aufgabe <Icon name="right" size={15} />
              </Button>
            )}

            <Button block onClick={() => navigate(analysisUrl)} disabled={!puzzle}>
              <Icon name="chart" size={15} /> Auf dem Analysebrett öffnen
            </Button>

            {done && puzzle && (
              <Button
                variant="ghost"
                size="sm"
                block
                onClick={() => navigate(`/play/coach?fen=${encodeURIComponent(pz.liveFen)}&color=${pz.userColor}&assist=1&tc=none`)}
              >
                <Icon name="bot" size={14} /> Stellung ausspielen
              </Button>
            )}

            {tutorUnlocked && (
              <Button className="only-narrow" block onClick={() => setTutorOpen(true)}>
                <Icon name="bulb" size={15} /> KI-Tutor
              </Button>
            )}
          </div>

          {/* Einstellungen & Sitzungsstand */}
          <div className="desk-scroll compact sa-desk-prefs">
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
                    <div
                      key={`${s.id}-${i}`}
                      title={`Aufgabe ${s.rating} (${s.diff >= 0 ? '+' : ''}${s.diff})`}
                      className={`sa-session-dot ${s.win ? 'is-win' : 'is-loss'}`}
                    >
                      <Icon name={s.win ? 'check' : 'x'} size={12} />
                    </div>
                  ))}
                </div>
              </div>
            )}

            {mode === 'retry' && (
              <div className="tiny dim">Noch {retry.length} Aufgaben in der Wiederholungs-Queue.</div>
            )}
          </div>

          {/* Zug-Navigation */}
          <div className="board-controls desk-footer">
            <Button onClick={() => pz.navigate('first')} disabled={pz.shownIndex <= 0} aria-label="Zum Anfang">
              <Icon name="first" />
            </Button>
            <Button onClick={() => pz.navigate('prev')} disabled={pz.shownIndex <= 0} aria-label="Zug zurück">
              <Icon name="left" />
            </Button>
            <Button onClick={() => pz.navigate('next')} disabled={pz.shownIndex >= lastIndex} aria-label="Zug vor">
              <Icon name="right" />
            </Button>
            <Button onClick={() => pz.navigate('last')} disabled={pz.shownIndex >= lastIndex} aria-label="Zum Ende">
              <Icon name="last" />
            </Button>
          </div>
        </div>
      </div>

      {/* Mobiler KI-Tutor Drawer (< 1180px) */}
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
