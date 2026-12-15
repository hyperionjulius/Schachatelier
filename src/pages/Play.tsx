import { useId, useRef, useState } from 'react';
import { Button, Icon, IconButton, Page, PageHeader, Seg, Switch, navigate } from '../design/react/index.ts';
import { BOTS, COACH_BOT, botById, type Bot } from '../lib/bots';
import { gameLink } from './Game';
import { useStore } from '../lib/store';
import { mainPerfs } from '../components/LichessConnect';
import { PERF_LABEL, useLichess, useLichessReady } from '../lib/lichess';

export const TIME_CONTROLS = [
  { value: 'none', label: 'Ohne Uhr' },
  { value: '3+2', label: '3+2' },
  { value: '5+3', label: '5+3' },
  { value: '10+5', label: '10+5' },
  { value: '15+10', label: '15+10' },
];

const MONOGRAMS: Record<string, string> = {
  coach: 'CT',
  stockfish: 'SF',
  orakel: 'DO',
  ritter: 'DR',
  kurt: 'OK',
  pip: 'PI',
  emma: 'EM',
  bruno: 'BR',
  lina: 'LI',
  mila: 'MI',
  viktor: 'VK',
  sofia: 'SO',
  magda: 'MA',
  kaiser: 'KA',
};

function botMonogram(bot: Partial<Pick<Bot, 'id' | 'name' | 'emoji'>>): string {
  if (bot.id) {
    if (MONOGRAMS[bot.id]) return MONOGRAMS[bot.id];
    if (bot.id.startsWith('custom')) return 'EL';
  }
  const name = (bot.name ?? '').trim();
  if (name) {
    const parts = name.replace(/\./g, '').split(/\s+/).filter(Boolean);
    if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
    return name.slice(0, 2).toUpperCase();
  }
  if (bot.emoji && /^[A-Za-z0-9]{1,2}$/.test(bot.emoji)) return bot.emoji.toUpperCase();
  return 'SC';
}

export function Avatar({ bot, size = '' }: { bot: Pick<Bot, 'color'> & Partial<Pick<Bot, 'id' | 'name' | 'emoji'>>; size?: '' | 'lg' | 'xl' }) {
  const fontSize = size === 'xl' ? 28 : size === 'lg' ? 19 : 13;
  return (
    <div
      className={`avatar ${size}`}
      style={{
        background: `color-mix(in srgb, ${bot.color} 14%, var(--surface-2))`,
        border: `1px solid color-mix(in srgb, ${bot.color} 35%, transparent)`,
        color: 'var(--text)',
        fontSize,
        fontWeight: 700,
        letterSpacing: '0.04em',
        fontFamily: 'var(--font-display)',
      }}
    >
      {botMonogram(bot)}
    </div>
  );
}

