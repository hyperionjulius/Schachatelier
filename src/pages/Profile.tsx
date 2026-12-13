import { useState } from 'react';
import { userAccuracy, useStore } from '../lib/store';
import { LineChart, Modal } from '../components/ui';
import { ACHIEVEMENTS } from '../lib/achievements';
import { themeStrengths } from './Puzzles';
import { THEMES } from '../lib/themes';
import { navigate } from '../lib/router';
import { currentLevel, isDone, LEVELS, startLevel } from '../lib/path';
import { botById } from '../lib/bots';
import { Avatar } from './Play';
import Icon from '../components/Icon';
import type { GameRecord } from '../lib/types';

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
    <div className="page" style={{ maxWidth: 900 }}>
      <div className="page-header">
        <div>
          <h1>Dein Lernpfad</h1>
          <p>Fünf Stufen vom Einsteiger zum Experten. Du bist auf Stufe {LEVELS[start].name} eingestiegen – einfache Grundlagen musst du nicht wiederholen.</p>
        </div>
      </div>
      <div className="col" style={{ gap: 16 }}>
        {LEVELS.map((l, i) => {
          const done = l.milestones.filter((m) => isDone(m, s)).length;
          const skipped = i < start;
          const state = i < cur.index ? 'done' : i === cur.index ? 'current' : 'locked';
          return (
            <div key={l.n} className="card" style={{ borderColor: state === 'current' ? 'var(--accent)' : undefined, opacity: state === 'locked' ? 0.7 : 1 }}>
              <div className="row" style={{ gap: 14 }}>
                <div className={`level-node ${state}`} style={{ width: 'auto' }}>
                  <div
                    className="dot"
                    style={{
                      fontSize: 15,
                      fontWeight: 700,
                      fontFamily: 'var(--font-display)',
                      color: state === 'current' ? 'var(--bg)' : 'var(--text)',
                    }}
                  >
                    {l.n}
                  </div>
                </div>
                <div className="grow">
                  <div className="row" style={{ gap: 8 }}>
                    <h2>
                      Stufe {l.n}: {l.name}
                    </h2>
                    {skipped && <span className="badge gray">übersprungen</span>}
                    {state === 'current' && <span className="badge green">aktuell</span>}
                    {state === 'done' && !skipped && <span className="badge green">abgeschlossen</span>}
                  </div>
                  <div className="small muted">
                    {l.desc} <span className="dim">(Wertung {l.range[0]}–{l.range[1] > 3000 ? '∞' : l.range[1]})</span>
                  </div>
                </div>
                <b className="small">
                  {done}/{l.milestones.length}
                </b>
              </div>
              {!skipped && (
                <div className="col" style={{ gap: 6, marginTop: 14 }}>
                  {l.milestones.map((m) => {
                    const [a, b] = m.progress(s);
                    const ok = a >= b;
                    return (
                      <div key={m.id} className={`milestone ${ok ? 'done' : ''}`} onClick={() => navigate(m.link)}>
                        <div className="check">{ok ? '✓' : ''}</div>
                        <div className="grow">
                          <div className="title small" style={{ fontWeight: 600 }}>
                            {m.label}
                          </div>
                          {b > 1 && !ok && (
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
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function Games() {
  const games = useStore((s) => s.games);
  const [filter, setFilter] = useState<'all' | 'bot' | 'other'>('all');
  const [del, setDel] = useState<GameRecord | null>(null);
  const shown = games.filter((g) => filter === 'all' || (filter === 'bot') === isBotGame(g));
  return (
    <div className="page" style={{ maxWidth: 900 }}>
      <div className="page-header">
        <div>
          <h1>Meine Partien</h1>
          <p>{games.length} Partien. Tippe eine Partie an, um sie analysieren zu lassen – deine Fehler werden zu Trainingsaufgaben.</p>
        </div>
        <div className="row">
          <button className="btn" onClick={() => navigate('/import')}>
            <Icon name="download" /> Importieren
          </button>
          <button className="btn btn-primary" onClick={() => navigate('/play')}>
            <Icon name="play" /> Neue Partie
          </button>
        </div>
      </div>
      {games.some((g) => !isBotGame(g)) && (
        <div className="seg" style={{ marginBottom: 12 }}>
          {(
            [
              ['all', 'Alle'],
              ['bot', 'Gegen Bots'],
              ['other', 'Zu zweit & importiert'],
            ] as const
          ).map(([v, l]) => (
            <button key={v} className={filter === v ? 'on' : ''} onClick={() => setFilter(v)}>
              {l}
            </button>
          ))}
        </div>
      )}
      {shown.length ? (
        <div className="col" style={{ gap: 8 }}>
          {shown.map((g) => {
            const won = g.result !== '1/2-1/2' && (g.result === '1-0') === (g.userColor === 'white');
            const bot = isBotGame(g);
            const b = bot ? botById(g.botId, g.botElo) : opponentAvatar(g);
            const local = g.source === 'local';
            return (
              <div key={g.id} className="line-item" onClick={() => navigate(`/review/${g.id}`)}>
                <Avatar bot={b} />
                <div className="grow">
                  <div style={{ fontWeight: 650, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {local ? `${g.white} – ${g.black}` : g.botName} {!local && g.botElo > 0 && <span className="dim small">({g.botElo})</span>}{' '}
                    {!local && <span className="tiny dim">· du mit {g.userColor === 'white' ? 'Weiß' : 'Schwarz'}</span>}
                  </div>
                  <div className="tiny dim">
                    {!bot && `${SOURCE[g.source ?? '']?.label ?? 'Import'} · `}
                    {new Date(g.date).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' })} · {Math.ceil(g.sans.length / 2)} Züge · {g.reason}
                    {g.opening ? ` · ${g.opening}` : ''}
                  </div>
                </div>
                {userAccuracy(g) !== undefined && <span className="small" title="Genauigkeit">{userAccuracy(g)}%</span>}
                {local ? (
                  <span className="badge gray">{g.result.replace('1/2-1/2', '½–½')}</span>
                ) : (
                  <span className={`badge ${won ? 'green' : g.result === '1/2-1/2' ? 'gray' : 'red'}`}>{won ? 'Sieg' : g.result === '1/2-1/2' ? 'Remis' : 'Niederlage'}</span>
                )}
                <button
                  className="btn btn-ghost btn-sm btn-icon"
                  title="Partie löschen"
                  onClick={(e) => {
                    e.stopPropagation();
                    setDel(g);
                  }}
                >
                  <Icon name="trash" />
                </button>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="card empty">
          <div className="big" style={{ color: 'var(--text-3)' }}>
            <Icon name="grid" size={32} />
          </div>
          <p>Noch keine Partien. Spiele gegen einen Bot oder importiere deine Partien von Lichess oder Chess.com.</p>
        </div>
      )}
      {del && (
        <Modal onClose={() => setDel(null)}>
          <h2>Partie löschen?</h2>
          <p className="muted" style={{ margin: '10px 0 18px' }}>
            Die Partie und die daraus entstandenen Fehler-Aufgaben werden entfernt. Deine Spielstärke bleibt unverändert.
          </p>
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <button className="btn" onClick={() => setDel(null)}>
              Abbrechen
            </button>
            <button
              className="btn btn-danger"
              onClick={() => {
                useStore.getState().deleteGame(del.id);
                setDel(null);
              }}
            >
              Löschen
            </button>
          </div>
        </Modal>
      )}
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

  const Bar = ({ theme, rate, att }: { theme: string; rate: number; att: number }) => (
    <div className="bar-row" style={{ cursor: 'pointer' }} onClick={() => navigate(`/puzzles/train?mode=theme&theme=${theme}`)} title={`${att} Versuche`}>
      <span>{THEMES[theme]?.name}</span>
      <div className="bar">
        <div style={{ width: `${rate * 100}%`, background: rate >= 0.7 ? 'var(--accent)' : rate >= 0.5 ? 'var(--gold)' : 'var(--red)' }} />
      </div>
      <b style={{ textAlign: 'right' }}>{Math.round(rate * 100)}%</b>
    </div>
  );

  return (
    <div className="page">
      <div className="page-header">
        <div className="row" style={{ gap: 16 }}>
          <div
            className="avatar xl"
            style={{
              background: 'var(--panel-2)',
              border: '1px solid var(--line-2)',
              color: 'var(--accent)',
              fontSize: 28,
              fontWeight: 700,
              fontFamily: 'var(--font-display)',
            }}
          >
            {s.profile.name ? s.profile.name.trim().slice(0, 2).toUpperCase() : <Icon name="user" size={32} />}
          </div>
          <div>
            <h1>{s.profile.name || 'Mein Profil'}</h1>
            <p>
              Dabei seit {new Date(s.profile.createdAt).toLocaleDateString('de-DE')} · {totalXp.toLocaleString('de-DE')} XP gesammelt
            </p>
          </div>
        </div>
        <button className="btn" onClick={() => navigate('/onboarding')}>
          <Icon name="target" size={16} /> Einstufungstest
        </button>
      </div>

      <div className="grid grid-4">
        <div className="card stat">
          <span className="l">Taktikwertung</span>
          <span className="v">{Math.round(s.puzzleRating.r)}</span>
          <span className="d dim">{solved} gelöst</span>
        </div>
        <div className="card stat">
          <span className="l">Spielstärke</span>
          <span className="v">{Math.round(s.playElo.r)}</span>
          <span className="d dim">
            {wins}S · {draws}R · {botGames.length - wins - draws}N
          </span>
        </div>
        <div className="card stat">
          <span className="l">Ø Genauigkeit</span>
          <span className="v">{avgAcc ? `${avgAcc.toFixed(1)}%` : '–'}</span>
          <span className="d dim">{reviewed.length} analysierte Partien</span>
        </div>
        <div className="card stat">
          <span className="l">Aufgaben-Sturm</span>
          <span className="v">{s.storm.best}</span>
          <span className="d dim">{s.storm.runs} Läufe</span>
        </div>
      </div>

      <div className="grid grid-2 section">
        <div className="card">
          <h3 style={{ marginBottom: 10 }}>Taktikwertung</h3>
          <LineChart data={s.ratingHistory.map((h) => h.r)} height={170} />
        </div>
        <div className="card">
          <h3 style={{ marginBottom: 10 }}>Genauigkeit pro Partie</h3>
          <LineChart data={[...reviewed].reverse().map((g) => userAccuracy(g)!)} height={170} color="var(--blue)" />
        </div>
      </div>

      <div className="grid grid-2 section">
        <div className="card">
          <h3 className="row" style={{ gap: 8, marginBottom: 10 }}>
            <Icon name="trophy" size={16} style={{ color: 'var(--accent)' }} /> Stärken
          </h3>
          {best.length ? best.map((b) => <Bar key={b.theme} {...b} />) : <p className="small muted">Löse mehr Aufgaben, um deine Stärken zu sehen.</p>}
        </div>
        <div className="card">
          <h3 className="row" style={{ gap: 8, marginBottom: 10 }}>
            <Icon name="target" size={16} style={{ color: 'var(--gold)' }} /> Baustellen
          </h3>
          {worst.length ? worst.map((b) => <Bar key={b.theme} {...b} />) : <p className="small muted">Noch nicht genug Daten.</p>}
        </div>
      </div>

      <div className="section">
        <div className="section-title">
          <h2>Erfolge</h2>
          <span className="small dim">
            {Object.keys(s.achievements).length}/{ACHIEVEMENTS.length}
          </span>
        </div>
        <div className="grid grid-auto-sm">
          {ACHIEVEMENTS.map((a) => {
            const got = s.achievements[a.id];
            return (
              <div key={a.id} className="card" style={{ opacity: got ? 1 : 0.5 }}>
                <div className="spread" style={{ marginBottom: 8 }}>
                  <div
                    style={{
                      width: 30,
                      height: 30,
                      borderRadius: 8,
                      background: 'var(--panel-2)',
                      border: `1px solid ${got ? 'var(--accent)' : 'var(--line-2)'}`,
                      display: 'grid',
                      placeItems: 'center',
                      color: got ? 'var(--accent)' : 'var(--text-3)',
                    }}
                  >
                    <Icon name={got ? 'check' : 'star'} size={15} />
                  </div>
                  {got && <span className="tiny dim">{new Date(got).toLocaleDateString('de-DE')}</span>}
                </div>
                <div style={{ fontWeight: 650 }}>{a.name}</div>
                <div className="tiny muted" style={{ marginTop: 2 }}>
                  {a.desc}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export function levelSummary() {
  const s = useStore.getState();
  const c = currentLevel(s);
  return LEVELS[c.index];
}
