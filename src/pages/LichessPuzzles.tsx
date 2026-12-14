// Gewertete Lichess-Aufgaben: Aufgaben kommen von Lichess, Ergebnisse gehen an Lichess zurück
// und verändern dort die echte Aufgabenwertung.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import Board from '../components/Board';
import Icon from '../components/Icon';
import { Seg, Toggle, toast } from '../components/ui';
import { usePuzzle } from '../components/usePuzzle';
import { LichessConnectCard } from '../components/LichessConnect';
import { CORE_THEMES, themeName } from '../lib/themes';
import { lichessApi, syncLichess, useLichess, type LichessPuzzleAndGame } from '../lib/lichess';
import type { Puzzle } from '../lib/types';

const DIFFICULTIES = [
  { v: 'easier', l: 'Leichter' },
  { v: 'normal', l: 'Normal' },
  { v: 'harder', l: 'Schwerer' },
];

/** Lichess-Aufgabe in das Format des Schachateliers bringen (Stellung vor dem Gegnerzug + Lösung) */
export function lichessToPuzzle(p: LichessPuzzleAndGame): Puzzle | null {
  try {
    const c = new Chess();
    const sans = p.game.pgn.split(/\s+/).filter(Boolean).slice(0, p.puzzle.initialPly + 1);
    let last = null;
    for (const s of sans) last = c.move(s);
    if (!last) return null;
    return {
      id: p.puzzle.id,
      fen: last.before,
      moves: [last.from + last.to + (last.promotion ?? ''), ...p.puzzle.solution],
      rating: p.puzzle.rating,
      themes: p.puzzle.themes,
      openings: [],
    };
  } catch {
    return null;
  }
}

