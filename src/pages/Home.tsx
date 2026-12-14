import { useEffect, useMemo, useState, type MouseEvent } from 'react';
import Icon from '../components/Icon';
import MiniBoard from '../components/MiniBoard';
import { streak, todayKey, userAccuracy, useStore } from '../lib/store';
import { navigate } from '../lib/router';
import { dailyPuzzle } from '../lib/puzzles';
import { themeStrengths } from './Puzzles';
import { THEMES } from '../lib/themes';
import { allCourses } from '../lib/openings';
import { courseProgress, recommendedLevel } from './Openings';
import { currentLevel, isDone, LEVELS } from '../lib/path';
import { isDue } from '../lib/srs';
import type { Puzzle } from '../lib/types';
import { gameLink } from './Game';
import { ResumeCard } from './Play';
import { LichessSummaryCard } from '../components/LichessConnect';

function greeting() {
  const h = new Date().getHours();
  if (h < 5) return 'Gute Nacht';
  if (h < 11) return 'Guten Morgen';
  if (h < 17) return 'Hallo';
  if (h < 22) return 'Guten Abend';
  return 'Gute Nacht';
}

interface Task {
  title: string;
  sub: string;
  link: string;
  minutes: number;
}

/** Echter Link (Mittelklick/neuer Tab geht weiter), normaler Klick wechselt ohne Neuladen */
function linkTo(to: string) {
  return {
    href: to,
    onClick: (e: MouseEvent) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
      e.preventDefault();
      navigate(to);
    },
  };
}

