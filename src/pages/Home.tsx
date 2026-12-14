import { useEffect, useMemo, useState } from 'react';
import Icon from '../components/Icon';
import MiniBoard from '../components/MiniBoard';
import { Ring } from '../components/ui';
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
import { botById } from '../lib/bots';
import { Avatar, ResumeCard } from './Play';
import { LichessSummaryCard } from '../components/LichessConnect';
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
  icon: string;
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
    <div className="page">
      <ResumeCard />
      <div className="hero home-hero">
        <div className="hero-text">
          <div className="tiny muted" style={{ letterSpacing: '0.02em' }}>
            {new Date().toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' })}
          </div>
          <h1 style={{ fontSize: 28, marginTop: 4 }}>
            {greeting()}
            {s.profile.name ? `, ${s.profile.name}` : ''}.
          </h1>
          <p className="small muted" style={{ marginTop: 6, maxWidth: 500 }}>
            Stufe <b style={{ color: 'var(--text)' }}>{level.name}</b> ·{' '}
            {lvl.total - lvl.done > 0 ? `noch ${lvl.total - lvl.done} Meilensteine bis zur nächsten Stufe.` : 'alle Meilensteine erreicht.'}
          </p>
          <div className="row wrap hero-actions" style={{ marginTop: 16, gap: 8 }}>
            <button className="btn btn-primary" onClick={() => navigate('/play')}>
              <Icon name="bot" size={15} /> Spielen
            </button>
            <button className="btn" onClick={() => navigate('/analysis')}>
              <Icon name="search" size={15} /> Analyse
            </button>
            <button className="btn btn-ghost" onClick={() => navigate('/blindfold')}>
              <Icon name="eye" size={15} /> Blindschach
            </button>
          </div>
        </div>
        <div className="hero-stats" style={{ gap: 24, alignItems: 'center' }}>
          <div className="row" style={{ gap: 12 }}>
            <Ring value={today.xp / s.settings.dailyGoal} size={68} stroke={5} color="var(--accent)">
              <div style={{ fontSize: 15, fontWeight: 700, fontVariantNumeric: 'tabular-nums', lineHeight: 1.1 }}>{today.xp}</div>
              <div className="tiny dim" style={{ fontSize: 10, fontVariantNumeric: 'tabular-nums' }}>
                /{s.settings.dailyGoal}
              </div>
            </Ring>
            <div>
              <div className="tiny dim">Tagesziel</div>
              <div className="small" style={{ fontWeight: 650, fontVariantNumeric: 'tabular-nums' }}>
                {today.xp}/{s.settings.dailyGoal} XP
              </div>
            </div>
          </div>
          <div style={{ width: 1, height: 36, background: 'var(--line)' }} aria-hidden />
          <div className="row" style={{ gap: 10 }}>
            <div
              style={{
                width: 36,
                height: 36,
                borderRadius: 10,
                background: 'var(--panel-2)',
                border: '1px solid var(--line-2)',
                display: 'grid',
                placeItems: 'center',
                color: st ? 'var(--gold)' : 'var(--text-3)',
              }}
            >
              <Icon name="flame" size={18} />
            </div>
            <div>
              <div style={{ fontSize: 20, fontWeight: 750, lineHeight: 1.1, fontVariantNumeric: 'tabular-nums' }}>{st}</div>
              <div className="tiny muted">{st === 1 ? 'Tag in Folge' : 'Tage in Folge'}</div>
            </div>
          </div>
        </div>
      </div>

      {!s.profile.onboarded && s.puzzleLog.length < 5 && (
        <div
          className="card-flat spread wrap"
          style={{ marginTop: 14, padding: '10px 16px', gap: 12, border: '1px solid var(--line)' }}
        >
          <div className="row" style={{ gap: 10 }}>
            <Icon name="target" size={16} style={{ color: 'var(--accent)', flexShrink: 0 }} />
            <span className="small muted">Optional: Spielstärke in 10 Aufgaben einstufen</span>
          </div>
          <div className="row" style={{ gap: 8 }}>
            <button className="btn btn-sm" onClick={() => navigate('/onboarding')}>
              Einstufen
            </button>
            <button className="btn btn-ghost btn-sm" onClick={() => useStore.getState().setProfile({ onboarded: true })}>
              Ausblenden
            </button>
          </div>
        </div>
      )}

      <div className="kpi-strip section" style={{ marginTop: 16 }}>
        <div className="stat" style={{ cursor: 'pointer' }} onClick={() => navigate('/puzzles')}>
          <span className="l">Wertung</span>
          <span className="v">{Math.round(s.puzzleRating.r)}</span>
          <span className={`d ${ratingDelta >= 0 ? 'up' : 'down'}`}>
            {ratingDelta >= 0 ? '+' : '−'}
            {Math.abs(ratingDelta)} in 7 Tagen
          </span>
        </div>
        <div className="stat" style={{ cursor: 'pointer' }} onClick={() => navigate('/puzzles')}>
          <span className="l">Gelöste Aufgaben</span>
          <span className="v">{solvedTotal}</span>
          <span className="d dim">Heute: {today.puzzles}</span>
        </div>
        <div className="stat" style={{ cursor: 'pointer' }} onClick={() => navigate('/openings')}>
          <span className="l">Eröffnungslinien</span>
          <span className="v">{learnedTotal}</span>
          <span className="d" style={{ color: dueLines ? 'var(--gold)' : 'var(--text-3)' }}>
            {dueLines ? `${dueLines} fällig` : 'aktuell'}
          </span>
        </div>
        <div className="stat" style={{ cursor: 'pointer' }} onClick={() => navigate('/games')}>
          <span className="l">Partien</span>
          <span className="v">{s.games.length}</span>
          <span className="d dim">Spielstärke {Math.round(s.playElo.r)}</span>
        </div>
      </div>

      <div className="split split-main section">
        <div className="col" style={{ gap: 16 }}>
          <div>
            <div className="section-title">
              <h2>Dein Plan für heute</h2>
              <span className="tiny dim">≈ {tasks.reduce((n, t) => n + t.minutes, 0)} Minuten</span>
            </div>
            <div className="col" style={{ gap: 8 }}>
              {tasks.map((t, i) => (
                <div key={i} className="line-item" onClick={() => navigate(t.link)}>
                  <div
                    style={{
                      width: 36,
                      height: 36,
                      borderRadius: 10,
                      background: 'var(--panel-2)',
                      border: '1px solid var(--line-2)',
                      display: 'grid',
                      placeItems: 'center',
                      color: 'var(--accent)',
                      flexShrink: 0,
                    }}
                  >
                    <Icon name={t.icon} size={17} />
                  </div>
                  <div className="grow">
                    <div style={{ fontWeight: 650 }}>{t.title}</div>
                    <div className="tiny muted">{t.sub}</div>
                  </div>
                  <span className="tiny dim plan-min" style={{ whiteSpace: 'nowrap' }}>
                    {t.minutes} Min
                  </span>
                  <Icon name="right" size={16} className="dim" />
                </div>
              ))}
            </div>
          </div>

          <div className="card">
            <div className="section-title" style={{ marginBottom: 14 }}>
              <h2>Dein Lernpfad</h2>
              <button className="btn btn-ghost btn-sm" onClick={() => navigate('/path')}>
                Alle Stufen <Icon name="right" />
              </button>
            </div>
            <div className="level-path">
              {LEVELS.map((l, i) => (
                <div key={l.n} style={{ display: 'contents' }}>
                  {i > 0 && <div className={`level-link ${i <= lvl.index ? 'done' : ''}`} />}
                  <div className={`level-node ${i < lvl.index ? 'done' : i === lvl.index ? 'current' : ''}`}>
                    <div
                      className="dot"
                      style={{
                        fontSize: 14,
                        fontWeight: 700,
                        fontFamily: 'var(--font-display)',
                        color: i === lvl.index ? 'var(--bg)' : 'var(--text)',
                      }}
                    >
                      {l.n}
                    </div>
                    {l.name}
                  </div>
                </div>
              ))}
            </div>
            <p className="small muted" style={{ margin: '14px 0 10px' }}>
              {level.desc}
            </p>
            <div className="col" style={{ gap: 6 }}>
              {level.milestones
                .filter((m) => !isDone(m, s))
                .slice(0, 4)
                .map((m) => {
                  const [a, b] = m.progress(s);
                  return (
                    <div key={m.id} className="milestone" onClick={() => navigate(m.link)}>
                      <div className="check" />
                      <div className="grow">
                        <div className="title small" style={{ fontWeight: 600 }}>
                          {m.label}
                        </div>
                        {b > 1 && (
                          <div className="progress" style={{ height: 5, marginTop: 5 }}>
                            <div style={{ width: `${(a / b) * 100}%` }} />
                          </div>
                        )}
                      </div>
                      <span className="tiny dim">{b > 1 ? `${a}/${b}` : m.hint}</span>
                    </div>
                  );
                })}
            </div>
          </div>
        </div>

        <div className="col" style={{ gap: 16 }}>
          <LichessSummaryCard />
          {daily && (
            <div className="card tile" onClick={() => navigate('/puzzles/train?mode=daily')}>
              <div className="spread" style={{ marginBottom: 10 }}>
                <div className="row" style={{ gap: 8 }}>
                  <Icon name="sparkle" size={16} style={{ color: 'var(--gold)' }} />
                  <h3>Tagesaufgabe</h3>
                </div>
                <span className="badge gray">{daily.rating}</span>
              </div>
              <MiniBoard fen={daily.fen} orientation={daily.fen.split(' ')[1] === 'w' ? 'black' : 'white'} />
              <div className="small muted" style={{ marginTop: 8 }}>
                {daily.fen.split(' ')[1] === 'w' ? 'Schwarz' : 'Weiß'} am Zug – findest du die Lösung?
              </div>
            </div>
          )}

          <div className="card">
            <div className="spread" style={{ marginBottom: 10 }}>
              <h3>Aktivität</h3>
              <span className="tiny dim">14 Wochen</span>
            </div>
            <div style={{ display: 'grid', gridTemplateRows: 'repeat(7, 1fr)', gridAutoFlow: 'column', gap: 3 }}>
              {heat.map((d) => (
                <div
                  key={d.key}
                  title={`${d.key}: ${d.xp} XP`}
                  style={{
                    aspectRatio: '1',
                    borderRadius: 3,
                    background:
                      d.xp === 0
                        ? 'var(--panel-2)'
                        : d.xp < 40
                          ? 'rgba(163, 230, 193, 0.22)'
                          : d.xp < s.settings.dailyGoal
                            ? 'rgba(163, 230, 193, 0.52)'
                            : 'var(--accent)',
                  }}
                />
              ))}
            </div>
          </div>

          <div className="card tile" onClick={() => navigate('/blindfold')}>
            <div className="row" style={{ gap: 12 }}>
              <div
                style={{
                  width: 36,
                  height: 36,
                  borderRadius: 10,
                  background: 'var(--panel-2)',
                  border: '1px solid var(--line-2)',
                  display: 'grid',
                  placeItems: 'center',
                  color: 'var(--accent)',
                  flexShrink: 0,
                }}
              >
                <Icon name="eye" size={17} />
              </div>
              <div className="grow">
                <div style={{ fontWeight: 650 }}>Blindschach</div>
                <div className="tiny muted">Visualisierung &amp; Brettgedächtnis trainieren</div>
              </div>
              <Icon name="right" size={16} className="dim" />
            </div>
          </div>

          {recent.length > 0 && (
            <div className="card">
              <div className="spread" style={{ marginBottom: 8 }}>
                <h3>Letzte Partien</h3>
                <button className="btn btn-ghost btn-sm" onClick={() => navigate('/games')}>
                  Alle
                </button>
              </div>
              {recent.map((g) => {
                const won = g.result !== '1/2-1/2' && (g.result === '1-0') === (g.userColor === 'white');
                const isDraw = g.result === '1/2-1/2';
                const dotColor = won ? 'var(--accent)' : isDraw ? 'var(--text-3)' : 'var(--red)';
                const resultLabel = won ? 'Sieg' : isDraw ? 'Remis' : 'Niederlage';
                const b = !g.source || g.source === 'bot' ? botById(g.botId, g.botElo) : opponentAvatar(g);
                return (
                  <div key={g.id} className="engine-line" style={{ alignItems: 'center' }} onClick={() => navigate(`/review/${g.id}`)}>
                    <Avatar bot={b} />
                    <div className="grow">
                      <div className="small" style={{ fontWeight: 650 }}>
                        {g.botName} <span className="dim">({g.botElo})</span>
                      </div>
                      <div className="tiny dim">{userAccuracy(g) !== undefined ? `Genauigkeit ${userAccuracy(g)}%` : 'Noch nicht analysiert'}</div>
                    </div>
                    <span className="row tiny muted" style={{ gap: 6, whiteSpace: 'nowrap' }} title={resultLabel}>
                      <span
                        aria-hidden
                        style={{
                          width: 8,
                          height: 8,
                          borderRadius: '50%',
                          background: dotColor,
                          display: 'inline-block',
                        }}
                      />
                      {resultLabel}
                    </span>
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
