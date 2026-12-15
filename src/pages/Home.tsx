import { useEffect, useMemo, useState } from 'react';
import { Button, Icon, Page, PageHeader, navigate } from '../design/react/index.ts';
import MiniBoard from '../components/MiniBoard';
import { Ring } from '../components/ui';
import { streak, todayKey, userAccuracy, useStore } from '../lib/store';
import { dailyPuzzle } from '../lib/puzzles';
import { themeStrengths } from './Puzzles';
import { THEMES } from '../lib/themes';
import { allCourses } from '../lib/openings';
import { courseProgress, recommendedLevel } from './Openings';
import { currentLevel, isDone, LEVELS } from '../lib/path';
import { isDue } from '../lib/srs';
import type { Puzzle } from '../lib/types';
import { botById } from '../lib/bots';
import { Avatar, ResumeCard } from './Play';
import { LichessSummaryCard, mainPerfs } from '../components/LichessConnect';
import { PERF_LABEL, useLichess, useLichessReady } from '../lib/lichess';
import { opponentAvatar } from './Profile';

function greeting() {
  const h = new Date().getHours();
  if (h < 5) return 'Gute Nacht';
  if (h < 11) return 'Guten Morgen';
  if (h < 17) return 'Hallo';
  if (h < 22) return 'Guten Abend';
  return 'Gute Nacht';
}

interface Task {
  icon: 'repeat' | 'target' | 'puzzle' | 'book' | 'refresh' | 'bot';
  title: string;
  sub: string;
  link: string;
  minutes: number;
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

