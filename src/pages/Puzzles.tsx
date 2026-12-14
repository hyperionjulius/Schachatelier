import { useEffect, useMemo, useState } from 'react';
import Icon from '../components/Icon';
import MiniBoard from '../components/MiniBoard';
import { isTrackedTheme, useStore } from '../lib/store';
import { CORE_THEMES, THEMES } from '../lib/themes';
import { dailyPuzzle, loadIndex } from '../lib/puzzles';
import { navigate } from '../lib/router';
import { isDue } from '../lib/srs';
import type { Puzzle } from '../lib/types';

export function themeStrengths(stats: Record<string, { att: number; win: number }>, min = 4) {
  return Object.entries(stats)
    .filter(([t, s]) => isTrackedTheme(t) && THEMES[t] && s.att >= min)
    .map(([t, s]) => ({ theme: t, rate: s.win / s.att, att: s.att }))
    .sort((a, b) => a.rate - b.rate);
}

const EXCLUDED_THEMES = new Set([
  'short',
  'long',
  'veryLong',
  'oneMove',
  'master',
  'masterVsMaster',
  'superGM',
  'collinearMove',
  'equality',
]);

export default function Puzzles() {
  const rating = useStore((s) => s.puzzleRating);
  const log = useStore((s) => s.puzzleLog);
  const retry = useStore((s) => s.retry);
  const mistakes = useStore((s) => s.mistakes);
  const stats = useStore((s) => s.themeStats);
  const storm = useStore((s) => s.storm);

  const [index, setIndex] = useState<{ themes: Record<string, number> } | null>(null);
  const [daily, setDaily] = useState<Puzzle | null>(null);
  const [filter, setFilter] = useState<'alle' | 'motiv' | 'matt' | 'phase'>('alle');
  const [query, setQuery] = useState('');
  const [now] = useState(() => Date.now());

  useEffect(() => {
    void loadIndex().then(setIndex);
  }, []);

  useEffect(() => {
    void dailyPuzzle(rating.r).then(setDaily);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const weak = useMemo(() => themeStrengths(stats).slice(0, 4), [stats]);
  const dueMistakes = useMemo(() => mistakes.filter((m) => isDue(m.card)).length, [mistakes]);
  const today = useMemo(() => log.filter((p) => now - p.t < 86_400_000), [log, now]);
  const todaySolved = useMemo(() => today.filter((p) => p.win).length, [today]);
  const winRate = log.length ? Math.round((log.filter((p) => p.win).length / log.length) * 100) : 0;

  const themeList = useMemo(() => {
    const q = query.trim().toLowerCase();
    const keys = Object.keys(THEMES).filter((t) => (index?.themes[t] ?? 0) >= 20 && !EXCLUDED_THEMES.has(t));
    return keys
      .filter((t) => filter === 'alle' || THEMES[t].group === filter)
      .filter((t) => {
        if (!q) return true;
        const info = THEMES[t];
        return info.name.toLowerCase().includes(q) || info.desc.toLowerCase().includes(q) || t.toLowerCase().includes(q);
      })
      .sort((a, b) => (CORE_THEMES.indexOf(a) + 1 || 99) - (CORE_THEMES.indexOf(b) + 1 || 99));
  }, [index, filter, query]);

  const dailyOrientation: 'white' | 'black' = daily && daily.fen.split(' ')[1] === 'w' ? 'black' : 'white';

  return (
    <div className="page">
      {/* Studio Header & Quick-Launch Bar */}
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: 14,
          paddingBottom: 18,
          borderBottom: '1px solid var(--line)',
          marginBottom: 18,
        }}
      >
        <div className="spread wrap" style={{ gap: 12, alignItems: 'flex-end' }}>
          <div>
            <h1 style={{ margin: 0 }}>Training &amp; Taktik</h1>
            <p className="small muted" style={{ margin: '4px 0 0' }}>
              Adaptive Lichess-Aufgaben, Fehlerwiederholung und Spezialtraining an einem Ort.
            </p>
          </div>
          <button type="button" className="btn btn-primary" onClick={() => navigate('/puzzles/train')}>
            <Icon name="play" size={15} /> Taktik starten
          </button>
        </div>

        <div className="row wrap" style={{ gap: 8 }}>
          <button type="button" className="btn btn-sm" onClick={() => navigate('/puzzles/train?mode=daily')}>
            <Icon name="sparkle" size={14} /> Tagesaufgabe
          </button>
          <button type="button" className="btn btn-sm" onClick={() => navigate('/mistakes')}>
            <Icon name="refresh" size={14} /> Partiefehler
            {dueMistakes > 0 && (
              <span className="badge gold" style={{ marginLeft: 4 }}>
                {dueMistakes}
              </span>
            )}
          </button>
          <button type="button" className="btn btn-sm" onClick={() => navigate('/storm')}>
            <Icon name="zap" size={14} /> Aufgaben-Sturm
            {storm.best > 0 && (
              <span className="tiny dim" style={{ marginLeft: 4, fontVariantNumeric: 'tabular-nums' }}>
                ({storm.best})
              </span>
            )}
          </button>
          <button type="button" className="btn btn-sm" onClick={() => navigate('/lichess/puzzles')}>
            <Icon name="globe" size={14} /> Lichess-Aufgaben (gewertet)
          </button>
          <button type="button" className="btn btn-sm" onClick={() => navigate('/coordinates')}>
            <Icon name="grid" size={14} /> Koordinaten
          </button>
          <button type="button" className="btn btn-sm" onClick={() => navigate('/endgames')}>
            <Icon name="crown" size={14} /> Endspiele
          </button>
          <button type="button" className="btn btn-sm" onClick={() => navigate('/blindfold')}>
            <Icon name="eye" size={14} /> Blindschach
          </button>
        </div>
      </div>

      {/* Flush KPI Strip */}
      <div className="kpi-strip" style={{ borderRadius: 10, overflow: 'hidden', marginBottom: 20 }}>
        <div>
          <div className="tiny muted">Taktikwertung</div>
          <div style={{ fontSize: 24, fontWeight: 750, lineHeight: 1.2, marginTop: 4, fontVariantNumeric: 'tabular-nums' }}>
            {Math.round(rating.r)}
            <span className="tiny dim" style={{ fontWeight: 500, marginLeft: 6 }}>
              ±{Math.round(rating.rd)}
            </span>
          </div>
        </div>
        <div>
          <div className="tiny muted">Trefferquote</div>
          <div style={{ fontSize: 24, fontWeight: 750, lineHeight: 1.2, marginTop: 4, fontVariantNumeric: 'tabular-nums' }}>
            {winRate}%
            <span className="tiny dim" style={{ fontWeight: 500, marginLeft: 6 }}>
              {log.length} gesamt
            </span>
          </div>
        </div>
        <div>
          <div className="tiny muted">Heute gelöst</div>
          <div style={{ fontSize: 24, fontWeight: 750, lineHeight: 1.2, marginTop: 4, fontVariantNumeric: 'tabular-nums' }}>
            {todaySolved}
            <span className="tiny dim" style={{ fontWeight: 500, marginLeft: 6 }}>
              / {today.length} versucht
            </span>
          </div>
        </div>
        <div>
          <div className="tiny muted">Fällige Partiefehler</div>
          <div style={{ fontSize: 24, fontWeight: 750, lineHeight: 1.2, marginTop: 4, fontVariantNumeric: 'tabular-nums' }}>
            {dueMistakes}
            <span className="tiny dim" style={{ fontWeight: 500, marginLeft: 6 }}>
              {mistakes.length} gesammelt
            </span>
          </div>
        </div>
      </div>

      {/* 2-Column Flush Studio Layout */}
      <div className="split split-side" style={{ gap: 20 }}>
        {/* Linke Spalte: Tagesaufgabe, Wiederholungs-Queue, Baustellen */}
        <div className="col" style={{ gap: 16 }}>
          {/* Tagesaufgabe */}
          <div
            style={{
              background: 'var(--panel)',
              border: '1px solid var(--line)',
              borderRadius: 10,
              overflow: 'hidden',
            }}
          >
            <div className="spread" style={{ padding: '12px 14px', borderBottom: '1px solid var(--line)' }}>
              <div className="row" style={{ gap: 8 }}>
                <Icon name="sparkle" size={15} style={{ color: 'var(--text-2)' }} />
                <h2 style={{ fontSize: 15, margin: 0 }}>Tagesaufgabe</h2>
              </div>
              {daily && (
                <span className="tiny muted" style={{ fontVariantNumeric: 'tabular-nums' }}>
                  Wertung {daily.rating}
                </span>
              )}
            </div>
            <div style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 12 }}>
              {daily ? (
                <>
                  <MiniBoard fen={daily.fen} orientation={dailyOrientation} />
                  <div className="spread" style={{ gap: 8 }}>
                    <span className="small muted">{dailyOrientation === 'white' ? 'Weiß' : 'Schwarz'} am Zug</span>
                    <button type="button" className="btn btn-primary btn-sm" onClick={() => navigate('/puzzles/train?mode=daily')}>
                      Jetzt lösen <Icon name="right" size={14} />
                    </button>
                  </div>
                </>
              ) : (
                <div className="small muted" style={{ padding: '20px 0', textAlign: 'center' }}>
                  Tagesaufgabe wird geladen…
                </div>
              )}
            </div>
          </div>

          {/* Wiederholungs-Queue */}
          {retry.length > 0 && (
            <div
              style={{
                background: 'var(--panel)',
                border: '1px solid var(--line)',
                borderRadius: 10,
                overflow: 'hidden',
              }}
            >
              <div className="spread" style={{ padding: '12px 14px', borderBottom: '1px solid var(--line)' }}>
                <div className="row" style={{ gap: 8 }}>
                  <Icon name="repeat" size={15} style={{ color: 'var(--text-2)' }} />
                  <h2 style={{ fontSize: 15, margin: 0 }}>Wiederholungs-Queue</h2>
                </div>
                <span className="badge gold" style={{ fontVariantNumeric: 'tabular-nums' }}>
                  {retry.length}
                </span>
              </div>
              <div style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
                <p className="small muted" style={{ margin: 0, lineHeight: 1.45 }}>
                  {retry.length === 1
                    ? '1 verpatzte Aufgabe wartet auf einen zweiten Versuch.'
                    : `${retry.length} verpatzte Aufgaben warten auf einen zweiten Versuch.`}
                </p>
                <button type="button" className="btn btn-sm" onClick={() => navigate('/puzzles/train?mode=retry')}>
                  <Icon name="repeat" size={14} /> Jetzt wiederholen
                </button>
              </div>
            </div>
          )}

          {/* Baustellen */}
          {weak.length > 0 && (
            <div
              style={{
                background: 'var(--panel)',
                border: '1px solid var(--line)',
                borderRadius: 10,
                overflow: 'hidden',
              }}
            >
              <div className="spread" style={{ padding: '12px 14px', borderBottom: '1px solid var(--line)' }}>
                <div className="row" style={{ gap: 8 }}>
                  <Icon name="target" size={15} style={{ color: 'var(--text-2)' }} />
                  <h2 style={{ fontSize: 15, margin: 0 }}>Baustellen</h2>
                </div>
                <span className="tiny dim">niedrigste Quote</span>
              </div>
              <div>
                {weak.map((w, idx) => (
                  <div
                    key={w.theme}
                    style={{
                      padding: '10px 14px',
                      borderTop: idx > 0 ? '1px solid var(--line)' : undefined,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 10,
                    }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div className="small" style={{ fontWeight: 650 }}>
                        {THEMES[w.theme].name}
                      </div>
                      <div className="tiny dim" style={{ fontVariantNumeric: 'tabular-nums' }}>
                        {w.att} Versuche · {Math.round(w.rate * 100)}%
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => navigate(`/puzzles/train?mode=theme&theme=${w.theme}`)}
                    >
                      Üben
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Rechte Spalte: Flush Searchable Theme Table */}
        <div
          style={{
            background: 'var(--panel)',
            border: '1px solid var(--line)',
            borderRadius: 10,
            overflow: 'hidden',
            minWidth: 0,
          }}
        >
          <div
            style={{
              padding: '12px 16px',
              borderBottom: '1px solid var(--line)',
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
            }}
          >
            <div className="spread wrap" style={{ gap: 10 }}>
              <div className="row" style={{ gap: 8 }}>
                <h2 style={{ fontSize: 15, margin: 0 }}>Nach Motiv trainieren</h2>
                <span className="tiny dim" style={{ fontVariantNumeric: 'tabular-nums' }}>
                  {themeList.length} Motive
                </span>
              </div>
              <div className="seg">
                {(['alle', 'motiv', 'matt', 'phase'] as const).map((f) => (
                  <button key={f} type="button" className={filter === f ? 'on' : ''} onClick={() => setFilter(f)}>
                    {{ alle: 'Alle', motiv: 'Motive', matt: 'Mattbilder', phase: 'Phasen' }[f]}
                  </button>
                ))}
              </div>
            </div>

            <div style={{ position: 'relative' }}>
              <Icon
                name="search"
                size={14}
                style={{
                  position: 'absolute',
                  left: 11,
                  top: '50%',
                  transform: 'translateY(-50%)',
                  color: 'var(--text-2)',
                  pointerEvents: 'none',
                }}
              />
              <input
                type="search"
                className="input"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Motiv suchen…"
                aria-label="Motiv suchen"
                style={{ paddingLeft: 32, height: 36, fontSize: 13 }}
              />
            </div>
          </div>

          {themeList.length === 0 ? (
            <div className="small muted" style={{ padding: '28px 16px', textAlign: 'center' }}>
              {index ? 'Kein passendes Motiv gefunden.' : 'Motive werden geladen…'}
            </div>
          ) : (
            <div>
              {themeList.map((t, idx) => {
                const s = stats[t];
                const rate = s && s.att ? Math.round((s.win / s.att) * 100) : null;
                const count = index?.themes[t];
                return (
                  <div
                    key={t}
                    style={{
                      padding: '10px 16px',
                      borderTop: idx > 0 ? '1px solid var(--line)' : undefined,
                      display: 'grid',
                      gridTemplateColumns: 'minmax(0, 1fr) auto auto',
                      alignItems: 'center',
                      gap: 12,
                    }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div className="row" style={{ gap: 8, alignItems: 'baseline' }}>
                        <span className="small" style={{ fontWeight: 650 }}>
                          {THEMES[t].name}
                        </span>
                        {count !== undefined && (
                          <span className="tiny dim" style={{ fontVariantNumeric: 'tabular-nums' }}>
                            {count.toLocaleString('de-DE')}
                          </span>
                        )}
                      </div>
                      <div
                        className="tiny muted"
                        style={{
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                          marginTop: 2,
                        }}
                      >
                        {THEMES[t].desc}
                      </div>
                    </div>

                    <div style={{ minWidth: 48, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                      {rate !== null ? (
                        <span className={`badge ${rate >= 70 ? 'green' : rate >= 50 ? 'gold' : 'red'}`}>{rate}%</span>
                      ) : (
                        <span className="tiny dim">—</span>
                      )}
                    </div>

                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => navigate(`/puzzles/train?mode=theme&theme=${t}`)}
                    >
                      Üben
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
