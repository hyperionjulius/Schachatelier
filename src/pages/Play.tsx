import { useId, useRef, useState } from 'react';
import { Button, Icon, IconButton, Page, PageHeader, Seg, Switch, navigate } from '../design/react/index.ts';
import { BOTS, COACH_BOT, botById, type Bot } from '../lib/bots';
import { gameLink } from './Game';
import { useStore } from '../lib/store';
import { LichessRatingPill } from '../components/LichessConnect';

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

  const start = () => {
    const c = color === 'random' ? (Math.random() < 0.5 ? 'white' : 'black') : color;
    navigate(gameLink(bot.id, { color: c, tc, assist }));
  };

  return (
    <Page>
      <PageHeader
        title="Spielen"
        subtitle="13 Persönlichkeiten von 250 bis 3200 Elo – plus ein Coach, der sich deinem Niveau anpasst."
      />

      <div className="cluster sa-mb-16">
        <div className="card-flat cluster">
          <div className="stat">
            <span className="l">Deine Spielstärke{playElo.games < 5 ? ' (vorläufig)' : ''}</span>
            <span className="v">{Math.round(playElo.r)}</span>
          </div>
        </div>
        <LichessRatingPill />
      </div>

      {active && <ResumeCard />}

      <div className="split split-aside">
        <div className="stack">
          <div className="row wrap">
            <div className={`tile grow ${sel === 'coach' ? 'is-selected' : ''}`} style={{ minWidth: 260, flexDirection: 'row', alignItems: 'center' }} onClick={() => select('coach')}>
              <Avatar bot={coach} size="lg" />
              <div>
                <div className="cluster">
                  <h3>Coach Theo</h3>
                  <span className="badge is-success">Empfohlen</span>
                </div>
                <div className="text-sm muted">Spielt genau auf deinem Niveau (~{Math.round(playElo.r)}) und wächst mit dir.</div>
              </div>
            </div>
            <div className={`tile grow ${sel === nextOpponent.id ? 'is-selected' : ''}`} style={{ minWidth: 260, flexDirection: 'row', alignItems: 'center' }} onClick={() => select(nextOpponent.id)}>
              <Avatar bot={nextOpponent} size="lg" />
              <div>
                <h3>Nächste Herausforderung</h3>
                <div className="text-sm muted">
                  {nextOpponent.name} ({nextOpponent.elo}) – {nextOpponent.title}
                </div>
              </div>
            </div>
          </div>

          <div className="grid bot-grid">
            {BOTS.map((b) => {
              const r = results[b.id];
              return (
                <div key={b.id} className={`tile sa-bot-tile ${sel === b.id ? 'is-selected' : ''}`} onClick={() => select(b.id)}>
                  <Avatar bot={b} size="lg" />
                  <div className="sa-semibold">{b.name}</div>
                  <div className="text-xs muted">{b.title}</div>
                  <div className="cluster">
                    <span className="badge">{b.elo}</span>
                    {r && (
                      <span className="text-xs muted num">
                        {r.w}/{r.d}/{r.l}
                      </span>
                    )}
                    {r?.w ? (
                      <span title="Besiegt" className="sa-text-accent">
                        <Icon name="check" size={14} />
                      </span>
                    ) : null}
                  </div>
                </div>
              );
            })}
            <div className={`tile sa-bot-tile ${sel === 'custom' ? 'is-selected' : ''}`} onClick={() => select('custom')}>
              <div className="avatar lg sa-avatar-neutral">
                <Icon name="settings" size={22} />
              </div>
              <div className="sa-semibold">Eigene Stärke</div>
              <div className="text-xs muted">250 – 3200 Elo</div>
            </div>
          </div>
        </div>

        <div className="card sticky-card" ref={setupRef}>
          <div className="cluster">
            <Avatar bot={bot} size="xl" />
            <div>
              <h2>{bot.name}</h2>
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
          {games.length > 0 && (
            <Button variant="ghost" block className="sa-mt-8" onClick={() => navigate('/games')}>
              Meine Partien ({games.length})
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
              <span className="list-meta is-wrap">{games.length ? `${games.length} gespeichert` : 'Noch keine Partien'}</span>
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
    <div className="resume-card sa-mb-16" onClick={() => navigate(gameLink(a.botId, { color: a.userColor, tc: a.tc, assist: a.assist, course: a.courseId, resume: true }))}>
      <Avatar bot={bot} />
      <div className="grow">
        <div className="sa-semibold">Partie fortsetzen</div>
        <div className="text-xs muted">
          gegen {bot.name} ({bot.elo}) · {moves} {moves === 1 ? 'Zug' : 'Züge'} · du mit {a.userColor === 'white' ? 'Weiß' : 'Schwarz'}
        </div>
      </div>
      <IconButton
        icon="x"
        size="sm"
        label="Partie verwerfen"
        onClick={(e) => {
          e.stopPropagation();
          useStore.getState().setActiveGame(null);
        }}
      />
      <Icon name="play" size={18} className="sa-text-accent" />
    </div>
  );
}
