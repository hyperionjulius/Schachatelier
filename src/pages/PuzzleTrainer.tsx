import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Board from '../components/Board';
import MoveStrip from '../components/MoveStrip';
import Icon from '../components/Icon';
import { usePuzzle } from '../components/usePuzzle';
import { Confetti, Seg } from '../components/ui';
import { dailyPuzzle, pickPuzzle } from '../lib/puzzles';
import { useStore } from '../lib/store';
import { THEMES, themeName } from '../lib/themes';
import type { Puzzle } from '../lib/types';
import { navigate, useRoute } from '../lib/router';
import { checkAchievements } from '../lib/achievements';
import Drawer from '../components/Drawer';
import { useIsMobile } from '../lib/useMedia';

interface SessionEntry {
  id: string;
  win: boolean;
  rating: number;
  diff: number;
}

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
  const [puzzle, setPuzzle] = useState<Puzzle | null>(null);
  const [session, setSession] = useState<SessionEntry[]>([]);
  const [result, setResult] = useState<{ win: boolean; diff: number } | null>(null);
  const [loading, setLoading] = useState(true);
  const [confetti, setConfetti] = useState(0);
  const [empty, setEmpty] = useState(false);
  const puzzleRef = useRef<Puzzle | null>(null);
  puzzleRef.current = puzzle;

  const rated = mode === 'rated' || mode === 'theme' || mode === 'opening';

  const loadNext = useCallback(async () => {
    setLoading(true);
    setResult(null);
    const s = useStore.getState();
    let p: Puzzle | null = null;
    if (mode === 'daily') p = await dailyPuzzle(s.puzzleRating.r);
    else if (mode === 'retry') {
      // nicht dieselbe Aufgabe direkt nochmal, sofern es andere gibt
      const cur = puzzleRef.current?.id;
      p = s.retry.find((r) => r.id !== cur) ?? s.retry[0] ?? null;
    }
    else {
      const offset = s.settings.puzzleDifficulty * 220;
      p = await pickPuzzle({ rating: s.puzzleRating.r + offset, theme, opening, exclude: new Set(s.seen) });
    }
    setEmpty(!p);
    // neue Objektreferenz, damit auch eine wiederholte Aufgabe neu startet
    setPuzzle(p ? { ...p } : null);
    setLoading(false);
  }, [mode, theme, opening]);

  useEffect(() => {
    setSession([]);
    void loadNext();
  }, [loadNext]);

  const onResult = useCallback(
    (win: boolean, usedHint: boolean) => {
      if (!puzzle) return;
      const st = useStore.getState();
      const res = st.recordPuzzle(puzzle, win && !usedHint, rated && !(win && usedHint));
      if (mode === 'retry' && win) st.removeRetry(puzzle.id);
      const diff = res.after - res.before;
      setResult({ win, diff });
      setSession((s) => [...s, { id: puzzle.id, win, rating: puzzle.rating, diff }]);
      if (win && !usedHint) {
        const streak = [...session, { win: true }].reverse().findIndex((e) => !e.win);
        if (streak === -1 && session.length + 1 >= 5 && (session.length + 1) % 5 === 0) setConfetti((c) => c + 1);
      }
      checkAchievements();
    },
    [puzzle, rated, mode, session],
  );

  const pz = usePuzzle(puzzle, { onResult });

  useEffect(() => {
    if (pz.status === 'solved' && !pz.failed && settings.autoNext) {
      const t = setTimeout(() => void loadNext(), 900);
      return () => clearTimeout(t);
    }
  }, [pz.status, pz.failed, settings.autoNext, loadNext]);

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.key === 'Enter' || e.key === ' ') && pz.status === 'solved') {
        e.preventDefault();
        void loadNext();
      } else if (e.key === 'ArrowLeft') pz.navigate('prev');
      else if (e.key === 'ArrowRight') pz.navigate('next');
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [pz.status, pz.navigate, loadNext]);

  const title = useMemo(() => {
    if (mode === 'daily') return 'Tagesaufgabe';
    if (mode === 'retry') return 'Fehler wiederholen';
    if (theme) return themeName(theme);
    if (opening) return openingName ?? 'Eröffnungs-Aufgaben';
    return 'Taktiktraining';
  }, [mode, theme, opening, openingName]);

  const done = pz.status === 'solved';
  const sideLabel = pz.userColor === 'white' ? 'Weiß' : 'Schwarz';
  const streakNow = (() => {
    let n = 0;
    for (let i = session.length - 1; i >= 0 && session[i].win; i--) n++;
    return n;
  })();

  if (empty && !loading) {
    return (
      <div className="page">
        <div className="card empty">
          <div className="big">🎉</div>
          <h2>{mode === 'retry' ? 'Keine Fehler mehr offen!' : 'Keine passenden Aufgaben gefunden'}</h2>
          <p className="muted" style={{ margin: '8px 0 18px' }}>
            {mode === 'retry' ? 'Alle verpatzten Aufgaben sind nachgeholt. Stark!' : 'Probiere ein anderes Thema.'}
          </p>
          <button className="btn btn-primary" onClick={() => navigate('/puzzles')}>
            Zurück zur Übersicht
          </button>
        </div>
      </div>
    );
  }

  const ratingBox = (
    <div style={{ textAlign: 'right', flex: 'none' }}>
      <div style={{ fontSize: mobile ? 20 : 26, fontWeight: 800, fontFamily: 'var(--font-display)', lineHeight: 1.1 }}>{Math.round(rating.r)}</div>
      {result && rated ? (
        <div className={`small ${result.diff >= 0 ? 'up' : 'down'}`} style={{ fontWeight: 800 }}>
          {result.diff >= 0 ? '+' : ''}
          {result.diff}
        </div>
      ) : (
        <div className="tiny dim">Wertung</div>
      )}
    </div>
  );

  const status =
    loading || pz.status === 'intro'
      ? { cls: 'info', icon: '…', title: 'Aufgabe wird geladen', text: 'Achte auf den letzten Zug des Gegners.' }
      : pz.status === 'playing'
        ? { cls: 'info', icon: '♞', title: 'Du bist am Zug', text: `Finde den besten Zug für ${sideLabel}.` }
        : pz.status === 'wrong'
          ? { cls: 'bad', icon: '✕', title: 'Das ist nicht der Zug', text: 'Versuch etwas anderes – oder lass dir die Lösung zeigen.' }
          : pz.status === 'viewing'
            ? { cls: 'warn', icon: '👁', title: 'Lösung wird gezeigt', text: 'Schau genau hin, warum dieser Weg funktioniert.' }
            : {
                cls: pz.failed ? 'warn' : 'good',
                icon: pz.failed ? '!' : '✓',
                title: pz.failed ? 'Aufgabe beendet' : ['Gelöst!', 'Stark gespielt!', 'Genau so!', 'Perfekt!'][session.length % 4],
                text: pz.failed ? 'Sie landet in deinem Wiederholungsstapel.' : streakNow >= 3 ? `${streakNow} in Folge gelöst 🔥` : 'Weiter geht’s mit der nächsten Aufgabe.',
              };
  const playerIcon =
    pz.status === 'playing' ? { background: pz.userColor === 'white' ? '#fff' : '#111', color: pz.userColor === 'white' ? '#111' : '#fff', border: '1px solid var(--line-2)' } : undefined;
  const lastIndex = pz.history.length - 1;

  return (
    <div className="page page-wide">
      <Confetti run={confetti} />
      <div className="board-layout">
        <div className="board-col">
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

        <div className="side-panel">
          <div className="card only-desktop">
            <div className="spread">
              <div>
                <div className="tiny dim" style={{ textTransform: 'uppercase', fontWeight: 700, letterSpacing: '0.06em' }}>
                  {rated ? 'Gewertet' : 'Ungewertet'}
                </div>
                <h2>{title}</h2>
              </div>
              {ratingBox}
            </div>
          </div>

          <div className={`feedback ${status.cls}`} key={status.title}>
            <div className="icon" style={playerIcon}>
              {status.icon}
            </div>
            <div className="grow">
              <h3>{status.title}</h3>
              <p>{status.text}</p>
            </div>
            {mobile && rated && ratingBox}
          </div>

          <div className="board-controls">
            {!done ? (
              <>
                <button className="btn" onClick={pz.hint} disabled={pz.status !== 'playing' && pz.status !== 'wrong'}>
                  <Icon name="bulb" /> Tipp {pz.hintLevel > 0 ? `${pz.hintLevel}/2` : ''}
                </button>
                <button className="btn" onClick={pz.showSolution} disabled={pz.status === 'intro' || pz.status === 'viewing'}>
                  <Icon name="eye" /> Lösung
                </button>
              </>
            ) : (
              <button className="btn btn-primary btn-lg wide" onClick={() => void loadNext()} autoFocus>
                Weiter <Icon name="right" />
              </button>
            )}
            {mobile && (
              <>
                <button className="btn" onClick={() => pz.navigate('prev')} disabled={pz.shownIndex <= 0} aria-label="Zug zurück">
                  <Icon name="left" />
                </button>
                <button className="btn" onClick={() => pz.navigate('next')} disabled={pz.shownIndex >= lastIndex} aria-label="Zug vor">
                  <Icon name="right" />
                </button>
              </>
            )}
          </div>

          <Drawer title="Optionen">
            {mobile && (
              <div className="card">
                <div className="spread">
                  <div>
                    <div className="tiny dim" style={{ textTransform: 'uppercase', fontWeight: 700, letterSpacing: '0.06em' }}>
                      {rated ? 'Gewertet' : 'Ungewertet'}
                    </div>
                    <h3>{title}</h3>
                  </div>
                  {ratingBox}
                </div>
              </div>
            )}
            {theme && THEMES[theme] && (
              <p className="small muted">
                {THEMES[theme].icon} {THEMES[theme].desc}
              </p>
            )}

            {done && puzzle && (
              <div className="card">
                <div className="spread small">
                  <span className="muted">Aufgabe #{puzzle.id}</span>
                  <span>
                    Wertung <b>{puzzle.rating}</b>
                  </span>
                </div>
                <div className="tag-list" style={{ marginTop: 10 }}>
                  {puzzle.themes
                    .filter((t) => THEMES[t] && !['short', 'long', 'veryLong', 'oneMove'].includes(t))
                    .map((t) => (
                      <button key={t} className="chip" onClick={() => navigate(`/puzzles/train?mode=theme&theme=${t}`)}>
                        {THEMES[t].icon} {THEMES[t].name}
                      </button>
                    ))}
                </div>
                <div className="row" style={{ marginTop: 12 }}>
                  <button className="btn btn-sm grow" onClick={() => navigate(`/play/coach?fen=${encodeURIComponent(pz.liveFen)}&color=${pz.userColor}&assist=1&tc=none`)}>
                    <Icon name="bot" /> Ausspielen
                  </button>
                  <button className="btn btn-sm grow" onClick={() => navigate(`/analysis?fen=${encodeURIComponent(puzzle.fen)}&moves=${puzzle.moves.join(',')}`)}>
                    <Icon name="chart" /> Analysieren
                  </button>
                </div>
                <a className="small muted" style={{ display: 'inline-block', marginTop: 10 }} href={`https://lichess.org/training/${puzzle.id}`} target="_blank" rel="noreferrer">
                  Auf Lichess ansehen ↗
                </a>
              </div>
            )}

            {rated && (
              <div className="card col" style={{ gap: 10 }}>
                <div className="spread" style={{ flexWrap: 'wrap' }}>
                  <span className="small muted">Schwierigkeit</span>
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
                  <span className="small muted">Automatisch weiter</span>
                  <button className={`toggle ${settings.autoNext ? 'on' : ''}`} onClick={() => useStore.getState().setSettings({ autoNext: !settings.autoNext })} aria-label="Automatisch weiter" />
                </div>
              </div>
            )}

            {session.length > 0 && (
              <div className="card">
                <div className="spread small" style={{ marginBottom: 8 }}>
                  <span className="muted">Diese Sitzung</span>
                  <span>
                    <b className="up">{session.filter((s) => s.win).length}</b> / {session.length}
                  </span>
                </div>
                <div className="row wrap" style={{ gap: 4 }}>
                  {session.map((s, i) => (
                    <div
                      key={i}
                      title={`${s.rating} (${s.diff >= 0 ? '+' : ''}${s.diff})`}
                      style={{ width: 30, height: 22, borderRadius: 5, display: 'grid', placeItems: 'center', fontSize: 10, fontWeight: 800, background: s.win ? 'rgba(129,195,90,.25)' : 'rgba(239,91,87,.25)', color: s.win ? 'var(--accent)' : 'var(--red)' }}
                    >
                      {s.win ? '✓' : '✕'}
                    </div>
                  ))}
                </div>
              </div>
            )}
            {mode === 'retry' && <div className="small dim">Noch {retry.length} Aufgaben im Wiederholungsstapel.</div>}
          </Drawer>
        </div>
      </div>
    </div>
  );
}
