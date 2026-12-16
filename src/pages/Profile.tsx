import { useState } from 'react';
import { Button, Dialog, EmptyState, Icon, IconButton, Page, PageHeader, Seg, navigate } from '../design/react/index.ts';
import { userAccuracy, useStore } from '../lib/store';
import { LineChart } from '../components/ui';
import { ACHIEVEMENTS } from '../lib/achievements';
import { themeStrengths } from './Puzzles';
import { THEMES } from '../lib/themes';
import { currentLevel, isDone, LEVELS, startLevel } from '../lib/path';
import { botById } from '../lib/bots';
import { Avatar } from './Play';
import { gameLink } from './Game';
import { LichessSummaryCard } from '../components/LichessConnect';
import { useLichessReady } from '../lib/lichess';
import type { ActiveGame, GameRecord } from '../lib/types';

const SOURCE: Record<string, { emoji: string; color: string; label: string }> = {
  local: { emoji: '2P', color: '#26c2a3', label: 'Zu zweit' },
  lichess: { emoji: 'LI', color: '#9aa0a6', label: 'Lichess' },
  chesscom: { emoji: 'CC', color: '#81b64c', label: 'Chess.com' },
  pgn: { emoji: 'PG', color: '#a88865', label: 'PGN' },
};

/** Avatar für Partien, die nicht gegen einen Bot gespielt wurden */
export function opponentAvatar(g: GameRecord) {
  const s = SOURCE[g.source ?? ''] ?? SOURCE.pgn;
  return { ...botById('coach', g.botElo), id: g.botId, name: g.botName, emoji: s.emoji, color: s.color };
}

const isBotGame = (g: GameRecord) => !g.source || g.source === 'bot';