export default function Play() {
  const playElo = useStore((s) => s.playElo);
  const results = useStore((s) => s.botResults);
  const games = useStore((s) => s.games);
  const pausedGames = useStore((s) => s.pausedGames);
  const lichessReady = useLichessReady();
  const lichessAccount = useLichess((s) => s.account);
  const [sel, setSel] = useState<string>('coach');
  const [color, setColor] = useState<'white' | 'random' | 'black'>('random');
  const [tc, setTc] = useState('none');
  const [assist, setAssist] = useState(true);
  const [customElo, setCustomElo] = useState(1200);
  const active = useStore((s) => s.activeGame);
  const setupRef = useRef<HTMLDivElement>(null);
  const assistId = useId();

  const select = (id: string) => {
    setSel(id);
    if (window.matchMedia('(max-width: 1023.98px)').matches) setTimeout(() => setupRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
  };

  const coach = COACH_BOT(playElo.r);
  const bot = sel === 'coach' ? coach : sel === 'custom' ? { ...coach, id: `custom-${customElo}`, name: `Eigene Stärke`, elo: customElo, emoji: '', color: '#868e96', bio: 'Stelle die Spielstärke frei zwischen 250 und 3200 ein.' } : BOTS.find((b) => b.id === sel)!;
  const nextOpponent = BOTS.find((b) => b.elo > playElo.r + 50 && !(results[b.id]?.w > 0)) ?? BOTS[BOTS.length - 1];
  const defeatedCount = BOTS.filter((b) => (results[b.id]?.w ?? 0) > 0).length;
  const totalSavedGames = games.length + pausedGames.length + (active && !pausedGames.some((p) => p.id === active.id) ? 1 : 0);
  const lichessKeys = lichessReady && lichessAccount ? mainPerfs(lichessAccount, 2) : [];

  const start = () => {
    const c = color === 'random' ? (Math.random() < 0.5 ? 'white' : 'black') : color;
    navigate(gameLink(bot.id, { color: c, tc, assist }));
  };

  return (
    <Page>
      <PageHeader
        title="Spielen"
        subtitle="13 Persönlichkeiten von 250 bis 3200 Elo – plus Coach Theo auf deinem Niveau."
      />

      <div className="kpi-strip sa-mb-16">
        <div className="stat">
          <span className="l">Spielstärke</span>
          <span className="v">{Math.round(playElo.r)}</span>
          <span className="d muted">{playElo.games < 5 ? 'vorläufig' : `${playElo.games} Partien`}</span>
        </div>
        <div className="stat">
          <span className="l">Besiegte Bots</span>
          <span className="v">
            {defeatedCount}/{BOTS.length}
          </span>
          <span className="d muted">{totalSavedGames} gespeichert</span>
        </div>
        {lichessReady &&
          lichessAccount &&
          lichessKeys.map((k) => {
            const p = lichessAccount.perfs?.[k];
            return (
              <div
                key={k}
                className="stat is-clickable"
                onClick={() => navigate('/lichess')}
                title={`Lichess-Wertung von ${lichessAccount.username}`}
              >
                <span className="l">Lichess {PERF_LABEL[k]}</span>
                <span className="v">
                  {p ? `${p.rating}${p.prov ? '?' : ''}` : '–'}
                </span>
                <span className={`d ${p?.prog ? (p.prog > 0 ? 'up' : 'down') : 'muted'}`}>
                  {p?.prog ? `${p.prog > 0 ? '+' : '−'}${Math.abs(p.prog)}` : `${p?.games ?? 0} Partien`}
                </span>
              </div>
            );
          })}
      </div>

      {active && <ResumeCard />}

      <div className="split split-aside">
        <div className="stack">
          <div className="grid grid-2 sa-play-featured">
            <button
              type="button"
              className={`tile sa-play-pick ${sel === 'coach' ? 'is-selected' : ''}`}
              onClick={() => select('coach')}
            >
              <Avatar bot={coach} size="lg" />
              <div className="grow sa-min-0">
                <div className="row gap-6">
                  <span className="sa-semibold sa-ellipsis">Coach Theo</span>
                  <span className="badge is-success">Empfohlen</span>
                </div>
                <div className="text-xs muted">Passt sich deinem Niveau (~{Math.round(playElo.r)}) an.</div>
              </div>
            </button>
            <button
              type="button"
              className={`tile sa-play-pick ${sel === nextOpponent.id ? 'is-selected' : ''}`}
              onClick={() => select(nextOpponent.id)}
            >
              <Avatar bot={nextOpponent} size="lg" />
              <div className="grow sa-min-0">
                <div className="sa-semibold sa-ellipsis">Nächste Herausforderung</div>
                <div className="text-xs muted sa-ellipsis">
                  {nextOpponent.name} ({nextOpponent.elo}) · {nextOpponent.title}
                </div>
              </div>
            </button>
          </div>

          <div className="grid bot-grid">
            {BOTS.map((b) => {
              const r = results[b.id];
              return (
                <button
                  type="button"
                  key={b.id}
                  className={`tile sa-bot-tile ${sel === b.id ? 'is-selected' : ''}`}
                  onClick={() => select(b.id)}
                >
                  <Avatar bot={b} size="lg" />
                  <div className="sa-bot-meta">
                    <div className="sa-bot-name">
                      <span className="sa-semibold sa-ellipsis">{b.name}</span>
                      {r?.w ? (
                        <span title="Besiegt" className="sa-text-accent sa-shrink-0">
                          <Icon name="check" size={14} />
                        </span>
                      ) : null}
                    </div>
                    <div className="text-xs muted sa-ellipsis">{b.title}</div>
                    <div className="sa-bot-stats">
                      <span className="badge">{b.elo}</span>
                      {r ? (
                        <span className="text-xs muted num">
                          {r.w}/{r.d}/{r.l}
                        </span>
                      ) : null}
                    </div>
                  </div>
                </button>
              );
            })}
            <button
              type="button"
              className={`tile sa-bot-tile ${sel === 'custom' ? 'is-selected' : ''}`}
              onClick={() => select('custom')}
            >
              <div className="avatar lg sa-avatar-neutral">
                <Icon name="settings" size={20} />
              </div>
              <div className="sa-bot-meta">
                <div className="sa-bot-name">
                  <span className="sa-semibold sa-ellipsis">Eigene Stärke</span>
                </div>
                <div className="text-xs muted sa-ellipsis">250 – 3200 Elo</div>
              </div>
            </button>
          </div>
        </div>

        <div className="card sticky-card" ref={setupRef}>
          <div className="cluster">
            <Avatar bot={bot} size="xl" />
            <div className="grow sa-min-0">
              <h2 className="sa-ellipsis">{bot.name}</h2>
              <div className="text-sm muted">{bot.title}</div>
              <span className="badge sa-mt-6">{bot.elo} Elo</span>
            </div>
          </div>
          <p className="text-sm muted sa-my-12">{bot.bio}</p>
          {sel === 'custom' && (
            <div className="stack sa-mb-12">
              <div className="spread text-sm">
                <span className="muted">Spielstärke</span>
                <strong className="num">{customElo}</strong>
              </div>
              <input type="range" className="sa-range" min={250} max={3200} step={50} value={customElo} onChange={(e) => setCustomElo(+e.target.value)} />
            </div>
          )}
          <div className="divider" />
          <div className="stack">
            <div className="field">
              <span className="field-label">Deine Farbe</span>
              <Seg
                label="Deine Farbe"
                block
                value={color}
                options={[
                  { value: 'white', label: '♔ Weiß' },
                  { value: 'random', label: 'Zufall' },
                  { value: 'black', label: '♚ Schwarz' },
                ]}
                onChange={setColor}
              />
            </div>
            <div className="field">
              <span className="field-label">Bedenkzeit</span>
              <Seg label="Bedenkzeit" value={tc} options={TIME_CONTROLS} onChange={setTc} />
            </div>
            <div className="spread">
              <div>
                <label htmlFor={assistId} className="field-label">
                  Lernmodus
                </label>
                <div className="field-help">Warnt vor groben Fehlern, erlaubt Tipps und Zurücknehmen.</div>
              </div>
              <Switch id={assistId} checked={assist} onChange={setAssist} />
            </div>
          </div>
          <Button variant="primary" size="lg" block icon="play" className="sa-mt-16" onClick={start}>
            Partie starten
          </Button>
          {totalSavedGames > 0 && (
            <Button variant="ghost" block className="sa-mt-8" onClick={() => navigate('/games')}>
              Meine Partien ({totalSavedGames})
            </Button>
          )}
        </div>
      </div>

      <section className="section">
        <div className="section-head">
          <h2>Mehr zum Spielen</h2>
        </div>
        <div className="feature-grid">
          <button type="button" className="feature-tile" onClick={() => navigate('/lichess')}>
            <span className="list-lead is-accent">
              <Icon name="globe" size={20} />
            </span>
            <span className="list-body">
              <span className="list-title">Auf Lichess spielen</span>
              <span className="list-meta is-wrap">Echte Gegner oder Freunde – zählt für deine Lichess-Wertung</span>
            </span>
          </button>
          <button type="button" className="feature-tile" onClick={() => navigate('/local')}>
            <span className="list-lead">
              <Icon name="users" size={20} />
            </span>
            <span className="list-body">
              <span className="list-title">Zu zweit</span>
              <span className="list-meta is-wrap">Am selben Gerät gegeneinander, mit Uhr</span>
            </span>
          </button>
          <button type="button" className="feature-tile" onClick={() => navigate('/clock')}>
            <span className="list-lead">
              <Icon name="clock" size={20} />
            </span>
            <span className="list-body">
              <span className="list-title">Schachuhr</span>
              <span className="list-meta is-wrap">Fürs echte Brett – Handy in die Mitte legen</span>
            </span>
          </button>
          <button type="button" className="feature-tile" onClick={() => navigate('/import')}>
            <span className="list-lead">
              <Icon name="download" size={20} />
            </span>
            <span className="list-body">
              <span className="list-title">Partien importieren</span>
              <span className="list-meta is-wrap">Von Lichess, Chess.com oder als PGN analysieren</span>
            </span>
          </button>
          <button type="button" className="feature-tile" onClick={() => navigate('/games')}>
            <span className="list-lead">
              <Icon name="grid" size={20} />
            </span>
            <span className="list-body">
              <span className="list-title">Meine Partien</span>
              <span className="list-meta is-wrap">{totalSavedGames ? `${totalSavedGames} gespeichert` : 'Noch keine Partien'}</span>
            </span>
          </button>
        </div>
      </section>
    </Page>
  );
}

/** Hinweis auf eine unterbrochene Bot-Partie */
export function ResumeCard() {
  const a = useStore((s) => s.activeGame);
  if (!a) return null;
  const bot = botById(a.botId, a.botElo);
  const moves = Math.ceil(a.sans.length / 2);
  return (
    <div
      className="resume-card sa-mb-16"
      onClick={() => navigate(gameLink(a.botId, { color: a.userColor, tc: a.tc, assist: a.assist, course: a.courseId, resume: true, resumeId: a.id }))}
    >
      <Avatar bot={bot} />
      <div className="grow sa-min-0">
        <div className="sa-semibold">Partie fortsetzen</div>
        <div className="text-xs muted sa-ellipsis">
          gegen {bot.name} ({bot.elo}) · {moves} {moves === 1 ? 'Zug' : 'Züge'} · du mit {a.userColor === 'white' ? 'Weiß' : 'Schwarz'}
        </div>
      </div>
      <IconButton
        icon="x"
        size="sm"
        label="Partie ausblenden"
        onClick={(e) => {
          e.stopPropagation();
          useStore.getState().dismissActiveGame();
        }}
      />
      <Icon name="play" size={18} className="sa-text-accent sa-shrink-0" />
    </div>
  );
}
