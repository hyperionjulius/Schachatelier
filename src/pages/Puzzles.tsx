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
      <div className="page-header">
        <div>
          <h1>Training &amp; Taktik</h1>
          <p>Adaptive Lichess-Aufgaben, Fehlerwiederholung und Spezialtraining an einem Ort.</p>
        </div>
        <button type="button" className="btn btn-primary" onClick={() => navigate('/puzzles/train')}>
          <Icon name="play" /> Taktik starten
        </button>
      </div>

      <div className="toolbar" style={{ marginBottom: 20 }}>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => navigate('/puzzles/train?mode=daily')}>
          <Icon name="sparkle" /> Tagesaufgabe
        </button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => navigate('/mistakes')}>
          <Icon name="refresh" /> Partiefehler
          {dueMistakes > 0 && <span className="badge gold">{dueMistakes}</span>}
        </button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => navigate('/storm')}>
          <Icon name="zap" /> Aufgaben-Sturm
          {storm.best > 0 && (
            <span className="tiny dim" style={{ fontVariantNumeric: 'tabular-nums' }}>
              ({storm.best})
            </span>
          )}
        </button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => navigate('/lichess/puzzles')}>
          <Icon name="globe" /> Lichess-Aufgaben (gewertet)
        </button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => navigate('/coordinates')}>
          <Icon name="grid" /> Koordinaten
        </button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => navigate('/endgames')}>
          <Icon name="crown" /> Endspiele
        </button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => navigate('/blindfold')}>
          <Icon name="eye" /> Blindschach
        </button>
      </div>

      <div className="kpi-strip" style={{ marginBottom: 36 }}>
        <div className="stat">
          <span className="l">Taktikwertung</span>
          <span className="v">
            {Math.round(rating.r)}
            <span className="tiny dim" style={{ fontWeight: 500, marginLeft: 6 }}>
              ±{Math.round(rating.rd)}
            </span>
          </span>
        </div>
        <div className="stat">
          <span className="l">Trefferquote</span>
          <span className="v">
            {winRate}%
            <span className="tiny dim" style={{ fontWeight: 500, marginLeft: 6 }}>
              {log.length} gesamt
            </span>
          </span>
        </div>
        <div className="stat">
          <span className="l">Heute gelöst</span>
          <span className="v">
            {todaySolved}
            <span className="tiny dim" style={{ fontWeight: 500, marginLeft: 6 }}>
              / {today.length} versucht
            </span>
          </span>
        </div>
        <div className="stat">
          <span className="l">Fällige Partiefehler</span>
          <span className="v">
            {dueMistakes}
            <span className="tiny dim" style={{ fontWeight: 500, marginLeft: 6 }}>
              {mistakes.length} gesammelt
            </span>
          </span>
        </div>
      </div>

      <div className="split split-side" style={{ gap: 32 }}>
        {/* Linke Spalte: Tagesaufgabe, Wiederholungen, Baustellen */}
        <div className="stack-lg">
          <section className="block">
            <div className="block-head">
              <h2>Tagesaufgabe</h2>
              {daily && <span className="meta">Wertung {daily.rating}</span>}
            </div>
            <div className="block-body col" style={{ gap: 12 }}>
              {daily ? (
                <>
                  <MiniBoard fen={daily.fen} orientation={dailyOrientation} />
                  <div className="spread" style={{ gap: 8 }}>
                    <span className="small muted">{dailyOrientation === 'white' ? 'Weiß' : 'Schwarz'} am Zug</span>
                    <button type="button" className="btn btn-sm" onClick={() => navigate('/puzzles/train?mode=daily')}>
                      Jetzt lösen <Icon name="right" />
                    </button>
                  </div>
                </>
              ) : (
                <div className="small muted" style={{ padding: '20px 0', textAlign: 'center' }}>
                  Tagesaufgabe wird geladen…
                </div>
              )}
            </div>
          </section>

          {retry.length > 0 && (
            <section className="block">
              <div className="block-head">
                <h2>Wiederholungen</h2>
                <span className="badge gold" style={{ fontVariantNumeric: 'tabular-nums' }}>
                  {retry.length}
                </span>
              </div>
              <div className="block-body col" style={{ gap: 10, alignItems: 'flex-start' }}>
                <p className="small muted" style={{ lineHeight: 1.45 }}>
                  {retry.length === 1
                    ? '1 verpatzte Aufgabe wartet auf einen zweiten Versuch.'
                    : `${retry.length} verpatzte Aufgaben warten auf einen zweiten Versuch.`}
                </p>
                <button type="button" className="btn btn-sm" onClick={() => navigate('/puzzles/train?mode=retry')}>
                  <Icon name="repeat" /> Jetzt wiederholen
                </button>
              </div>
            </section>
          )}

          {weak.length > 0 && (
            <section className="block">
              <div className="block-head">
                <h2>Baustellen</h2>
                <span className="meta">niedrigste Quote</span>
              </div>
              <div className="hair-list">
                {weak.map((w) => (
                  <div key={w.theme} className="hair-row">
                    <div className="grow">
                      <div className="title">{THEMES[w.theme].name}</div>
                      <div className="sub" style={{ fontVariantNumeric: 'tabular-nums' }}>
                        {w.att} Versuche · {Math.round(w.rate * 100)}%
                      </div>
                    </div>
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => navigate(`/puzzles/train?mode=theme&theme=${w.theme}`)}>
                      Üben
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>

        {/* Rechte Spalte: durchsuchbare Motivliste */}
        <section className="block">
          <div className="block-head" style={{ alignItems: 'center', flexWrap: 'wrap' }}>
            <h2>
              Nach Motiv trainieren{' '}
              <span className="meta" style={{ fontWeight: 500, marginLeft: 4 }}>
                {themeList.length} Motive
              </span>
            </h2>
            <div className="seg">
              {(['alle', 'motiv', 'matt', 'phase'] as const).map((f) => (
                <button key={f} type="button" className={filter === f ? 'on' : ''} onClick={() => setFilter(f)}>
                  {{ alle: 'Alle', motiv: 'Motive', matt: 'Mattbilder', phase: 'Phasen' }[f]}
                </button>
              ))}
            </div>
          </div>

          <div style={{ position: 'relative', margin: '14px 0 4px' }}>
            <Icon
              name="search"
              size={14}
              style={{
                position: 'absolute',
                left: 11,
                top: '50%',
                transform: 'translateY(-50%)',
                color: 'var(--text-3)',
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
              style={{ paddingLeft: 32 }}
            />
          </div>

          {themeList.length === 0 ? (
            <div className="small muted" style={{ padding: '28px 0', textAlign: 'center' }}>
              {index ? 'Kein passendes Motiv gefunden.' : 'Motive werden geladen…'}
            </div>
          ) : (
            <div className="hair-list">
              {themeList.map((t) => {
                const s = stats[t];
                const rate = s && s.att ? Math.round((s.win / s.att) * 100) : null;
                const count = index?.themes[t];
                return (
                  <div key={t} className="hair-row">
                    <div className="grow">
                      <div className="row" style={{ gap: 8, alignItems: 'baseline' }}>
                        <span className="title">{THEMES[t].name}</span>
                        {count !== undefined && (
                          <span className="tiny dim" style={{ fontVariantNumeric: 'tabular-nums' }}>
                            {count.toLocaleString('de-DE')}
                          </span>
                        )}
                      </div>
                      <div className="sub">{THEMES[t].desc}</div>
                    </div>

                    <div className="num" style={{ minWidth: 44, textAlign: 'right' }}>
                      {rate !== null ? (
                        <span style={{ color: rate >= 70 ? 'var(--accent)' : rate >= 50 ? 'var(--gold)' : 'var(--red)', fontWeight: 650 }}>{rate}%</span>
                      ) : (
                        <span className="dim">—</span>
                      )}
                    </div>

                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => navigate(`/puzzles/train?mode=theme&theme=${t}`)}>
                      Üben
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
