import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Board from '../components/Board';
import MoveStrip from '../components/MoveStrip';
import Icon from '../components/Icon';
import TutorDrawer from '../components/TutorDrawer';
import { usePuzzle } from '../components/usePuzzle';
import { Seg } from '../components/ui';
import { dailyPuzzle, pickPuzzle } from '../lib/puzzles';
import { useStore } from '../lib/store';
import { THEMES, themeName } from '../lib/themes';
import type { Puzzle } from '../lib/types';
import { navigate, useRoute } from '../lib/router';
import { checkAchievements } from '../lib/achievements';
import { useIsMobile } from '../lib/useMedia';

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
    },
    [puzzle, rated, mode],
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
      <div className="page">
        <div className="card empty">
          <div className="big" style={{ color: 'var(--accent)' }}>
            <Icon name="check" size={32} />
          </div>
          <h2>{mode === 'retry' ? 'Keine Fehler mehr offen' : 'Keine passenden Aufgaben gefunden'}</h2>
          <p className="muted" style={{ margin: '8px 0 18px' }}>
            {mode === 'retry' ? 'Alle verpatzten Aufgaben sind nachgeholt.' : 'Probiere ein anderes Motiv oder einen anderen Modus.'}
          </p>
          <button className="btn btn-primary" onClick={() => navigate('/puzzles')}>
            Zurück zur Übersicht
          </button>
        </div>
      </div>
    );
  }

  const statusInfo =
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

  const toneColor =
    statusInfo.tone === 'good'
      ? 'var(--accent)'
      : statusInfo.tone === 'bad'
        ? 'var(--red)'
        : statusInfo.tone === 'warn'
          ? 'var(--gold)'
          : statusInfo.tone === 'accent'
            ? 'var(--text)'
            : 'var(--text-2)';

  const difficultyText = rated ? (DIFFICULTY_LABEL[settings.puzzleDifficulty] ?? 'Normal') : 'Ungewertet';
  const analysisUrl = puzzle
    ? tutorUnlocked
      ? `/analysis?fen=${encodeURIComponent(puzzle.fen)}&moves=${puzzle.moves.join(',')}`
      : `/analysis?fen=${encodeURIComponent(pz.fen)}`
    : '/analysis';
  const lastIndex = pz.history.length - 1;

  return (
    <div className="page-studio">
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
            <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
              <div className="tutor-title">
                <div className="row" style={{ gap: 8, minWidth: 0 }}>
                  <Icon name="bulb" size={16} style={{ color: 'var(--text-2)' }} />
                  <h3 style={{ fontSize: 15, margin: 0 }}>KI-Tutor</h3>
                </div>
                <button
                  type="button"
                  className={`btn btn-ghost btn-icon btn-sm ${deskFocus === 'chat' ? 'on' : ''}`}
                  onClick={() => setFocus(deskFocus === 'chat' ? 'balanced' : 'chat')}
                  title={deskFocus === 'chat' ? 'Standardansicht' : 'Tutor-Bereich vergrößern'}
                  aria-label={deskFocus === 'chat' ? 'Tutor-Bereich verkleinern' : 'Tutor-Bereich vergrößern'}
                  aria-pressed={deskFocus === 'chat'}
                >
                  <FocusSvg expanded={deskFocus === 'chat'} size={14} />
                </button>
              </div>
              <div style={{ padding: '18px 16px', display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div className="row" style={{ gap: 8, color: 'var(--text-2)' }}>
                  <Icon name="pause" size={15} />
                  <span className="small" style={{ fontWeight: 600, color: 'var(--text)' }}>
                    Pausiert während der Aufgabe
                  </span>
                </div>
                <p className="small muted" style={{ margin: 0, lineHeight: 1.55 }}>
                  Dein Zug zählt — Der Tutor pausiert, bis die Aufgabe gelöst oder aufgedeckt ist.
                </p>
                <p className="tiny dim" style={{ margin: 0, lineHeight: 1.5 }}>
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
              <div className="desk-stage-bar" style={{ paddingBottom: 4 }}>
                <div className="row" style={{ gap: 8 }}>
                  <span
                    aria-hidden
                    style={{
                      width: 11,
                      height: 11,
                      borderRadius: '50%',
                      background: pz.userColor === 'white' ? '#f3f4f6' : '#1b1f23',
                      border: '1px solid var(--line-2)',
                      flex: 'none',
                    }}
                  />
                  <span className="small" style={{ fontWeight: 650 }}>
                    {sideLabel} am Zug
                  </span>
                  {puzzle && (
                    <span className="tiny muted" style={{ fontVariantNumeric: 'tabular-nums' }}>
                      · Aufgabe {puzzle.rating}
                    </span>
                  )}
                </div>
                <div className="row" style={{ gap: 8 }}>
                  <span className="tiny muted">{difficultyText}</span>
                  <span className="tiny dim" style={{ fontVariantNumeric: 'tabular-nums' }}>
                    Wertung {Math.round(rating.r)}
                  </span>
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
            <div className="col" style={{ gap: 2, minWidth: 0 }}>
              <h3 style={{ fontSize: 15, margin: 0 }}>Taktiktraining</h3>
              <span className="tiny muted" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {modeLabel}
              </span>
            </div>
            <div className="row" style={{ gap: 8, flexShrink: 0 }}>
              <div style={{ textAlign: 'right', lineHeight: 1.15 }}>
                <div className="small" style={{ fontWeight: 750, fontVariantNumeric: 'tabular-nums' }}>
                  {Math.round(rating.r)}
                </div>
                {result && rated ? (
                  <div className={`tiny ${result.diff >= 0 ? 'up' : 'down'}`} style={{ fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
                    {result.diff >= 0 ? '+' : ''}
                    {result.diff}
                  </div>
                ) : (
                  <div className="tiny dim">Wertung</div>
                )}
              </div>
              <button
                type="button"
                className={`btn btn-ghost btn-icon btn-sm ${deskFocus === 'moves' ? 'on' : ''}`}
                onClick={() => setFocus(deskFocus === 'moves' ? 'balanced' : 'moves')}
                title={deskFocus === 'moves' ? 'Standardansicht' : 'Steuerung vergrößern'}
                aria-label={deskFocus === 'moves' ? 'Steuerung verkleinern' : 'Steuerung vergrößern'}
                aria-pressed={deskFocus === 'moves'}
              >
                <FocusSvg expanded={deskFocus === 'moves'} size={14} />
              </button>
            </div>
          </div>

          {/* Schnellwechsel-Modi */}
          <div style={{ padding: '10px 14px', borderBottom: '1px solid var(--line)', display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {QUICK_MODES.map((m) => {
              const active = (m.key === 'rated' && mode === 'rated' && !theme && !opening) || (m.key === 'daily' && mode === 'daily');
              return (
                <button
                  key={m.key}
                  type="button"
                  className={`btn btn-sm ${active ? 'btn-primary' : 'btn-ghost'}`}
                  onClick={() => navigate(m.to)}
                  style={{ padding: '4px 9px', fontSize: 12 }}
                >
                  {m.label}
                </button>
              );
            })}
          </div>

          {/* Status & Feedback */}
          <div style={{ padding: '14px 16px', borderBottom: '1px solid var(--line)', display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div className="row" style={{ gap: 10, alignItems: 'flex-start' }}>
              <div
                style={{
                  width: 28,
                  height: 28,
                  borderRadius: 8,
                  border: '1px solid var(--line-2)',
                  background: 'var(--panel-2)',
                  color: toneColor,
                  display: 'grid',
                  placeItems: 'center',
                  flex: 'none',
                  marginTop: 1,
                }}
              >
                <Icon name={statusInfo.icon} size={15} />
              </div>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div className="spread" style={{ gap: 8 }}>
                  <div className="small" style={{ fontWeight: 700, color: toneColor }}>
                    {statusInfo.title}
                  </div>
                  {result && rated && (
                    <span className={`badge ${result.diff >= 0 ? 'green' : 'red'}`} style={{ fontVariantNumeric: 'tabular-nums' }}>
                      {result.diff >= 0 ? '+' : ''}
                      {result.diff}
                    </span>
                  )}
                </div>
                <p className="small muted" style={{ margin: '3px 0 0', lineHeight: 1.45 }}>
                  {statusInfo.text}
                </p>
              </div>
            </div>

            {theme && THEMES[theme] && (
              <p className="tiny muted" style={{ margin: 0, lineHeight: 1.45 }}>
                {THEMES[theme].desc}
              </p>
            )}

            {tutorUnlocked && puzzle && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, paddingTop: 6, borderTop: '1px solid var(--line)' }}>
                <div className="spread tiny muted">
                  <span>Aufgabe #{puzzle.id}</span>
                  <span style={{ fontVariantNumeric: 'tabular-nums' }}>
                    Wertung <b style={{ color: 'var(--text)' }}>{puzzle.rating}</b>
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
                <a
                  className="tiny muted"
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 4, width: 'fit-content' }}
                  href={`https://lichess.org/training/${puzzle.id}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  <Icon name="link" size={12} /> Auf Lichess ansehen
                </a>
              </div>
            )}
          </div>

          {/* Aktionen */}
          <div style={{ padding: '14px 16px', borderBottom: '1px solid var(--line)', display: 'flex', flexDirection: 'column', gap: 8 }}>
            {!done ? (
              <div className="grid grid-2" style={{ gap: 8 }}>
                <button
                  type="button"
                  className="btn"
                  onClick={pz.hint}
                  disabled={pz.status !== 'playing' && pz.status !== 'wrong'}
                >
                  <Icon name="bulb" size={15} /> Hinweis {pz.hintLevel > 0 ? `${pz.hintLevel}/2` : ''}
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={pz.showSolution}
                  disabled={pz.status === 'intro' || pz.status === 'viewing'}
                >
                  <Icon name="eye" size={15} /> Lösung zeigen
                </button>
              </div>
            ) : (
              <button type="button" className="btn btn-primary" onClick={() => void loadNext()} autoFocus>
                Nächste Aufgabe <Icon name="right" size={15} />
              </button>
            )}

            <button type="button" className="btn" onClick={() => navigate(analysisUrl)} disabled={!puzzle}>
              <Icon name="chart" size={15} /> Auf dem Analysebrett öffnen
            </button>

            {done && puzzle && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => navigate(`/play/coach?fen=${encodeURIComponent(pz.liveFen)}&color=${pz.userColor}&assist=1&tc=none`)}
              >
                <Icon name="bot" size={14} /> Stellung ausspielen
              </button>
            )}

            {tutorUnlocked && (
              <button type="button" className="btn only-narrow" onClick={() => setTutorOpen(true)}>
                <Icon name="bulb" size={15} /> KI-Tutor
              </button>
            )}
          </div>

          {/* Einstellungen & Sitzungsstand */}
          <div style={{ padding: '12px 16px', display: 'flex', flexDirection: 'column', gap: 12, flex: 1 }}>
            {rated && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div className="spread" style={{ gap: 8, flexWrap: 'wrap' }}>
                  <span className="tiny muted">Schwierigkeit</span>
                  <Seg
                    value={settings.puzzleDifficulty}
                    options={[
                      { v: -1, l: 'Leichter' },
                      { v: 0, l: 'Normal' },
                      { v: 1, l: 'Schwerer' },
                    ]}
                    onChange={(v) => useStore.getState().setSettings({ puzzleDifficulty: v })}
                  />
                </div>
                <div className="spread">
                  <span className="tiny muted">Automatisch weiter</span>
                  <button
                    type="button"
                    className={`toggle ${settings.autoNext ? 'on' : ''}`}
                    onClick={() => useStore.getState().setSettings({ autoNext: !settings.autoNext })}
                    aria-label="Automatisch weiter"
                  />
                </div>
              </div>
            )}

            {session.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, paddingTop: rated ? 10 : 0, borderTop: rated ? '1px solid var(--line)' : undefined }}>
                <div className="spread tiny">
                  <span className="muted">Diese Sitzung</span>
                  <span style={{ fontVariantNumeric: 'tabular-nums' }}>
                    <b className="up">{session.filter((s) => s.win).length}</b> / {session.length}
                  </span>
                </div>
                <div className="row wrap" style={{ gap: 4 }}>
                  {session.map((s, i) => (
                    <div
                      key={`${s.id}-${i}`}
                      title={`Aufgabe ${s.rating} (${s.diff >= 0 ? '+' : ''}${s.diff})`}
                      style={{
                        width: 26,
                        height: 22,
                        borderRadius: 5,
                        display: 'grid',
                        placeItems: 'center',
                        background: s.win ? 'rgba(129,195,90,.2)' : 'rgba(239,91,87,.2)',
                        color: s.win ? 'var(--accent)' : 'var(--red)',
                      }}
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
          <div className="board-controls" style={{ padding: '8px 12px', borderTop: '1px solid var(--line)' }}>
            <button type="button" className="btn" onClick={() => pz.navigate('first')} disabled={pz.shownIndex <= 0} aria-label="Zum Anfang">
              <Icon name="first" />
            </button>
            <button type="button" className="btn" onClick={() => pz.navigate('prev')} disabled={pz.shownIndex <= 0} aria-label="Zug zurück">
              <Icon name="left" />
            </button>
            <button type="button" className="btn" onClick={() => pz.navigate('next')} disabled={pz.shownIndex >= lastIndex} aria-label="Zug vor">
              <Icon name="right" />
            </button>
            <button type="button" className="btn" onClick={() => pz.navigate('last')} disabled={pz.shownIndex >= lastIndex} aria-label="Zum Ende">
              <Icon name="last" />
            </button>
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