export default function LichessPuzzles() {
  const phase = useLichess((s) => s.phase);
  const account = useLichess((s) => s.account);
  const [angle, setAngle] = useState('mix');
  const [difficulty, setDifficulty] = useState('normal');
  const [rated, setRated] = useState(true);
  const [queue, setQueue] = useState<Puzzle[]>([]);
  const [current, setCurrent] = useState<Puzzle | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [rating, setRating] = useState<number | null>(null);
  const [last, setLast] = useState<{ win: boolean; diff: number | null } | null>(null);
  const [session, setSession] = useState({ solved: 0, failed: 0, diff: 0 });
  const loadKey = useRef('');

  useEffect(() => {
    if (account?.perfs.puzzle?.rating && rating === null) setRating(account.perfs.puzzle.rating);
  }, [account, rating]);

  const load = useCallback(async (a: string, d: string) => {
    setLoading(true);
    setError('');
    const key = `${a}:${d}:${Date.now()}`;
    loadKey.current = key;
    try {
      const r = await lichessApi.puzzles(a, d, 12);
      if (loadKey.current !== key) return;
      const list = (r.puzzles ?? []).map(lichessToPuzzle).filter((p): p is Puzzle => !!p);
      if (!list.length) setError('Lichess hat gerade keine Aufgaben für diese Auswahl geliefert.');
      setCurrent(list[0] ?? null);
      setQueue(list.slice(1));
      setLast(null);
    } catch (e) {
      if (loadKey.current === key) setError((e as Error).message);
    } finally {
      if (loadKey.current === key) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (phase === 'on') void load(angle, difficulty);
  }, [phase, angle, difficulty, load]);

  const submit = useCallback(
    (p: Puzzle, win: boolean) => {
      lichessApi
        .solvePuzzles(angle, [{ id: p.id, win, rated }])
        .then((r) => {
          const round = r.rounds?.find((x) => x.id === p.id);
          const diff = rated && typeof round?.ratingDiff === 'number' ? round.ratingDiff : null;
          if (r.glicko?.rating) setRating(Math.round(r.glicko.rating));
          setLast({ win, diff });
          setSession((s) => ({ solved: s.solved + (win ? 1 : 0), failed: s.failed + (win ? 0 : 1), diff: s.diff + (diff ?? 0) }));
        })
        .catch((e: Error) => {
          setLast({ win, diff: null });
          toast({ icon: '!', title: 'Ergebnis nicht an Lichess gesendet', text: e.message });
        });
    },
    [angle, rated],
  );

  const pz = usePuzzle(current, {
    // Tipp oder Lösung zeigen zählt ehrlich als nicht gelöst
    onResult: (win, usedHint) => current && submit(current, win && !usedHint),
  });

  const next = () => {
    if (queue.length) {
      setCurrent(queue[0]);
      setQueue(queue.slice(1));
      setLast(null);
      if (queue.length < 3) {
        // im Hintergrund nachladen
        lichessApi
          .puzzles(angle, difficulty, 10)
          .then((r) => setQueue((q) => [...q, ...(r.puzzles ?? []).map(lichessToPuzzle).filter((p): p is Puzzle => !!p)]))
          .catch(() => {});
      }
    } else void load(angle, difficulty);
  };

  if (phase !== 'on') {
    return (
      <div className="page" style={{ maxWidth: 720 }}>
        <div className="page-header">
          <div>
            <h1>Lichess-Aufgaben</h1>
            <p>Gewertete Aufgaben direkt von Lichess – das Ergebnis zählt für deine Lichess-Wertung.</p>
          </div>
        </div>
        {phase === 'unknown' ? <div className="card empty"><span className="spinner" /></div> : <LichessConnectCard />}
      </div>
    );
  }

  const done = pz.status === 'solved';

  return (
    <div className="page page-wide">
      <div className="board-layout">
        <div className="board-col">
          <div className="board-size no-eval">
            <Board
              fen={pz.fen}
              orientation={pz.userColor}
              movable={pz.movable}
              lastMove={pz.lastMove}
              check={pz.check}
              onMove={pz.onMove}
              shapes={pz.shapes}
              highlight={pz.highlight}
              onNavigate={(d) => pz.navigate(d)}
            />
          </div>
        </div>
        <div className="side-panel">
          <div className="card col" style={{ gap: 10 }}>
            <div className="spread">
              <h2 style={{ fontSize: 19 }}>Lichess-Aufgaben</h2>
              <button className="btn btn-sm btn-ghost" onClick={() => void syncLichess(true)} title="Wertung neu laden">
                <Icon name="refresh" />
              </button>
            </div>
            <div className="row" style={{ gap: 18 }}>
              <div className="stat">
                <span className="l">Lichess-Aufgabenwertung</span>
                <span className="v">{rating ?? '–'}</span>
              </div>
              <div className="stat">
                <span className="l">Diese Sitzung</span>
                <span className="v" style={{ fontSize: 20 }}>
                  {session.solved}/{session.solved + session.failed}
                </span>
                {rated && session.diff !== 0 && (
                  <span className={`d ${session.diff > 0 ? 'up' : 'down'}`}>
                    {session.diff > 0 ? '+' : ''}
                    {session.diff}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="card col" style={{ gap: 8 }}>
            {loading && !current ? (
              <div className="row" style={{ gap: 8 }}>
                <span className="spinner" /> Lade Aufgaben von Lichess …
              </div>
            ) : error ? (
              <div className="small" style={{ color: 'var(--red)' }}>{error}</div>
            ) : current ? (
              <>
                <div className="spread">
                  <b>{pz.userColor === 'white' ? 'Weiß' : 'Schwarz'} am Zug</b>
                  <span className="badge gray">{current.rating}</span>
                </div>
                <div className="small muted">
                  {pz.status === 'intro'
                    ? 'Gleich geht’s los …'
                    : pz.status === 'playing'
                      ? 'Finde den besten Zug.'
                      : pz.status === 'wrong'
                        ? 'Nicht ganz – die Aufgabe zählt als nicht gelöst. Du kannst trotzdem weitersuchen.'
                        : pz.status === 'viewing'
                          ? 'Lösung wird gezeigt …'
                          : pz.failed
                            ? 'Gelöst, aber nicht im ersten Anlauf.'
                            : 'Richtig gelöst!'}
                </div>
                {last && (
                  <div className={`small ${last.win ? 'up' : 'down'}`} style={{ fontWeight: 700 }}>
                    {last.win ? 'Gelöst' : 'Nicht gelöst'}
                    {last.diff !== null ? ` · ${last.diff >= 0 ? '+' : ''}${last.diff}` : rated ? '' : ' · ungewertet'}
                  </div>
                )}
                {done && (
                  <div className="tiny dim">
                    Themen: {current.themes.map(themeName).join(', ')} ·{' '}
                    <a href={`https://lichess.org/training/${current.id}`} target="_blank" rel="noreferrer">
                      auf Lichess
                    </a>
                  </div>
                )}
                <div className="board-controls">
                  {!done ? (
                    <>
                      <button className="btn" onClick={pz.hint} disabled={pz.status !== 'playing' && pz.status !== 'wrong'}>
                        <Icon name="bulb" /> Tipp
                      </button>
                      <button className="btn" onClick={pz.showSolution} disabled={pz.status === 'intro'}>
                        <Icon name="eye" /> Lösung
                      </button>
                    </>
                  ) : (
                    <button className="btn btn-primary wide" onClick={next}>
                      <Icon name="right" /> Nächste Aufgabe
                    </button>
                  )}
                </div>
                <p className="tiny dim">Ein Tipp oder die Lösung zählt – wie auf Lichess – als nicht gelöst.</p>
              </>
            ) : null}
          </div>

          <div className="card col" style={{ gap: 12 }}>
            <div>
              <div className="small muted" style={{ marginBottom: 6 }}>
                Schwierigkeit
              </div>
              <Seg value={difficulty} options={DIFFICULTIES} onChange={setDifficulty} />
            </div>
            <div>
              <div className="small muted" style={{ marginBottom: 6 }}>
                Thema
              </div>
              <select className="input" value={angle} onChange={(e) => setAngle(e.target.value)}>
                <option value="mix">Gemischt (empfohlen)</option>
                {CORE_THEMES.map((t) => (
                  <option key={t} value={t}>
                    {themeName(t)}
                  </option>
                ))}
              </select>
            </div>
            <div className="spread">
              <div>
                <div style={{ fontWeight: 600 }}>Gewertet</div>
                <div className="tiny muted">Ergebnis verändert deine Lichess-Wertung</div>
              </div>
              <Toggle on={rated} onChange={setRated} />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
