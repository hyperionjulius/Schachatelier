import { useEffect, useMemo, useState } from 'react';
import Icon from '../components/Icon';
import { LineChart } from '../components/ui';
import { isTrackedTheme, useStore } from '../lib/store';
import { CORE_THEMES, THEMES } from '../lib/themes';
import { loadIndex } from '../lib/puzzles';
import { navigate } from '../lib/router';
import { isDue } from '../lib/srs';

export function themeStrengths(stats: Record<string, { att: number; win: number }>, min = 4) {
  return Object.entries(stats)
    .filter(([t, s]) => isTrackedTheme(t) && THEMES[t] && s.att >= min)
    .map(([t, s]) => ({ theme: t, rate: s.win / s.att, att: s.att }))
    .sort((a, b) => a.rate - b.rate);
}

export default function Puzzles() {
  const rating = useStore((s) => s.puzzleRating);
  const history = useStore((s) => s.ratingHistory);
  const log = useStore((s) => s.puzzleLog);
  const retry = useStore((s) => s.retry);
  const mistakes = useStore((s) => s.mistakes);
  const stats = useStore((s) => s.themeStats);
  const storm = useStore((s) => s.storm);
  const [index, setIndex] = useState<{ themes: Record<string, number> } | null>(null);
  const [filter, setFilter] = useState<'alle' | 'motiv' | 'matt' | 'phase'>('alle');

  useEffect(() => {
    void loadIndex().then(setIndex);
  }, []);

  const weak = themeStrengths(stats).slice(0, 3);
  const dueMistakes = mistakes.filter((m) => isDue(m.card)).length;
  const today = log.filter((p) => Date.now() - p.t < 86_400_000);
  const winRate = log.length ? Math.round((log.filter((p) => p.win).length / log.length) * 100) : 0;

  const themeList = useMemo(() => {
    const keys = Object.keys(THEMES).filter((t) => (index?.themes[t] ?? 0) >= 20 && !['short', 'long', 'veryLong', 'oneMove', 'master', 'masterVsMaster', 'superGM', 'collinearMove', 'equality'].includes(t));
    return keys
      .filter((t) => filter === 'alle' || THEMES[t].group === filter)
      .sort((a, b) => (CORE_THEMES.indexOf(a) + 1 || 99) - (CORE_THEMES.indexOf(b) + 1 || 99));
  }, [index, filter]);

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1>Aufgaben</h1>
          <p>Über 30.000 echte Stellungen aus der Lichess-Datenbank – immer passend zu deinem Niveau.</p>
        </div>
      </div>

      <div className="split split-hero">
        <div className="hero" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="row">
            <div className="tile icon-box" style={{ background: 'rgba(129,195,90,.18)', color: 'var(--accent)', padding: 0, border: 0 }}>
              <Icon name="puzzle" size={24} />
            </div>
            <div>
              <div className="small muted">Deine Taktikwertung</div>
              <div style={{ fontSize: 40, fontWeight: 800, lineHeight: 1, fontFamily: 'var(--font-display)' }}>
                {Math.round(rating.r)}
                <span className="small dim" style={{ fontSize: 14, marginLeft: 8, fontWeight: 500 }}>
                  ±{Math.round(rating.rd)}
                </span>
              </div>
            </div>
          </div>
          <p className="muted small">Die Aufgaben passen sich automatisch an: Löst du sicher, wird es schwerer – patzt du, wird es leichter.</p>
          <div className="row wrap">
            <button className="btn btn-primary btn-lg" onClick={() => navigate('/puzzles/train')}>
              <Icon name="play" /> Training starten
            </button>
            <button className="btn btn-lg" onClick={() => navigate('/puzzles/train?mode=daily')}>
              <Icon name="sparkle" size={16} /> Tagesaufgabe
            </button>
          </div>
          <div className="row wrap small muted" style={{ gap: 18 }}>
            <span>
              Heute: <b style={{ color: 'var(--text)' }}>{today.length}</b>
            </span>
            <span>
              Gesamt: <b style={{ color: 'var(--text)' }}>{log.length}</b>
            </span>
            <span>
              Erfolgsquote: <b style={{ color: 'var(--text)' }}>{winRate}%</b>
            </span>
          </div>
        </div>
        <div className="card">
          <div className="spread" style={{ marginBottom: 8 }}>
            <h3>Wertungsverlauf</h3>
            <span className="tiny dim">letzte {Math.min(history.length, 60)} Tage</span>
          </div>
          <LineChart data={history.slice(-60).map((h) => h.r)} height={150} labels={history.length ? [new Date(history[Math.max(0, history.length - 60)].t).toLocaleDateString('de-DE'), 'heute'] : undefined} />
        </div>
      </div>

      <div className="grid grid-4 section">
        <div className="tile" onClick={() => navigate('/storm')}>
          <div className="icon-box" style={{ background: 'var(--panel-2)', border: '1px solid var(--line-2)', color: 'var(--text-2)' }}>
            <Icon name="zap" size={18} />
          </div>
          <h3>Aufgaben-Sturm</h3>
          <p className="small muted">3 Minuten, so viele Aufgaben wie möglich. Rekord: {storm.best}</p>
        </div>
        <div className="tile" onClick={() => navigate('/puzzles/train?mode=retry')}>
          <div className="icon-box" style={{ background: 'var(--panel-2)', border: '1px solid var(--line-2)', color: 'var(--text-2)' }}>
            <Icon name="repeat" size={18} />
          </div>
          <h3>Wiederholen</h3>
          <p className="small muted">{retry.length ? `${retry.length} verpatzte Aufgaben warten.` : 'Aktuell nichts zu wiederholen.'}</p>
        </div>
        <div className="tile" onClick={() => navigate('/mistakes')}>
          <div className="icon-box" style={{ background: 'var(--panel-2)', border: '1px solid var(--line-2)', color: 'var(--text-2)' }}>
            <Icon name="refresh" size={18} />
          </div>
          <h3>Meine Partiefehler</h3>
          <p className="small muted">{mistakes.length ? `${dueMistakes} fällig · ${mistakes.length} gesammelt` : 'Fehler aus deinen Partien werden hier zu Aufgaben.'}</p>
        </div>
        <div className="tile" onClick={() => navigate('/coordinates')}>
          <div className="icon-box" style={{ background: 'var(--panel-2)', border: '1px solid var(--line-2)', color: 'var(--text-2)' }}>
            <Icon name="grid" size={18} />
          </div>
          <h3>Koordinaten</h3>
          <p className="small muted">Felder blitzschnell erkennen – die Basis für Notation und Rechnen.</p>
        </div>
      </div>

      {weak.length > 0 && (
        <div className="section">
          <div className="section-title">
            <h2>Deine Baustellen</h2>
            <span className="small dim">aus deinen bisherigen Ergebnissen</span>
          </div>
          <div className="grid grid-3">
            {weak.map((w) => (
              <div key={w.theme} className="tile" onClick={() => navigate(`/puzzles/train?mode=theme&theme=${w.theme}`)}>
                <div className="spread">
                  <div className="icon-box" style={{ background: 'var(--panel-2)', border: '1px solid var(--line-2)', color: 'var(--text-2)' }}>
                    <Icon name="target" size={18} />
                  </div>
                  <span className="badge red">{Math.round(w.rate * 100)}%</span>
                </div>
                <h3>{THEMES[w.theme].name}</h3>
                <p className="small muted">{w.att} Versuche. Gezieltes Training bringt hier am meisten.</p>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="section">
        <div className="section-title">
          <h2>Nach Thema trainieren</h2>
          <div className="seg">
            {(['alle', 'motiv', 'matt', 'phase'] as const).map((f) => (
              <button key={f} className={filter === f ? 'on' : ''} onClick={() => setFilter(f)}>
                {{ alle: 'Alle', motiv: 'Motive', matt: 'Mattbilder', phase: 'Partiephasen' }[f]}
              </button>
            ))}
          </div>
        </div>
        <div className="grid grid-auto-sm">
          {themeList.map((t) => {
            const s = stats[t];
            const rate = s && s.att ? s.win / s.att : null;
            return (
              <div key={t} className="tile" onClick={() => navigate(`/puzzles/train?mode=theme&theme=${t}`)} title={THEMES[t].desc}>
                <div className="spread" style={{ gap: 8 }}>
                  <div style={{ fontWeight: 650 }}>{THEMES[t].name}</div>
                  {rate !== null && <span className={`badge ${rate >= 0.7 ? 'green' : rate >= 0.5 ? 'gold' : 'red'}`}>{Math.round(rate * 100)}%</span>}
                </div>
                <div className="tiny dim">{index?.themes[t]?.toLocaleString('de-DE')} Aufgaben</div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
