import { useEffect, useId, useMemo, useState } from 'react';
import { Button, Icon, Page, PageHeader, QuickAccess, StatLine, navigate, type QuickItem } from '../design/react/index.ts';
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

const GROUP_LABEL: Record<string, string> = {
  motiv: 'Taktische Motive',
  matt: 'Mattbilder',
  phase: 'Partiephasen',
  ziel: 'Ziele',
  speziell: 'Besonderheiten',
  laenge: 'Länge',
};
const GROUP_ORDER = ['motiv', 'matt', 'phase', 'ziel', 'speziell'];

export default function Puzzles() {
  const rating = useStore((s) => s.puzzleRating);
  const log = useStore((s) => s.puzzleLog);
  const retry = useStore((s) => s.retry);
  const mistakes = useStore((s) => s.mistakes);
  const stats = useStore((s) => s.themeStats);
  const storm = useStore((s) => s.storm);
  const coordBest = useStore((s) => s.coordBest);
  const lichessReady = useLichessReady();
  const lichessPuzzle = useLichess((s) => s.account?.perfs.puzzle);

  const [index, setIndex] = useState<{ themes: Record<string, number> } | null>(null);
  const [daily, setDaily] = useState<Puzzle | null>(null);
  const [theme, setTheme] = useState('fork');
  const themeSelectId = useId();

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
  const winRate = log.length ? Math.round((log.filter((p) => p.win).length / log.length) * 100) : null;

  const groups = useMemo(() => {
    const keys = Object.keys(THEMES).filter((t) => (index?.themes[t] ?? 0) >= 20 && !EXCLUDED_THEMES.has(t));
    const sorted = keys.sort((a, b) => (CORE_THEMES.indexOf(a) + 1 || 99) - (CORE_THEMES.indexOf(b) + 1 || 99));
    return GROUP_ORDER.map((g) => ({ g, items: sorted.filter((t) => THEMES[t].group === g) })).filter((x) => x.items.length);
  }, [index]);

  const dailyOrientation: 'white' | 'black' = daily && daily.fen.split(' ')[1] === 'w' ? 'black' : 'white';
  const themeInfo = THEMES[theme];
  const themeStat = stats[theme];
  const themeRate = themeStat && themeStat.att ? Math.round((themeStat.win / themeStat.att) * 100) : null;

  const quickItems: QuickItem[] = [];
  if (dueMistakes > 0 || mistakes.length > 0) {
    quickItems.push({
      icon: 'refresh',
      title: 'Eigene Partiefehler',
      meta: dueMistakes ? 'Fällige Stellungen aus deinen Partien – mit Zugfolge' : `${mistakes.length} gesammelt · nichts fällig`,
      trail: dueMistakes ? <span className="badge is-warning">{dueMistakes}</span> : undefined,
      onSelect: () => navigate('/mistakes'),
    });
  }
  if (retry.length > 0) {
    quickItems.push({
      icon: 'repeat',
      title: 'Verpatzte Aufgaben wiederholen',
      meta: retry.length === 1 ? '1 Aufgabe wartet auf den zweiten Versuch' : `${retry.length} Aufgaben warten auf den zweiten Versuch`,
      trail: <span className="badge">{retry.length}</span>,
      onSelect: () => navigate('/puzzles/train?mode=retry'),
    });
  }
  quickItems.push({
    icon: 'sparkle',
    title: 'Tagesaufgabe',
    meta: daily ? `${dailyOrientation === 'white' ? 'Weiß' : 'Schwarz'} am Zug · Wertung ${daily.rating}` : 'wird geladen …',
    onSelect: () => navigate('/puzzles/train?mode=daily'),
  });
  if (quickItems.length < 3 && weak[0] && THEMES[weak[0].theme]) {
    quickItems.push({
      icon: 'target',
      title: `Baustelle: ${THEMES[weak[0].theme].name}`,
      meta: `${Math.round(weak[0].rate * 100)} % gelöst – gezielt üben`,
      onSelect: () => navigate(`/puzzles/train?mode=theme&theme=${weak[0].theme}`),
    });
  }

  return (
    <Page>
      <PageHeader title="Training" />

      <StatLine
        items={[
          { value: Math.round(rating.r), label: `Taktikwertung ±${Math.round(rating.rd)}` },
          winRate !== null && { value: `${winRate} %`, label: 'Trefferquote' },
          { value: `${todaySolved}/${today.length}`, label: 'heute gelöst' },
          lichessReady && { value: lichessPuzzle ? `${lichessPuzzle.rating}${lichessPuzzle.prov ? '?' : ''}` : '–', label: 'Lichess-Aufgaben' },
        ]}
      />

      <div className="split split-aside">
        <div className="stack">
          <QuickAccess
            icon="puzzle"
            title="Taktik auf deinem Niveau"
            meta={`Wertung ${Math.round(rating.r)} · Schwierigkeit passt sich an`}
            action={{ label: 'Starten', icon: 'play', onClick: () => navigate('/puzzles/train') }}
            items={quickItems}
          />

          <section className="card stack" aria-labelledby={`${themeSelectId}-h`}>
            <div className="card-head">
              <h2 className="card-title" id={`${themeSelectId}-h`}>
                Gezielt trainieren
              </h2>
              {themeRate !== null ? (
                <span className={`badge ${themeRate >= 70 ? 'is-success' : themeRate >= 50 ? 'is-warning' : 'is-danger'}`}>{themeRate} % gelöst</span>
              ) : null}
            </div>
            <div className="field">
              <label className="field-label" htmlFor={themeSelectId}>
                Motiv
              </label>
              <div className="sa-opponent-row">
                <select id={themeSelectId} className="select" value={theme} onChange={(e) => setTheme(e.target.value)} disabled={!index}>
                  {groups.map(({ g, items }) => (
                    <optgroup key={g} label={GROUP_LABEL[g] ?? g}>
                      {items.map((t) => (
                        <option key={t} value={t}>
                          {THEMES[t].name}
                          {index?.themes[t] ? ` (${index.themes[t].toLocaleString('de-DE')})` : ''}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
                <Button variant="primary" icon="play" onClick={() => navigate(`/puzzles/train?mode=theme&theme=${theme}`)} disabled={!themeInfo}>
                  Üben
                </Button>
              </div>
              {themeInfo ? <span className="field-help">{themeInfo.desc}</span> : null}
            </div>
            {weak.length > 0 && (
              <div className="field">
                <span className="field-label">Deine Baustellen</span>
                <div className="chip-row">
                  {weak.map((w) => (
                    <button key={w.theme} type="button" className="chip" onClick={() => navigate(`/puzzles/train?mode=theme&theme=${w.theme}`)}>
                      {THEMES[w.theme].name} <span className="muted num">{Math.round(w.rate * 100)} %</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </section>
        </div>

        <div className="stack">
          {daily && (
            <button type="button" className="card sa-daily-card only-desktop" onClick={() => navigate('/puzzles/train?mode=daily')}>
              <div className="card-head">
                <div className="cluster">
                  <Icon name="sparkle" size={18} className="muted" />
                  <span className="card-title">Tagesaufgabe</span>
                </div>
                <span className="badge num">{daily.rating}</span>
              </div>
              <MiniBoard fen={daily.fen} orientation={dailyOrientation} />
              <div className="text-sm muted sa-mt-8">{dailyOrientation === 'white' ? 'Weiß' : 'Schwarz'} am Zug – findest du die Lösung?</div>
            </button>
          )}

          <section className="section sa-play-more" aria-labelledby="sa-special-h">
            <div className="section-head">
              <h2 id="sa-special-h">Spezialtraining</h2>
            </div>
            <div className="list is-boxed">
              {[
                { icon: 'zap' as const, title: 'Sturm', meta: storm.best > 0 ? `Aufgaben gegen die Uhr · Rekord ${storm.best}` : 'Aufgaben gegen die Uhr', to: '/storm' },
                { icon: 'crown' as const, title: 'Endspiele', meta: 'Wichtige Endspiele gegen Stockfish', to: '/endgames' },
                { icon: 'target' as const, title: 'Koordinaten', meta: coordBest > 0 ? `Felder erkennen · Rekord ${coordBest}` : 'Felder schnell erkennen', to: '/coordinates' },
                { icon: 'eye' as const, title: 'Blindschach', meta: 'Visualisierung & Brettgedächtnis', to: '/blindfold' },
              ].map((r) => (
                <button key={r.to} type="button" className="list-row" onClick={() => navigate(r.to)}>
                  <span className="list-lead">
                    <Icon name={r.icon} size={20} />
                  </span>
                  <span className="list-body">
                    <span className="list-title">{r.title}</span>
                    <span className="list-meta">{r.meta}</span>
                  </span>
                  <span className="list-trail">
                    <Icon name="right" size={20} />
                  </span>
                </button>
              ))}
            </div>
          </section>
        </div>
      </div>
    </Page>
  );
}