export default function Home() {
  const s = useStore();
  const [daily, setDaily] = useState<Puzzle | null>(null);
  useEffect(() => {
    void dailyPuzzle(s.puzzleRating.r).then(setDaily);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const today = s.days[todayKey()] ?? { xp: 0, puzzles: 0, lines: 0, games: 0 };
  const st = streak(s.days);
  const lvl = currentLevel(s);
  const level = LEVELS[lvl.index];
  const courses = allCourses();
  const dueLines = courses.reduce((n, c) => n + courseProgress(c, s.lines).due, 0);
  const dueMistakes = s.mistakes.filter((m) => isDue(m.card)).length;
  const weak = themeStrengths(s.themeStats)[0];
  const weekAgo = s.ratingHistory.filter((h) => Date.now() - h.t > 7 * 86_400_000).pop()?.r ?? s.ratingHistory[0]?.r ?? s.puzzleRating.r;
  const ratingDelta = Math.round(s.puzzleRating.r - weekAgo);
  const learnedTotal = Object.values(s.lines).filter((l) => l.learned).length;
  const solvedTotal = s.puzzleLog.filter((p) => p.win).length;
  const milestonesLeft = lvl.total - lvl.done;
  const active = s.activeGame;

  const tasks = useMemo<Task[]>(() => {
    const out: Task[] = [];
    if (dueLines)
      out.push({
        title: `${dueLines} Eröffnungslinien wiederholen`,
        sub: 'Verteilte Wiederholung – genau jetzt ist der richtige Zeitpunkt.',
        link: '/openings-train?course=all&mode=review',
        minutes: Math.max(2, Math.round(dueLines * 1.2)),
      });
    const nextMilestoneTheme = level.milestones.find((m) => m.id.startsWith('theme-') && !isDone(m, s));
    const themeTarget = weak && weak.rate < 0.6 ? weak.theme : nextMilestoneTheme ? nextMilestoneTheme.id.split('-')[1] : weak?.theme;
    if (themeTarget && THEMES[themeTarget])
      out.push({
        title: `Gezieltes Training: ${THEMES[themeTarget].name}`,
        sub: weak?.theme === themeTarget ? `Deine aktuelle Schwachstelle (${Math.round(weak.rate * 100)}% gelöst).` : 'Nächster Meilenstein in deinem Lernpfad.',
        link: `/puzzles/train?mode=theme&theme=${themeTarget}`,
        minutes: 8,
      });
    else
      out.push({
        title: '10 Aufgaben auf deinem Niveau',
        sub: `Taktikwertung ${Math.round(s.puzzleRating.r)} – die Schwierigkeit passt sich an.`,
        link: '/puzzles/train',
        minutes: 8,
      });
    // nächste neue Linie
    const rec = recommendedLevel(s.puzzleRating.r);
    const started = courses.filter((c) => courseProgress(c, s.lines).learned > 0 && courseProgress(c, s.lines).learned < c.lines.length);
    const candidate = started[0] ?? courses.find((c) => !c.custom && c.level === rec && courseProgress(c, s.lines).learned < c.lines.length);
    if (candidate) {
      const line = candidate.lines.find((l) => !s.lines[`${candidate.id}/${l.id}`]?.learned);
      if (line)
        out.push({
          title: `Neue Linie: ${line.name}`,
          sub: `${candidate.name} · mit Erklärungen zu jedem Zug`,
          link: `/openings-train?course=${candidate.id}&mode=learn&line=${line.id}`,
          minutes: 4,
        });
    }
    if (dueMistakes)
      out.push({
        title: `${dueMistakes} eigene Partiefehler`,
        sub: 'Stellungen aus deinen Partien, in denen du danebengegriffen hast.',
        link: '/mistakes',
        minutes: 4,
      });
    out.push({
      title: 'Partie gegen Coach Theo',
      sub: `Spielt auf deinem Niveau (~${Math.round(s.playElo.r)}) – mit Lernmodus.`,
      link: '/play/coach?color=random&tc=none&assist=1',
      minutes: 15,
    });
    return out.slice(0, 3);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dueLines, dueMistakes, weak?.theme, lvl.index, s.puzzleRating.r]);

  // Aktivität der letzten 14 Wochen
  const heat = useMemo(() => {
    const days: { key: string; xp: number }[] = [];
    for (let i = 7 * 14 - 1; i >= 0; i--) {
      const key = todayKey(Date.now() - i * 86_400_000);
      days.push({ key, xp: s.days[key]?.xp ?? 0 });
    }
    return days;
  }, [s.days]);

  const recent = s.games.slice(0, 5);
  const dailyToMove = daily ? (daily.fen.split(' ')[1] === 'w' ? 'Schwarz' : 'Weiß') : '';

  const resume = () => {
    if (!active) return;
    navigate(gameLink(active.botId, { color: active.userColor, tc: active.tc, assist: active.assist, course: active.courseId, resume: true }));
  };

  return (
    <div className="page">
      <header className="home-head">
        <div>
          <div className="date">{new Date().toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' })}</div>
          <h1>
            {greeting()}
            {s.profile.name ? `, ${s.profile.name}` : ''}.
          </h1>
          <p className="status">
            Stufe <b>{level.name}</b> · {today.xp}/{s.settings.dailyGoal} XP heute · {st} {st === 1 ? 'Tag' : 'Tage'} in Folge
          </p>
        </div>
        <div className="home-actions">
          {active ? (
            <button className="btn btn-primary" onClick={resume}>
              <Icon name="play" /> Fortsetzen
            </button>
          ) : (
            <button className="btn btn-primary" onClick={() => navigate('/play')}>
              <Icon name="play" /> Spielen
            </button>
          )}
          <button className="btn btn-ghost" onClick={() => navigate('/analysis')}>
            Analyse
          </button>
          <button className="btn btn-ghost" onClick={() => navigate('/openings')}>
            Eröffnungen
          </button>
        </div>
      </header>

      {!s.profile.onboarded && s.puzzleLog.length < 5 && (
        <div className="home-onboard">
          <span>Optional: Spielstärke in 10 Aufgaben einstufen.</span>
          <span className="row" style={{ gap: 4 }}>
            <button className="btn btn-sm" onClick={() => navigate('/onboarding')}>
              Einstufen
            </button>
            <button className="btn btn-ghost btn-sm" onClick={() => useStore.getState().setProfile({ onboarded: true })}>
              Ausblenden
            </button>
          </span>
        </div>
      )}

      <div className="home-grid">
        <div className="stack-lg">
          {active && <ResumeCard />}

          <section className="block">
            <div className="block-head">
              <h2>Heute</h2>
              <span className="meta">≈ {tasks.reduce((n, t) => n + t.minutes, 0)} Min</span>
            </div>
            <div className="hair-list">
              {tasks.map((t) => (
                <a key={t.link} className="hair-row" {...linkTo(t.link)}>
                  <div className="grow">
                    <div className="title">{t.title}</div>
                    <div className="sub">{t.sub}</div>
                  </div>
                  <span className="num hide-sm">{t.minutes} Min</span>
                  <Icon name="right" className="chev" />
                </a>
              ))}
            </div>
          </section>

          <section className="block">
            <div className="block-head">
              <h2>Letzte Partien</h2>
              {s.games.length > 0 && (
                <a className="btn btn-ghost btn-sm" {...linkTo('/games')}>
                  Alle ({s.games.length})
                </a>
              )}
            </div>
            {recent.length ? (
              <div className="hair-list">
                {recent.map((g) => {
                  const draw = g.result === '1/2-1/2';
                  const won = !draw && (g.result === '1-0') === (g.userColor === 'white');
                  const acc = userAccuracy(g);
                  return (
                    <a key={g.id} className="hair-row" {...linkTo(`/review/${g.id}`)}>
                      <span className={`lead ${g.userColor === 'white' ? 'w' : 'b'}`} aria-label={g.userColor === 'white' ? 'mit Weiß' : 'mit Schwarz'}>
                        {g.userColor === 'white' ? '♔' : '♚'}
                      </span>
                      <div className="grow">
                        <div className="title">
                          {g.botName} {g.botElo > 0 && <span className="dim">({g.botElo})</span>}
                        </div>
                        <div className="sub">{new Date(g.date).toLocaleDateString('de-DE', { day: 'numeric', month: 'short' })}</div>
                      </div>
                      <span className="num hide-sm" title="Genauigkeit">
                        {acc !== undefined ? `${acc}%` : '–'}
                      </span>
                      <span className={`result ${won ? 'win' : draw ? '' : 'loss'}`} style={{ minWidth: 86 }}>
                        {won ? 'Sieg' : draw ? 'Remis' : 'Niederlage'}
                      </span>
                    </a>
                  );
                })}
              </div>
            ) : (
              <p className="small muted" style={{ paddingTop: 14 }}>
                Noch keine Partien. Coach Theo spielt auf deinem Niveau und erklärt deine Fehler danach.
              </p>
            )}
          </section>

          <nav className="home-links" aria-label="Weitere Bereiche">
            <a {...linkTo('/path')}>
              Lernpfad · {level.name}
              {milestonesLeft > 0 ? `, noch ${milestonesLeft} Meilensteine` : ''}
              <Icon name="right" />
            </a>
            <a {...linkTo('/blindfold')}>
              Blindschach
              <Icon name="right" />
            </a>
          </nav>
        </div>

        <aside className="stack-lg">
          <div className="stat-row">
            <button type="button" className="stat" onClick={() => navigate('/puzzles')}>
              <span className="l">Wertung</span>
              <span className="v">{Math.round(s.puzzleRating.r)}</span>
              <span className={`d ${ratingDelta > 0 ? 'up' : ratingDelta < 0 ? 'down' : 'dim'}`}>
                {ratingDelta >= 0 ? '+' : '−'}
                {Math.abs(ratingDelta)} / 7 T
              </span>
            </button>
            <button type="button" className="stat" onClick={() => navigate('/puzzles')}>
              <span className="l">Gelöst</span>
              <span className="v">{solvedTotal}</span>
              <span className="d dim">heute {today.puzzles}</span>
            </button>
            <button type="button" className="stat" onClick={() => navigate('/openings')}>
              <span className="l">Linien</span>
              <span className="v">{learnedTotal}</span>
              <span className="d" style={{ color: dueLines ? 'var(--gold)' : 'var(--text-3)' }}>
                {dueLines ? `${dueLines} fällig` : 'aktuell'}
              </span>
            </button>
          </div>

          <LichessSummaryCard />

          {daily && (
            <section className="block">
              <div className="block-head">
                <h2>Tagesaufgabe</h2>
                <span className="meta">Wertung {daily.rating}</span>
              </div>
              <a className="daily-link block-body" {...linkTo('/puzzles/train?mode=daily')}>
                <MiniBoard fen={daily.fen} orientation={dailyToMove === 'Weiß' ? 'white' : 'black'} />
                <span className="spread small muted">
                  {dailyToMove} am Zug
                  <span className="row" style={{ gap: 4, color: 'var(--text)' }}>
                    Lösen <Icon name="right" size={14} />
                  </span>
                </span>
              </a>
            </section>
          )}

          <section className="block">
            <div className="block-head">
              <h2>Aktivität</h2>
              <span className="meta">14 Wochen</span>
            </div>
            <div className="heat block-body">
              {heat.map((d) => (
                <i
                  key={d.key}
                  title={`${d.key}: ${d.xp} XP`}
                  className={d.xp === 0 ? undefined : d.xp < 40 ? 'l1' : d.xp < s.settings.dailyGoal ? 'l2' : 'l3'}
                />
              ))}
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
}
