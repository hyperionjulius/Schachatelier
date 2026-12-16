import { useEffect, useMemo, useState } from 'react';
import { Button, Icon, Page, PageHeader, QuickAccess, StatLine, navigate } from '../design/react/index.ts';
import MiniBoard from '../components/MiniBoard';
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
  const lichessReady = useLichessReady();
  const lichessAccount = useLichess((x) => x.account);
  const lichessKey = lichessReady && lichessAccount ? mainPerfs(lichessAccount, 1)[0] : undefined;
  const lichessPerf = lichessKey ? lichessAccount?.perfs[lichessKey] : undefined;
  const [first, ...rest] = tasks;

  return (
    <Page>
      <PageHeader
        title={`${greeting()}${s.profile.name ? `, ${s.profile.name}` : ''}`}
        subtitle={`${new Date().toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' })} · Stufe ${level.n}: ${level.name}`}
      />

      <StatLine
        items={[
          { value: `${today.xp}/${s.settings.dailyGoal}`, label: 'XP heute', tone: today.xp >= s.settings.dailyGoal ? 'up' : undefined },
          { value: st, label: st === 1 ? 'Tag in Folge' : 'Tage in Folge' },
          {
            value: Math.round(s.puzzleRating.r),
            label: `Taktik (${ratingDelta >= 0 ? '+' : '−'}${Math.abs(ratingDelta)} in 7 Tagen)`,
            onClick: () => navigate('/puzzles'),
          },
          { value: Math.round(s.playElo.r), label: 'Spielstärke', onClick: () => navigate('/play') },
          { value: learnedTotal, label: dueLines ? `Linien · ${dueLines} fällig` : 'Linien gelernt', tone: dueLines ? 'warn' : undefined, onClick: () => navigate('/openings') },
          !!lichessKey && {
            value: `${lichessPerf?.rating ?? '–'}${lichessPerf?.prov ? '?' : ''}`,
            label: `Lichess ${PERF_LABEL[lichessKey]}`,
            onClick: () => navigate('/lichess'),
          },
        ]}
      />

      <ResumeCard />

      {!s.profile.onboarded && s.puzzleLog.length < 5 && (
        <div className="notice sa-notice-actions sa-mb-16">
          <Icon name="target" size={20} />
          <div className="notice-body">
            <div className="notice-title">Spielstärke in 10 Aufgaben einstufen</div>
            <div>Optional – danach passen Plan, Kurse und Bots besser zu dir.</div>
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

      <div className="split split-main">
        <div className="stack">
          {first && (
            <QuickAccess
              eyebrow={`Dein Plan für heute · ≈ ${tasks.reduce((n, t) => n + t.minutes, 0)} Min.`}
              icon={first.icon}
              title={first.title}
              meta={first.sub}
              action={{ label: 'Los', icon: 'play', onClick: () => navigate(first.link) }}
              items={rest.slice(0, 3).map((t) => ({
                icon: t.icon,
                title: t.title,
                meta: t.sub,
                trail: <span className="plan-min num">{t.minutes} Min.</span>,
                onSelect: () => navigate(t.link),
              }))}
            />
          )}

          <section className="card">
            <div className="card-head">
              <h2 className="card-title">Dein Lernpfad</h2>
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
            <p className="text-sm muted sa-my-12">
              {lvl.total - lvl.done > 0 ? `Noch ${lvl.total - lvl.done} Meilensteine bis zur nächsten Stufe. ` : 'Alle Meilensteine dieser Stufe erreicht. '}
              {level.desc}
            </p>
            <div className="col">
              {level.milestones
                .filter((m) => !isDone(m, s))
                .slice(0, 3)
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
          </section>
        </div>

        <div className="stack">
          <LichessSummaryCard />
          {daily && (
            <button type="button" className="card sa-daily-card only-desktop" onClick={() => navigate('/puzzles/train?mode=daily')}>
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

          {recent.length > 0 && (
            <section className="card">
              <div className="card-head">
                <h2 className="card-title">Letzte Partien</h2>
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
            </section>
          )}

          <section className="card only-desktop">
            <div className="card-head">
              <h2 className="card-title">Aktivität</h2>
              <span className="text-xs muted">14 Wochen</span>
            </div>
            <div className="sa-heat-grid">
              {heat.map((d) => {
                const lvlIdx = d.xp === 0 ? 0 : d.xp < 40 ? 1 : d.xp < s.settings.dailyGoal ? 2 : 3;
                return <div key={d.key} title={`${d.key}: ${d.xp} XP`} className={`sa-heat-cell is-l${lvlIdx}`} />;
              })}
            </div>
          </section>
        </div>
      </div>
    </Page>
  );
}