  const tasks = useMemo<Task[]>(() => {
    const out: Task[] = [];
    if (dueLines)
      out.push({
        icon: 'repeat',
        title: `${dueLines} Eröffnungslinien wiederholen`,
        sub: 'Verteilte Wiederholung – genau jetzt ist der richtige Zeitpunkt.',
        link: '/openings-train?course=all&mode=review',
        minutes: Math.max(2, Math.round(dueLines * 1.2)),
      });
    const nextMilestoneTheme = level.milestones.find((m) => m.id.startsWith('theme-') && !isDone(m, s));
    const themeTarget = weak && weak.rate < 0.6 ? weak.theme : nextMilestoneTheme ? nextMilestoneTheme.id.split('-')[1] : weak?.theme;
    if (themeTarget && THEMES[themeTarget])
      out.push({
        icon: 'target',
        title: `Gezieltes Training: ${THEMES[themeTarget].name}`,
        sub: weak?.theme === themeTarget ? `Deine aktuelle Schwachstelle (${Math.round(weak.rate * 100)}% gelöst).` : 'Nächster Meilenstein in deinem Lernpfad.',
        link: `/puzzles/train?mode=theme&theme=${themeTarget}`,
        minutes: 8,
      });
    else
      out.push({
        icon: 'puzzle',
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
          icon: 'book',
          title: `Neue Linie: ${line.name}`,
          sub: `${candidate.name} · mit Erklärungen zu jedem Zug`,
          link: `/openings-train?course=${candidate.id}&mode=learn&line=${line.id}`,
          minutes: 4,
        });
    }
    if (dueMistakes)
      out.push({
        icon: 'refresh',
        title: `${dueMistakes} eigene Partiefehler`,
        sub: 'Stellungen aus deinen Partien, in denen du danebengegriffen hast.',
        link: '/mistakes',
        minutes: 4,
      });
    out.push({
      icon: 'bot',
      title: 'Partie gegen Coach Theo',
      sub: `Spielt auf deinem Niveau (~${Math.round(s.playElo.r)}) – mit Lernmodus.`,
      link: '/play/coach?color=random&tc=none&assist=1',
      minutes: 15,
    });
    return out.slice(0, 5);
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

  const recent = s.games.slice(0, 4);

  return (
    <Page>
      <PageHeader
        title={`${greeting()}${s.profile.name ? `, ${s.profile.name}` : ''}`}
        subtitle={`${new Date().toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' })} · Stufe ${level.name}`}
      />
      <ResumeCard />
      <div className="hero home-hero">
        <div className="hero-text">
          <div className="eyebrow">Stufe {level.n}: {level.name}</div>
          <p className="text-label muted sa-mt-6" style={{ maxWidth: 500 }}>
            {lvl.total - lvl.done > 0 ? `Noch ${lvl.total - lvl.done} Meilensteine bis zur nächsten Stufe.` : 'Alle Meilensteine dieser Stufe erreicht.'}
          </p>
          <div className="btn-row hero-actions sa-mt-16">
            <Button variant="primary" icon="bot" onClick={() => navigate('/play')}>
              Spielen
            </Button>
            <Button icon="chart" onClick={() => navigate('/analysis')}>
              Analyse
            </Button>
            <Button variant="ghost" icon="eye" onClick={() => navigate('/blindfold')}>
              Blindschach
            </Button>
          </div>
        </div>
        <div className="hero-stats">
          <div className="cluster">
            <Ring value={today.xp / s.settings.dailyGoal} size={68} stroke={5} color="var(--accent)">
              <div className="sa-ring-val num">{today.xp}</div>
              <div className="sa-ring-sub muted num">/{s.settings.dailyGoal}</div>
            </Ring>
            <div>
              <div className="text-xs muted">Tagesziel</div>
              <div className="text-label sa-semibold num">
                {today.xp}/{s.settings.dailyGoal} XP
              </div>
            </div>
          </div>
          <div className="sa-hero-sep" aria-hidden="true" />
          <div className="cluster">
            <div className={`list-lead ${st ? 'sa-lead-gold' : ''}`}>
              <Icon name="flame" size={20} />
            </div>
            <div>
              <div className="sa-streak-num num">{st}</div>
              <div className="text-xs muted">{st === 1 ? 'Tag in Folge' : 'Tage in Folge'}</div>
            </div>
          </div>
        </div>
      </div>

      {!s.profile.onboarded && s.puzzleLog.length < 5 && (
        <div className="card spread sa-onboard-banner">
          <div className="cluster">
            <Icon name="target" size={18} className="sa-text-accent" />
            <span className="text-sm muted">Optional: Spielstärke in 10 Aufgaben einstufen</span>
          </div>
          <div className="btn-row">
            <Button size="sm" onClick={() => navigate('/onboarding')}>
              Einstufen
            </Button>
            <Button variant="ghost" size="sm" onClick={() => useStore.getState().setProfile({ onboarded: true })}>
              Ausblenden
            </Button>
          </div>
        </div>
      )}

      <div className="kpi-strip section">
        <div className="stat is-clickable" onClick={() => navigate('/puzzles')}>
          <span className="l">Wertung</span>
          <span className="v">{Math.round(s.puzzleRating.r)}</span>
          <span className={`d ${ratingDelta >= 0 ? 'up' : 'down'}`}>
            {ratingDelta >= 0 ? '+' : '−'}
            {Math.abs(ratingDelta)} in 7 Tagen
          </span>
        </div>
        <div className="stat is-clickable" onClick={() => navigate('/puzzles')}>
          <span className="l">Gelöste Aufgaben</span>
          <span className="v">{solvedTotal}</span>
          <span className="d muted">Heute: {today.puzzles}</span>
        </div>
        <div className="stat is-clickable" onClick={() => navigate('/openings')}>
          <span className="l">Eröffnungslinien</span>
          <span className="v">{learnedTotal}</span>
          <span className={`d ${dueLines ? 'text-warning' : 'muted'}`}>
            {dueLines ? `${dueLines} fällig` : 'aktuell'}
          </span>
        </div>
        <div className="stat is-clickable" onClick={() => navigate('/games')}>
          <span className="l">Partien</span>
          <span className="v">{s.games.length}</span>
          <span className="d muted">Spielstärke {Math.round(s.playElo.r)}</span>
        </div>
        <LichessKpi />
      </div>

      <div className="split split-main section">
        <div className="stack">
          <div>
            <div className="section-head">
              <h2>Dein Plan für heute</h2>
              <span className="text-xs muted num">≈ {tasks.reduce((n, t) => n + t.minutes, 0)} Min.</span>
            </div>
            <div className="list is-boxed">
              {tasks.map((t, i) => (
                <button key={i} type="button" className="list-row" onClick={() => navigate(t.link)}>
                  <span className="list-lead is-accent">
                    <Icon name={t.icon} size={20} />
                  </span>
                  <span className="list-body">
                    <span className="list-title">{t.title}</span>
                    <span className="list-meta">{t.sub}</span>
                  </span>
                  <span className="list-trail">
                    <span className="plan-min num">{t.minutes} Min.</span>
                    <Icon name="right" size={20} />
                  </span>
                </button>
              ))}
            </div>
          </div>

          <div className="card">
            <div className="section-head">
              <h2>Dein Lernpfad</h2>
              <Button variant="ghost" size="sm" onClick={() => navigate('/path')}>
                Alle Stufen <Icon name="right" size={16} />
              </Button>
            </div>
            <div className="level-path">
              {LEVELS.map((l, i) => (
                <div key={l.n} style={{ display: 'contents' }}>
                  {i > 0 && <div className={`level-link ${i <= lvl.index ? 'done' : ''}`} />}
                  <div className={`level-node ${i < lvl.index ? 'done' : i === lvl.index ? 'current' : ''}`}>
                    <div className="dot">{l.n}</div>
                    {l.name}
                  </div>
                </div>
              ))}
            </div>
            <p className="text-sm muted sa-my-12">{level.desc}</p>
            <div className="col">
              {level.milestones
                .filter((m) => !isDone(m, s))
                .slice(0, 4)
                .map((m) => {
                  const [a, b] = m.progress(s);
                  return (
                    <div key={m.id} className="milestone" onClick={() => navigate(m.link)}>
                      <div className="check" />
                      <div className="grow">
                        <div className="title text-sm sa-semibold">{m.label}</div>
                        {b > 1 && (
                          <div className="progress sa-mt-6">
                            <span style={{ width: `${(a / b) * 100}%` }} />
                          </div>
                        )}
                      </div>
                      <span className="text-xs muted num">{b > 1 ? `${a}/${b}` : m.hint}</span>
                    </div>
                  );
                })}
            </div>
          </div>
        </div>

        <div className="stack">
          <LichessSummaryCard />
          {daily && (
            <button type="button" className="card sa-daily-card" onClick={() => navigate('/puzzles/train?mode=daily')}>
              <div className="card-head">
                <div className="cluster">
                  <Icon name="sparkle" size={18} className="text-warning" />
                  <span className="card-title">Tagesaufgabe</span>
                </div>
                <span className="badge">{daily.rating}</span>
              </div>
              <MiniBoard fen={daily.fen} orientation={daily.fen.split(' ')[1] === 'w' ? 'black' : 'white'} />
              <div className="text-sm muted sa-mt-8">
                {daily.fen.split(' ')[1] === 'w' ? 'Schwarz' : 'Weiß'} am Zug – findest du die Lösung?
              </div>
            </button>
          )}

          <div className="card">
            <div className="card-head">
              <span className="card-title">Aktivität</span>
              <span className="text-xs muted">14 Wochen</span>
            </div>
            <div className="sa-heat-grid">
              {heat.map((d) => {
                const lvlIdx =
                  d.xp === 0 ? 0 : d.xp < 40 ? 1 : d.xp < s.settings.dailyGoal ? 2 : 3;
                return (
                  <div
                    key={d.key}
                    title={`${d.key}: ${d.xp} XP`}
                    className={`sa-heat-cell is-l${lvlIdx}`}
                  />
                );
              })}
            </div>
          </div>

          <button type="button" className="card" onClick={() => navigate('/blindfold')}>
            <div className="cluster">
              <span className="list-lead is-accent">
                <Icon name="eye" size={20} />
              </span>
              <span className="list-body">
                <span className="list-title">Blindschach</span>
                <span className="list-meta">Visualisierung &amp; Brettgedächtnis trainieren</span>
              </span>
              <Icon name="right" size={20} className="muted" />
            </div>
          </button>

          {recent.length > 0 && (
            <div className="card">
              <div className="card-head">
                <span className="card-title">Letzte Partien</span>
                <Button variant="ghost" size="sm" onClick={() => navigate('/games')}>
                  Alle
                </Button>
              </div>
              <div className="list">
                {recent.map((g) => {
                  const won = g.result !== '1/2-1/2' && (g.result === '1-0') === (g.userColor === 'white');
                  const isDraw = g.result === '1/2-1/2';
                  const dotClass = won ? 'is-success' : isDraw ? '' : 'is-danger';
                  const resultLabel = won ? 'Sieg' : isDraw ? 'Remis' : 'Niederlage';
                  const b = !g.source || g.source === 'bot' ? botById(g.botId, g.botElo) : opponentAvatar(g);
                  return (
                    <button key={g.id} type="button" className="list-row" onClick={() => navigate(`/review/${g.id}`)}>
                      <Avatar bot={b} />
                      <span className="list-body">
                        <span className="list-title">
                          {g.botName} <span className="muted num">({g.botElo})</span>
                        </span>
                        <span className="list-meta">
                          {userAccuracy(g) !== undefined ? `Genauigkeit ${userAccuracy(g)} %` : 'Noch nicht analysiert'}
                        </span>
                      </span>
                      <span className="list-trail">
                        <span className={`status-dot ${dotClass}`} aria-hidden="true" />
                        <span>{resultLabel}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </Page>
  );
}

/** Hauptwertung auf Lichess in der Kennzahlenleiste */
function LichessKpi() {
  const ready = useLichessReady();
  const account = useLichess((x) => x.account);
  if (!ready || !account) return null;
  const k = mainPerfs(account, 1)[0];
  const p = account.perfs[k];
  return (
    <div className="stat is-clickable" onClick={() => navigate('/lichess')} title="„?“ = vorläufige Wertung">
      <span className="l">Lichess {PERF_LABEL[k]}</span>
      <span className="v">
        {p?.rating ?? '–'}
        {p?.prov ? '?' : ''}
      </span>
      <span className={`d ${p?.prog ? (p.prog > 0 ? 'up' : 'down') : 'muted'}`}>
        {p?.prog ? `${p.prog > 0 ? '+' : '−'}${Math.abs(p.prog)} zuletzt` : `${p?.games ?? 0} gewertete Partien`}
      </span>
    </div>
  );
}
