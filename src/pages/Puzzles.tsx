import { useEffect, useMemo, useState } from 'react';
import { Button, Icon, IconButton, Page, PageHeader, Seg, navigate } from '../design/react/index.ts';
import MiniBoard from '../components/MiniBoard';
import { isTrackedTheme, todayKey, useStore } from '../lib/store';
import { CORE_THEMES, THEMES } from '../lib/themes';
import { dailyPuzzle, loadIndex } from '../lib/puzzles';
import { isDue } from '../lib/srs';
import type { Puzzle } from '../lib/types';
import { useLichess, useLichessReady } from '../lib/lichess';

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
  const lichessReady = useLichessReady();
  const lichessPuzzle = useLichess((s) => s.account?.perfs.puzzle);
  const lichessRates = useStore((s) => s.settings.lichessPuzzles !== false);

  const [index, setIndex] = useState<{ themes: Record<string, number> } | null>(null);
  const [daily, setDaily] = useState<Puzzle | null>(null);
  const [filter, setFilter] = useState<'alle' | 'motiv' | 'matt' | 'phase'>('alle');
  const [query, setQuery] = useState('');

  useEffect(() => {
    void loadIndex().then(setIndex);
  }, []);

  useEffect(() => {
    void dailyPuzzle(rating.r).then(setDaily);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const weak = useMemo(() => themeStrengths(stats).slice(0, 4), [stats]);
  const dueMistakes = useMemo(() => mistakes.filter((m) => isDue(m.card)).length, [mistakes]);
  const todayStr = todayKey();
  const today = useMemo(() => log.filter((p) => todayKey(p.t) === todayStr), [log, todayStr]);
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
    <Page>
      <PageHeader
        title="Training"
        subtitle="Adaptive Lichess-Aufgaben, Fehlerwiederholung und Spezialtraining an einem Ort."
        actions={
          <Button variant="primary" icon="play" onClick={() => navigate('/puzzles/train')}>
            Taktik starten
          </Button>
        }
      />

      <div className="chip-row sa-mb-16">
        <button type="button" className="chip" onClick={() => navigate('/puzzles/train?mode=daily')}>
          <Icon name="sparkle" size={16} /> Tagesaufgabe
        </button>
        <button type="button" className="chip" onClick={() => navigate('/mistakes')}>
          <Icon name="refresh" size={16} /> Partiefehler
          {dueMistakes > 0 ? <span className="badge is-warning">{dueMistakes}</span> : null}
        </button>
        <button type="button" className="chip" onClick={() => navigate('/storm')}>
          <Icon name="zap" size={16} /> Sturm{storm.best > 0 ? ` (${storm.best})` : ''}
        </button>
        <button type="button" className="chip" onClick={() => navigate('/coordinates')}>
          <Icon name="target" size={16} /> Koordinaten
        </button>
        <button type="button" className="chip" onClick={() => navigate('/endgames')}>
          <Icon name="crown" size={16} /> Endspiele
        </button>
        <button type="button" className="chip" onClick={() => navigate('/blindfold')}>
          <Icon name="eye" size={16} /> Blindschach
        </button>
      </div>

      {/* KPI Strip */}
      <div className="kpi-strip sa-mb-16">
        <div className="stat">
          <span className="l">Taktikwertung</span>
          <span className="v">{Math.round(rating.r)}</span>
          <span className="d muted num">±{Math.round(rating.rd)}</span>
        </div>
        {lichessReady && (
          <div className="stat" title={lichessRates ? 'Gelöste Aufgaben werden gewertet an Lichess gemeldet' : 'Melden an Lichess ist im Aufgabentrainer ausgeschaltet'}>
            <span className="l">Lichess-Aufgabenwertung</span>
            <span className="v">{lichessPuzzle ? `${lichessPuzzle.rating}${lichessPuzzle.prov ? '?' : ''}` : '–'}</span>
            <span className="d muted">
              {lichessRates ? (lichessPuzzle?.games ? `${lichessPuzzle.games} gewertet` : 'wird beim Lösen gewertet') : 'Melden aus'}
            </span>
          </div>
        )}
        <div className="stat">
          <span className="l">Trefferquote</span>
          <span className="v">{winRate} %</span>
          <span className="d muted num">{log.length} gesamt</span>
        </div>
        <div className="stat">
          <span className="l">Heute gelöst</span>
          <span className="v">{todaySolved}</span>
          <span className="d muted num">/ {today.length} versucht</span>
        </div>
        <div className="stat">
          <span className="l">Fällige Partiefehler</span>
          <span className="v">{dueMistakes}</span>
          <span className="d muted num">{mistakes.length} gesammelt</span>
        </div>
      </div>

      {/* 2-Column Layout */}
      <div className="split split-side">
        <div className="stack">
          <div className="card stack">
            <div className="card-head">
              <div className="cluster">
                <Icon name="sparkle" size={18} className="muted" />
                <span className="card-title">Tagesaufgabe</span>
              </div>
              {daily && <span className="badge num">{daily.rating}</span>}
            </div>
            {daily ? (
              <>
                <MiniBoard fen={daily.fen} orientation={dailyOrientation} />
                <div className="spread">
                  <span className="text-sm muted">{dailyOrientation === 'white' ? 'Weiß' : 'Schwarz'} am Zug</span>
                  <Button variant="primary" size="sm" onClick={() => navigate('/puzzles/train?mode=daily')}>
                    Jetzt lösen <Icon name="right" size={16} />
                  </Button>
                </div>
              </>
            ) : (
              <div className="text-sm muted sa-chart-empty">Tagesaufgabe wird geladen…</div>
            )}
          </div>

          {retry.length > 0 && (
            <div className="card stack">
              <div className="card-head">
                <div className="cluster">
                  <Icon name="repeat" size={18} className="muted" />
                  <span className="card-title">Wiederholungs-Queue</span>
                </div>
                <span className="badge is-warning">{retry.length}</span>
              </div>
              <p className="text-sm muted">
                {retry.length === 1
                  ? '1 verpatzte Aufgabe wartet auf einen zweiten Versuch.'
                  : `${retry.length} verpatzte Aufgaben warten auf einen zweiten Versuch.`}
              </p>
              <Button size="sm" icon="repeat" onClick={() => navigate('/puzzles/train?mode=retry')}>
                Jetzt wiederholen
              </Button>
            </div>
          )}

          {weak.length > 0 && (
            <div className="card stack">
              <div className="card-head">
                <div className="cluster">
                  <Icon name="target" size={18} className="muted" />
                  <span className="card-title">Baustellen</span>
                </div>
                <span className="text-xs muted">niedrigste Quote</span>
              </div>
              <div className="list">
                {weak.map((w) => (
                  <div key={w.theme} className="list-row">
                    <span className="list-body">
                      <span className="list-title">{THEMES[w.theme].name}</span>
                      <span className="list-meta num">
                        {w.att} Versuche · {Math.round(w.rate * 100)} %
                      </span>
                    </span>
                    <span className="list-trail">
                      <Button variant="ghost" size="sm" onClick={() => navigate(`/puzzles/train?mode=theme&theme=${w.theme}`)}>
                        Üben
                      </Button>
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="card sa-panel-flush">
          <div className="sa-panel-head stack">
            <div className="spread wrap">
              <div className="cluster">
                <h2 className="card-title">Nach Motiv trainieren</h2>
                <span className="text-xs muted num">{themeList.length} Motive</span>
              </div>
              <Seg
                label="Motiv-Kategorie"
                value={filter}
                onChange={setFilter}
                options={[
                  { value: 'alle', label: 'Alle' },
                  { value: 'motiv', label: 'Motive' },
                  { value: 'matt', label: 'Mattbilder' },
                  { value: 'phase', label: 'Phasen' },
                ]}
              />
            </div>

            <div className="search-field">
              <Icon name="search" size={20} />
              <input
                type="search"
                className="input"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Motiv suchen…"
                aria-label="Motiv suchen"
              />
              {query ? <IconButton icon="x" label="Suche leeren" size="sm" onClick={() => setQuery('')} /> : null}
            </div>
          </div>

          {themeList.length === 0 ? (
            <div className="text-sm muted sa-chart-empty">
              {index ? 'Kein passendes Motiv gefunden.' : 'Motive werden geladen…'}
            </div>
          ) : (
            <div className="list is-boxed sa-list-flush">
              {themeList.map((t) => {
                const s = stats[t];
                const rate = s && s.att ? Math.round((s.win / s.att) * 100) : null;
                const count = index?.themes[t];
                return (
                  <div key={t} className="list-row">
                    <span className="list-body">
                      <span className="list-title">
                        {THEMES[t].name}{' '}
                        {count !== undefined ? <span className="text-xs muted num">{count.toLocaleString('de-DE')}</span> : null}
                      </span>
                      <span className="list-meta">{THEMES[t].desc}</span>
                    </span>
                    <span className="list-trail">
                      {rate !== null ? (
                        <span className={`badge ${rate >= 70 ? 'is-success' : rate >= 50 ? 'is-warning' : 'is-danger'}`}>{rate} %</span>
                      ) : (
                        <span className="text-xs muted">—</span>
                      )}
                      <Button variant="ghost" size="sm" onClick={() => navigate(`/puzzles/train?mode=theme&theme=${t}`)}>
                        Üben
                      </Button>
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </Page>
  );
}