export function PathPage() {
  const s = useStore();
  const cur = currentLevel(s);
  const start = startLevel(s);
  return (
    <Page width="narrow">
      <PageHeader
        title="Lernpfad"
        subtitle={`Fünf Stufen vom Einsteiger zum Experten. Eingestiegen auf Stufe ${LEVELS[start].name}.`}
        back="/mehr"
      />
      <div className="stack">
        {LEVELS.map((l, i) => {
          const done = l.milestones.filter((m) => isDone(m, s)).length;
          const skipped = i < start;
          const state = i < cur.index ? 'done' : i === cur.index ? 'current' : 'locked';
          return (
            <div key={l.n} className={`card ${state === 'current' ? 'is-selected' : ''} ${state === 'locked' ? 'sa-dimmed' : ''}`}>
              <div className="cluster">
                <div className={`level-node ${state}`} style={{ width: 'auto' }}>
                  <div className="dot">{l.n}</div>
                </div>
                <div className="grow">
                  <div className="cluster">
                    <h2>
                      Stufe {l.n}: {l.name}
                    </h2>
                    {skipped && <span className="badge">übersprungen</span>}
                    {state === 'current' && <span className="badge is-accent">aktuell</span>}
                    {state === 'done' && !skipped && <span className="badge is-success">abgeschlossen</span>}
                  </div>
                  <div className="text-sm muted">
                    {l.desc} (Wertung {l.range[0]}–{l.range[1] > 3000 ? '∞' : l.range[1]})
                  </div>
                </div>
                <strong className="text-sm num">
                  {done}/{l.milestones.length}
                </strong>
              </div>
              {!skipped && (
                <div className="col sa-mt-12">
                  {l.milestones.map((m) => {
                    const [a, b] = m.progress(s);
                    const ok = a >= b;
                    return (
                      <div key={m.id} className={`milestone ${ok ? 'done' : ''}`} onClick={() => navigate(m.link)}>
                        <div className="check">{ok ? <Icon name="check" size={14} /> : null}</div>
                        <div className="grow">
                          <div className="title text-sm sa-semibold">{m.label}</div>
                          {b > 1 && !ok && (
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
              )}
            </div>
          );
        })}
      </div>
    </Page>
  );
}

export function Games() {
  const games = useStore((s) => s.games);
  const activeGame = useStore((s) => s.activeGame);
  const pausedGames = useStore((s) => s.pausedGames);
  const [filter, setFilter] = useState<'all' | 'bot' | 'other'>('all');
  const [del, setDel] = useState<GameRecord | null>(null);
  const [delPaused, setDelPaused] = useState<ActiveGame | null>(null);
  const resumable = [
    ...(activeGame ? [activeGame] : []),
    ...pausedGames.filter((p) => p.id !== activeGame?.id),
  ];
  const shown = games.filter((g) => filter === 'all' || (filter === 'bot') === isBotGame(g));
  const totalCount = games.length + resumable.length;
  return (
    <Page width="narrow">
      <PageHeader
        title="Partien & Review"
        subtitle={`${totalCount} ${totalCount === 1 ? 'Partie' : 'Partien'}. Tippe eine abgeschlossene Partie an, um sie analysieren zu lassen.`}
        back="/mehr"
        actions={
          <div className="btn-row">
            <Button className="only-desktop" size="sm" icon="download" onClick={() => navigate('/import')}>
              Importieren
            </Button>
            <IconButton className="only-mobile" icon="download" label="Partien importieren" onClick={() => navigate('/import')} />
            <Button variant="primary" size="sm" icon="play" onClick={() => navigate('/play')}>
              Neue Partie
            </Button>
          </div>
        }
      />
      {resumable.length > 0 && filter !== 'other' && (
        <section className="section sa-mb-16">
          <div className="section-head">
            <h2>Unterbrochene Partien</h2>
            <span className="text-xs muted">{resumable.length} offen</span>
          </div>
          <div className="list is-boxed">
            {resumable.map((g) => {
              const bot = botById(g.botId, g.botElo);
              const moves = Math.ceil(g.sans.length / 2);
              const resumeHref = gameLink(g.botId, {
                color: g.userColor,
                tc: g.tc,
                assist: g.assist,
                course: g.courseId,
                resume: true,
                resumeId: g.id,
              });
              return (
                <div key={g.id} className="list-row sa-clickable" onClick={() => navigate(resumeHref)}>
                  <Avatar bot={bot} />
                  <span className="list-body">
                    <span className="list-title">
                      {bot.name} <span className="muted num">({bot.elo})</span>{' '}
                      <span className="text-xs muted">· du mit {g.userColor === 'white' ? 'Weiß' : 'Schwarz'}</span>
                    </span>
                    <span className="list-meta">
                      {new Date(g.updatedAt).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' })} · {moves}{' '}
                      {moves === 1 ? 'Zug' : 'Züge'}
                      {g.tc && g.tc !== 'none' ? ` · ${g.tc}` : ''}
                    </span>
                  </span>
                  <span className="list-trail">
                    <Button
                      size="sm"
                      variant="secondary"
                      icon="play"
                      onClick={(e) => {
                        e.stopPropagation();
                        navigate(resumeHref);
                      }}
                    >
                      Weiter
                    </Button>
                    <IconButton
                      icon="trash"
                      size="sm"
                      label="Unterbrochene Partie löschen"
                      onClick={(e) => {
                        e.stopPropagation();
                        setDelPaused(g);
                      }}
                    />
                  </span>
                </div>
              );
            })}
          </div>
        </section>
      )}
      {games.some((g) => !isBotGame(g)) && (
        <div className="sa-mb-12">
          <Seg
            label="Partien filtern"
            value={filter}
            options={[
              { value: 'all', label: 'Alle' },
              { value: 'bot', label: 'Gegen Bots' },
              { value: 'other', label: 'Zu zweit & importiert' },
            ]}
            onChange={setFilter}
          />
        </div>
      )}
      {shown.length ? (
        <div className="list is-boxed">
          {shown.map((g) => {
            const won = g.result !== '1/2-1/2' && (g.result === '1-0') === (g.userColor === 'white');
            const bot = isBotGame(g);
            const b = bot ? botById(g.botId, g.botElo) : opponentAvatar(g);
            const local = g.source === 'local';
            return (
              <div key={g.id} className="list-row sa-clickable" onClick={() => navigate(`/review/${g.id}`)}>
                <Avatar bot={b} />
                <span className="list-body">
                  <span className="list-title">
                    {local ? `${g.white} – ${g.black}` : g.botName}{' '}
                    {!local && g.botElo > 0 ? <span className="muted num">({g.botElo})</span> : null}{' '}
                    {!local ? <span className="text-xs muted">· du mit {g.userColor === 'white' ? 'Weiß' : 'Schwarz'}</span> : null}
                  </span>
                  <span className="list-meta">
                    {!bot ? `${SOURCE[g.source ?? '']?.label ?? 'Import'} · ` : ''}
                    {new Date(g.date).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' })} · {Math.ceil(g.sans.length / 2)} Züge · {g.reason}
                    {g.opening ? ` · ${g.opening}` : ''}
                  </span>
                </span>
                <span className="list-trail">
                  {userAccuracy(g) !== undefined ? <span className="num">{userAccuracy(g)} %</span> : null}
                  {local ? (
                    <span className="badge">{g.result.replace('1/2-1/2', '½–½')}</span>
                  ) : (
                    <span className={`badge ${won ? 'is-success' : g.result === '1/2-1/2' ? '' : 'is-danger'}`}>
                      {won ? 'Sieg' : g.result === '1/2-1/2' ? 'Remis' : 'Niederlage'}
                    </span>
                  )}
                  <IconButton
                    icon="trash"
                    size="sm"
                    label="Partie löschen"
                    onClick={(e) => {
                      e.stopPropagation();
                      setDel(g);
                    }}
                  />
                </span>
              </div>
            );
          })}
        </div>
      ) : !resumable.length ? (
        <div className="card">
          <EmptyState
            icon="grid"
            title="Noch keine Partien"
            text="Spiele gegen einen Bot oder importiere deine Partien von Lichess oder Chess.com."
            action={
              <Button variant="primary" icon="play" onClick={() => navigate('/play')}>
                Partie spielen
              </Button>
            }
          />
        </div>
      ) : null}
      <Dialog
        open={Boolean(del)}
        onClose={() => setDel(null)}
        title="Partie löschen?"
        actions={
          del ? (
            <>
              <Button variant="ghost" onClick={() => setDel(null)}>
                Abbrechen
              </Button>
              <Button
                variant="danger"
                onClick={() => {
                  useStore.getState().deleteGame(del.id);
                  setDel(null);
                }}
              >
                Löschen
              </Button>
            </>
          ) : null
        }
      >
        <p className="muted">
          Die Partie und die daraus entstandenen Fehler-Aufgaben werden entfernt. Deine Spielstärke bleibt unverändert.
        </p>
      </Dialog>
      <Dialog
        open={Boolean(delPaused)}
        onClose={() => setDelPaused(null)}
        title="Unterbrochene Partie löschen?"
        actions={
          delPaused ? (
            <>
              <Button variant="ghost" onClick={() => setDelPaused(null)}>
                Abbrechen
              </Button>
              <Button
                variant="danger"
                onClick={() => {
                  useStore.getState().deletePausedGame(delPaused.id);
                  setDelPaused(null);
                }}
              >
                Endgültig löschen
              </Button>
            </>
          ) : null
        }
      >
        <p className="muted">
          Diese abgebrochene Partie wird endgültig entfernt und kann nicht mehr fortgesetzt werden.
        </p>
      </Dialog>
    </Page>
  );
}

function ThemeBar({ theme, rate, att }: { theme: string; rate: number; att: number }) {
  return (
    <div className="bar-row sa-clickable" onClick={() => navigate(`/puzzles/train?mode=theme&theme=${theme}`)} title={`${att} Versuche`}>
      <span>{THEMES[theme]?.name}</span>
      <div className="bar">
        <div style={{ width: `${rate * 100}%`, background: rate >= 0.7 ? 'var(--accent)' : rate >= 0.5 ? 'var(--warning)' : 'var(--danger)' }} />
      </div>
      <strong className="num sa-text-right">{Math.round(rate * 100)} %</strong>
    </div>
  );
}

export default function Profile() {
  const s = useStore();
  const strengths = themeStrengths(s.themeStats, 3);
  const best = [...strengths].reverse().slice(0, 6);
  const worst = strengths.slice(0, 6);
  const solved = s.puzzleLog.filter((p) => p.win).length;
  const botGames = s.games.filter(isBotGame);
  const wins = botGames.filter((g) => g.result !== '1/2-1/2' && (g.result === '1-0') === (g.userColor === 'white')).length;
  const draws = botGames.filter((g) => g.result === '1/2-1/2').length;
  const reviewed = s.games.filter((g) => g.source !== 'local' && userAccuracy(g) !== undefined);
  const avgAcc = reviewed.length ? reviewed.reduce((n, g) => n + userAccuracy(g)!, 0) / reviewed.length : 0;
  const totalXp = Object.values(s.days).reduce((n, d) => n + d.xp, 0);
  const lichessReady = useLichessReady();

  return (
    <Page>
      <PageHeader
        title={s.profile.name || 'Profil'}
        subtitle={`Dabei seit ${new Date(s.profile.createdAt).toLocaleDateString('de-DE')} · ${totalXp.toLocaleString('de-DE')} XP gesammelt`}
        back="/mehr"
        actions={
          <Button size="sm" icon="target" onClick={() => navigate('/onboarding')}>
            Einstufungstest
          </Button>
        }
      />

      <div className="stat-grid">
        <div className="stat">
          <span className="stat-label">Taktikwertung</span>
          <span className="stat-value">{Math.round(s.puzzleRating.r)}</span>
          <span className="stat-note">{solved} gelöst</span>
        </div>
        <div className="stat">
          <span className="stat-label">Spielstärke</span>
          <span className="stat-value">{Math.round(s.playElo.r)}</span>
          <span className="stat-note">
            {wins}S · {draws}R · {botGames.length - wins - draws}N
          </span>
        </div>
        <div className="stat">
          <span className="stat-label">Ø Genauigkeit</span>
          <span className="stat-value">{avgAcc ? `${avgAcc.toFixed(1)} %` : '–'}</span>
          <span className="stat-note">{reviewed.length} analysierte Partien</span>
        </div>
        <div className="stat">
          <span className="stat-label">Aufgaben-Sturm</span>
          <span className="stat-value">{s.storm.best}</span>
          <span className="stat-note">{s.storm.runs} Läufe</span>
        </div>
      </div>

      {lichessReady && (
        <section className="section">
          <LichessSummaryCard />
        </section>
      )}

      <div className="grid grid-2 section">
        <div className="card">
          <div className="card-head">
            <span className="card-title">Taktikwertung</span>
          </div>
          <LineChart data={s.ratingHistory.map((h) => h.r)} height={170} />
        </div>
        <div className="card">
          <div className="card-head">
            <span className="card-title">Genauigkeit pro Partie</span>
          </div>
          <LineChart data={[...reviewed].reverse().map((g) => userAccuracy(g)!)} height={170} color="var(--info)" />
        </div>
      </div>

      <div className="grid grid-2 section">
        <div className="card">
          <div className="card-head">
            <div className="cluster">
              <Icon name="trophy" size={18} className="sa-text-accent" />
              <span className="card-title">Stärken</span>
            </div>
          </div>
          {best.length ? best.map((b) => <ThemeBar key={b.theme} {...b} />) : <p className="text-sm muted">Löse mehr Aufgaben, um deine Stärken zu sehen.</p>}
        </div>
        <div className="card">
          <div className="card-head">
            <div className="cluster">
              <Icon name="target" size={18} className="text-warning" />
              <span className="card-title">Baustellen</span>
            </div>
          </div>
          {worst.length ? worst.map((b) => <ThemeBar key={b.theme} {...b} />) : <p className="text-sm muted">Noch nicht genug Daten.</p>}
        </div>
      </div>

      <section className="section">
        <div className="section-head">
          <h2>Erfolge</h2>
          <span className="text-sm muted num">
            {Object.keys(s.achievements).length}/{ACHIEVEMENTS.length}
          </span>
        </div>
        <div className="auto-grid">
          {ACHIEVEMENTS.map((a) => {
            const got = s.achievements[a.id];
            return (
              <div key={a.id} className={`card ${got ? '' : 'sa-dimmed'}`}>
                <div className="spread sa-mb-8">
                  <span className={`list-lead ${got ? 'is-accent' : ''}`}>
                    <Icon name={got ? 'check' : a.icon} size={18} />
                  </span>
                  {got ? <span className="text-xs muted">{new Date(got).toLocaleDateString('de-DE')}</span> : null}
                </div>
                <div className="sa-semibold">{a.name}</div>
                <div className="text-xs muted sa-mt-4">{a.desc}</div>
              </div>
            );
          })}
        </div>
      </section>
    </Page>
  );
}

export function levelSummary() {
  const s = useStore.getState();
  const c = currentLevel(s);
  return LEVELS[c.index];
}
