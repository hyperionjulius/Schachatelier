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
import { opponentAvatar } from './Profile';
import { useIsMobile } from '../lib/useMedia';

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
  color: string;
}

export default function Home() {
  const s = useStore();
  const mobile = useIsMobile();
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
    if (dueLines) out.push({ icon: '🔁', title: `${dueLines} Eröffnungslinien wiederholen`, sub: 'Verteilte Wiederholung – genau jetzt ist der richtige Zeitpunkt.', link: '/openings-train?course=all&mode=review', minutes: Math.max(2, Math.round(dueLines * 1.2)), color: 'var(--gold)' });
    const nextMilestoneTheme = level.milestones.find((m) => m.id.startsWith('theme-') && !isDone(m, s));
    const themeTarget = weak && weak.rate < 0.6 ? weak.theme : nextMilestoneTheme ? nextMilestoneTheme.id.split('-')[1] : weak?.theme;
    if (themeTarget && THEMES[themeTarget])
      out.push({ icon: THEMES[themeTarget].icon, title: `Gezieltes Training: ${THEMES[themeTarget].name}`, sub: weak?.theme === themeTarget ? `Deine aktuelle Schwachstelle (${Math.round(weak.rate * 100)}% gelöst).` : 'Nächster Meilenstein in deinem Lernpfad.', link: `/puzzles/train?mode=theme&theme=${themeTarget}`, minutes: 8, color: 'var(--red)' });
    else out.push({ icon: '🧩', title: '10 Aufgaben auf deinem Niveau', sub: `Taktikwertung ${Math.round(s.puzzleRating.r)} – die Schwierigkeit passt sich an.`, link: '/puzzles/train', minutes: 8, color: 'var(--accent)' });
    // nächste neue Linie
    const rec = recommendedLevel(s.puzzleRating.r);
    const started = courses.filter((c) => courseProgress(c, s.lines).learned > 0 && courseProgress(c, s.lines).learned < c.lines.length);
    const candidate = started[0] ?? courses.find((c) => !c.custom && c.level === rec && courseProgress(c, s.lines).learned < c.lines.length);
    if (candidate) {
      const line = candidate.lines.find((l) => !s.lines[`${candidate.id}/${l.id}`]?.learned);
      if (line) out.push({ icon: candidate.emoji, title: `Neue Linie: ${line.name}`, sub: `${candidate.name} · mit Erklärungen zu jedem Zug`, link: `/openings-train?course=${candidate.id}&mode=learn&line=${line.id}`, minutes: 4, color: 'var(--blue)' });
    }
    if (dueMistakes) out.push({ icon: '🪞', title: `${dueMistakes} eigene Partiefehler`, sub: 'Stellungen aus deinen Partien, in denen du danebengegriffen hast.', link: '/mistakes', minutes: 4, color: 'var(--orange)' });
    out.push({ icon: '🎯', title: 'Partie gegen Coach Theo', sub: `Spielt auf deinem Niveau (~${Math.round(s.playElo.r)}) – mit Lernmodus.`, link: '/play/coach?color=random&tc=none&assist=1', minutes: 15, color: 'var(--purple)' });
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
          <div className="small muted">{new Date().toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' })}</div>
          <h1 style={{ fontSize: 30, marginTop: 4 }}>
            {greeting()}
            {s.profile.name ? `, ${s.profile.name}` : ''}!
          </h1>
          <p className="muted" style={{ marginTop: 6, maxWidth: 520 }}>
            Du bist auf der Stufe <b style={{ color: 'var(--text)' }}>{level.icon} {level.name}</b>. {lvl.total - lvl.done > 0 ? `Noch ${lvl.total - lvl.done} Meilensteine bis zur nächsten Stufe.` : 'Alle Meilensteine geschafft!'}
          </p>
          <div className="row wrap hero-actions" style={{ marginTop: 16 }}>
            <button className="btn btn-primary btn-lg" onClick={() => navigate(tasks[0]?.link ?? '/puzzles/train')}>
              <Icon name="play" /> Training starten
            </button>
            <button className="btn btn-lg" onClick={() => navigate('/play')}>
              <Icon name="bot" /> Spielen
            </button>
          </div>
        </div>
        <div className="hero-stats">
          <div style={{ textAlign: 'center' }}>
            <Ring value={today.xp / s.settings.dailyGoal} size={mobile ? 70 : 92} stroke={mobile ? 7 : 9}>
              <div style={{ fontSize: 22, fontWeight: 800 }}>{today.xp}</div>
              <div className="tiny dim">/ {s.settings.dailyGoal} XP</div>
            </Ring>
            <div className="tiny muted" style={{ marginTop: 6 }}>
              Tagesziel
            </div>
          </div>
          <div style={{ textAlign: 'center' }}>
            <div style={{ fontSize: mobile ? 34 : 50, lineHeight: 1, filter: st ? 'none' : 'grayscale(1)', opacity: st ? 1 : 0.4 }}>🔥</div>
            <div style={{ fontSize: 22, fontWeight: 800, marginTop: 4 }}>{st}</div>
            <div className="tiny muted">{st === 1 ? 'Tag in Folge' : 'Tage in Folge'}</div>
          </div>
        </div>
      </div>

      <div className="grid grid-4 section stat-tiles" style={{ marginTop: 16 }}>
        <div className="card tile" onClick={() => navigate('/puzzles')}>
          <div className="stat">
            <span className="l">Taktikwertung</span>
            <span className="v">{Math.round(s.puzzleRating.r)}</span>
            <span className={`d ${ratingDelta >= 0 ? 'up' : 'down'}`}>
              {ratingDelta >= 0 ? '▲' : '▼'} {Math.abs(ratingDelta)} in 7 Tagen
            </span>
          </div>
        </div>
        <div className="card tile" onClick={() => navigate('/play')}>
          <div className="stat">
            <span className="l">Spielstärke (Bots)</span>
            <span className="v">{Math.round(s.playElo.r)}</span>
            <span className="d dim">{s.games.length} Partien</span>
          </div>
        </div>
        <div className="card tile" onClick={() => navigate('/openings')}>
          <div className="stat">
            <span className="l">Eröffnungslinien</span>
            <span className="v">{learnedTotal}</span>
            <span className="d" style={{ color: dueLines ? 'var(--gold)' : 'var(--text-3)' }}>
              {dueLines ? `${dueLines} fällig` : 'nichts fällig'}
            </span>
          </div>
        </div>
        <div className="card tile" onClick={() => navigate('/profile')}>
          <div className="stat">
            <span className="l">Heute</span>
            <span className="v">{today.puzzles + today.lines + today.games}</span>
            <span className="d dim">
              {today.puzzles} Aufg. · {today.lines} Lin. · {today.games} Part.
            </span>
          </div>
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
                  <div className="status" style={{ background: 'var(--panel-3)', fontSize: 18, width: 40, height: 40, borderRadius: 12, boxShadow: `inset 0 0 0 2px ${t.color}` }}>
                    {t.icon}
                  </div>
                  <div className="grow">
                    <div style={{ fontWeight: 650 }}>{t.title}</div>
                    <div className="tiny muted">{t.sub}</div>
                  </div>
                  <span className="tiny dim plan-min" style={{ whiteSpace: 'nowrap' }}>
                    {t.minutes} Min
                  </span>
                  <Icon name="right" size={18} className="dim" />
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
                    <div className="dot">{l.icon}</div>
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
          {daily && (
            <div className="card tile" onClick={() => navigate('/puzzles/train?mode=daily')}>
              <div className="spread" style={{ marginBottom: 10 }}>
                <h3>☀️ Tagesaufgabe</h3>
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
                    background: d.xp === 0 ? 'var(--panel-3)' : d.xp < 40 ? 'rgba(129,195,90,.35)' : d.xp < s.settings.dailyGoal ? 'rgba(129,195,90,.65)' : 'var(--accent)',
                  }}
                />
              ))}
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
                    <span className={`badge ${won ? 'green' : g.result === '1/2-1/2' ? 'gray' : 'red'}`}>{won ? 'Sieg' : g.result === '1/2-1/2' ? 'Remis' : 'Niederlage'}</span>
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
