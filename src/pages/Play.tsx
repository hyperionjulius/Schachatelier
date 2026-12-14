import { useRef, useState } from 'react';
import Icon from '../components/Icon';
import { Seg, Toggle } from '../components/ui';
import { BOTS, COACH_BOT, botById, type Bot } from '../lib/bots';
import { gameLink } from './Game';
import { useStore } from '../lib/store';
import { navigate } from '../lib/router';

export const TIME_CONTROLS = [
  { v: 'none', l: 'Ohne Uhr' },
  { v: '3+2', l: '3+2' },
  { v: '5+3', l: '5+3' },
  { v: '10+5', l: '10+5' },
  { v: '15+10', l: '15+10' },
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
        background: `color-mix(in srgb, ${bot.color} 14%, var(--panel-2))`,
        border: `1px solid ${bot.color}55`,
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

  const select = (id: string) => {
    setSel(id);
    // Auf dem Handy liegt die Partie-Einstellung unter der Bot-Liste
    if (window.matchMedia('(max-width: 900px)').matches) setTimeout(() => setupRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
  };

  const coach = COACH_BOT(playElo.r);
  const bot = sel === 'coach' ? coach : sel === 'custom' ? { ...coach, id: `custom-${customElo}`, name: `Eigene Stärke`, elo: customElo, emoji: '', color: '#868e96', bio: 'Stelle die Spielstärke frei zwischen 250 und 3200 ein.' } : BOTS.find((b) => b.id === sel)!;
  const nextOpponent = BOTS.find((b) => b.elo > playElo.r + 50 && !(results[b.id]?.w > 0)) ?? BOTS[BOTS.length - 1];

  const start = () => {
    const c = color === 'random' ? (Math.random() < 0.5 ? 'white' : 'black') : color;
    navigate(gameLink(bot.id, { color: c, tc, assist }));
  };

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1>Gegen Bots spielen</h1>
          <p>13 Persönlichkeiten von 250 bis 3200 Elo – plus ein Coach, der sich deinem Niveau anpasst.</p>
        </div>
        <div className="card-flat row" style={{ padding: '10px 16px' }}>
          <div className="stat">
            <span className="v" style={{ fontSize: 22 }}>{Math.round(playElo.r)}</span>
            <span className="l">Deine Spielstärke{playElo.games < 5 ? ' (vorläufig)' : ''}</span>
          </div>
        </div>
      </div>

      {active && <ResumeCard />}

      <div className="split split-aside">
        <div className="col" style={{ gap: 16 }}>
          <div className="row wrap" style={{ gap: 12 }}>
            <div className={`tile grow ${sel === 'coach' ? 'sel' : ''}`} style={{ minWidth: 260, flexDirection: 'row', alignItems: 'center', borderColor: sel === 'coach' ? 'var(--accent)' : undefined }} onClick={() => select('coach')}>
              <Avatar bot={coach} size="lg" />
              <div>
                <div className="row" style={{ gap: 6 }}>
                  <h3>Coach Theo</h3>
                  <span className="badge green">Empfohlen</span>
                </div>
                <div className="small muted">Spielt genau auf deinem Niveau (~{Math.round(playElo.r)}) und wächst mit dir.</div>
              </div>
            </div>
            <div className="tile grow" style={{ minWidth: 260, flexDirection: 'row', alignItems: 'center', borderColor: sel === nextOpponent.id ? 'var(--accent)' : undefined }} onClick={() => select(nextOpponent.id)}>
              <Avatar bot={nextOpponent} size="lg" />
              <div>
                <div className="row" style={{ gap: 6 }}>
                  <h3>Nächste Herausforderung</h3>
                </div>
                <div className="small muted">
                  {nextOpponent.name} ({nextOpponent.elo}) – {nextOpponent.title}
                </div>
              </div>
            </div>
          </div>

          <div className="grid bot-grid">
            {BOTS.map((b) => {
              const r = results[b.id];
              return (
                <div key={b.id} className="tile" style={{ alignItems: 'center', textAlign: 'center', borderColor: sel === b.id ? b.color : undefined, background: sel === b.id ? 'var(--panel-2)' : undefined }} onClick={() => select(b.id)}>
                  <Avatar bot={b} size="lg" />
                  <div style={{ fontWeight: 700 }}>{b.name}</div>
                  <div className="tiny muted">{b.title}</div>
                  <div className="row" style={{ gap: 6 }}>
                    <span className="badge gray">{b.elo}</span>
                    {r && (
                      <span className="tiny dim">
                        {r.w}/{r.d}/{r.l}
                      </span>
                    )}
                    {r?.w ? (
                      <span title="Besiegt" style={{ color: 'var(--accent)', display: 'inline-flex', alignItems: 'center' }}>
                        <Icon name="check" size={14} />
                      </span>
                    ) : null}
                  </div>
                </div>
              );
            })}
            <div className="tile" style={{ alignItems: 'center', textAlign: 'center', borderColor: sel === 'custom' ? 'var(--accent)' : undefined }} onClick={() => select('custom')}>
              <div className="avatar lg" style={{ background: 'var(--panel-2)', border: '1px solid var(--line-2)', color: 'var(--text-2)' }}>
                <Icon name="settings" size={22} />
              </div>
              <div style={{ fontWeight: 700 }}>Eigene Stärke</div>
              <div className="tiny muted">250 – 3200 Elo</div>
            </div>
          </div>
        </div>

        <div className="card sticky-card" ref={setupRef} style={{ scrollMarginTop: 60 }}>
          <div className="row" style={{ gap: 14 }}>
            <Avatar bot={bot} size="xl" />
            <div>
              <h2>{bot.name}</h2>
              <div className="small muted">{bot.title}</div>
              <span className="badge gray" style={{ marginTop: 6 }}>
                {bot.elo} Elo
              </span>
            </div>
          </div>
          <p className="small muted" style={{ margin: '14px 0' }}>
            {bot.bio}
          </p>
          {sel === 'custom' && (
            <div style={{ marginBottom: 14 }}>
              <div className="spread small">
                <span className="muted">Spielstärke</span>
                <b>{customElo}</b>
              </div>
              <input type="range" min={250} max={3200} step={50} value={customElo} onChange={(e) => setCustomElo(+e.target.value)} style={{ width: '100%', accentColor: 'var(--accent)' }} />
            </div>
          )}
          <div className="divider" />
          <div className="col" style={{ gap: 14 }}>
            <div>
              <div className="small muted" style={{ marginBottom: 6 }}>
                Deine Farbe
              </div>
              <Seg
                value={color}
                options={[
                  { v: 'white', l: '♔ Weiß' },
                  { v: 'random', l: 'Zufall' },
                  { v: 'black', l: '♚ Schwarz' },
                ]}
                onChange={setColor}
              />
            </div>
            <div>
              <div className="small muted" style={{ marginBottom: 6 }}>
                Bedenkzeit
              </div>
              <Seg value={tc} options={TIME_CONTROLS} onChange={setTc} />
            </div>
            <div className="spread">
              <div>
                <div style={{ fontWeight: 600 }}>Lernmodus</div>
                <div className="tiny muted">Warnt vor groben Fehlern, erlaubt Tipps und Zurücknehmen.</div>
              </div>
              <Toggle on={assist} onChange={setAssist} />
            </div>
          </div>
          <button className="btn btn-primary btn-lg btn-block" style={{ marginTop: 18 }} onClick={start}>
            <Icon name="play" /> Partie starten
          </button>
          {games.length > 0 && (
            <button className="btn btn-ghost btn-block" style={{ marginTop: 8 }} onClick={() => navigate('/games')}>
              Meine Partien ({games.length})
            </button>
          )}
        </div>
      </div>

      <div className="section">
        <div className="section-title">
          <h2>Mehr zum Spielen</h2>
        </div>
        <div className="feature-grid">
          <div className="feature-tile" onClick={() => navigate('/lichess')}>
            <div className="icon-box" style={{ background: 'var(--accent-soft)', border: '1px solid var(--line-2)', color: 'var(--accent)' }}>
              <Icon name="globe" size={18} />
            </div>
            <div className="grow">
              <div style={{ fontWeight: 650 }}>Auf Lichess spielen</div>
              <div className="tiny muted">Echte Gegner, Freunde oder Lichess-KI – mit Auswertung danach</div>
            </div>
          </div>
          <div className="feature-tile" onClick={() => navigate('/local')}>
            <div className="icon-box" style={{ background: 'var(--panel-2)', border: '1px solid var(--line-2)', color: 'var(--text-2)' }}>
              <Icon name="users" size={18} />
            </div>
            <div className="grow">
              <div style={{ fontWeight: 650 }}>Zu zweit</div>
              <div className="tiny muted">Am selben Gerät gegeneinander, mit Uhr</div>
            </div>
          </div>
          <div className="feature-tile" onClick={() => navigate('/clock')}>
            <div className="icon-box" style={{ background: 'var(--panel-2)', border: '1px solid var(--line-2)', color: 'var(--text-2)' }}>
              <Icon name="clock" size={18} />
            </div>
            <div className="grow">
              <div style={{ fontWeight: 650 }}>Schachuhr</div>
              <div className="tiny muted">Fürs echte Brett – Handy in die Mitte legen</div>
            </div>
          </div>
          <div className="feature-tile" onClick={() => navigate('/import')}>
            <div className="icon-box" style={{ background: 'var(--panel-2)', border: '1px solid var(--line-2)', color: 'var(--text-2)' }}>
              <Icon name="download" size={18} />
            </div>
            <div className="grow">
              <div style={{ fontWeight: 650 }}>Partien importieren</div>
              <div className="tiny muted">Von Lichess, Chess.com oder als PGN analysieren</div>
            </div>
          </div>
          <div className="feature-tile" onClick={() => navigate('/games')}>
            <div className="icon-box" style={{ background: 'var(--panel-2)', border: '1px solid var(--line-2)', color: 'var(--text-2)' }}>
              <Icon name="grid" size={18} />
            </div>
            <div className="grow">
              <div style={{ fontWeight: 650 }}>Meine Partien</div>
              <div className="tiny muted">{games.length ? `${games.length} gespeichert` : 'Noch keine Partien'}</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Hinweis auf eine unterbrochene Bot-Partie */
export function ResumeCard() {
  const a = useStore((s) => s.activeGame);
  if (!a) return null;
  const bot = botById(a.botId, a.botElo);
  const moves = Math.ceil(a.sans.length / 2);
  return (
    <div className="resume-card" style={{ marginBottom: 16 }} onClick={() => navigate(gameLink(a.botId, { color: a.userColor, tc: a.tc, assist: a.assist, course: a.courseId, resume: true }))}>
      <Avatar bot={bot} />
      <div className="grow">
        <div style={{ fontWeight: 700 }}>Partie fortsetzen</div>
        <div className="tiny muted">
          gegen {bot.name} ({bot.elo}) · {moves} {moves === 1 ? 'Zug' : 'Züge'} · du mit {a.userColor === 'white' ? 'Weiß' : 'Schwarz'}
        </div>
      </div>
      <button
        className="btn btn-ghost btn-sm"
        title="Partie verwerfen"
        onClick={(e) => {
          e.stopPropagation();
          useStore.getState().setActiveGame(null);
        }}
      >
        <Icon name="x" />
      </button>
      <Icon name="play" size={18} style={{ color: 'var(--accent)' }} />
    </div>
  );
}
