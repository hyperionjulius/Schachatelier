import { useId, useRef, useState } from 'react';
import { Button, Icon, IconButton, Page, PageHeader, QuickAccess, Seg, StatLine, Switch, navigate, type QuickItem } from '../design/react/index.ts';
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

interface PlaySetup {
  opponent: string;
  customElo: number;
  color: 'white' | 'random' | 'black';
  tc: string;
  assist: boolean;
}

const SETUP_KEY = 'schachatelier.playSetup';
const DEFAULT_SETUP: PlaySetup = { opponent: 'coach', customElo: 1200, color: 'random', tc: 'none', assist: true };

function loadSetup(): PlaySetup {
  try {
    const raw = localStorage.getItem(SETUP_KEY);
    if (!raw) return DEFAULT_SETUP;
    const v = JSON.parse(raw) as Partial<PlaySetup>;
    return {
      opponent: typeof v.opponent === 'string' ? v.opponent : DEFAULT_SETUP.opponent,
      customElo: typeof v.customElo === 'number' ? clampElo(v.customElo) : DEFAULT_SETUP.customElo,
      color: v.color === 'white' || v.color === 'black' || v.color === 'random' ? v.color : DEFAULT_SETUP.color,
      tc: TIME_CONTROLS.some((t) => t.value === v.tc) ? (v.tc as string) : DEFAULT_SETUP.tc,
      assist: typeof v.assist === 'boolean' ? v.assist : DEFAULT_SETUP.assist,
    };
  } catch {
    return DEFAULT_SETUP;
  }
}

function saveSetup(s: PlaySetup) {
  try {
    localStorage.setItem(SETUP_KEY, JSON.stringify(s));
  } catch {
    // privater Modus o. Ä. – Einstellungen gelten dann nur für diese Sitzung
  }
}

function clampElo(v: number) {
  return Math.max(250, Math.min(3200, Math.round(v / 10) * 10 || 1200));
}

function customBot(base: Bot, elo: number): Bot {
  return { ...base, id: `custom-${elo}`, name: `Eigene Stärke (${elo})`, elo, emoji: '', color: '#868e96', title: 'Frei einstellbar', bio: 'Stockfish auf genau der Stärke, die du einstellst (250–3200 Elo).' };
}

export default function Play() {
  const playElo = useStore((s) => s.playElo);
  const results = useStore((s) => s.botResults);
  const games = useStore((s) => s.games);
  const pausedGames = useStore((s) => s.pausedGames);
  const active = useStore((s) => s.activeGame);
  const lichessReady = useLichessReady();
  const lichessAccount = useLichess((s) => s.account);
  const [setup, setSetupState] = useState<PlaySetup>(loadSetup);
  const [eloDraft, setEloDraft] = useState(String(setup.customElo));
  const setupRef = useRef<HTMLDivElement>(null);
  const assistId = useId();
  const opponentId = useId();
  const eloId = useId();

  const setSetup = (patch: Partial<PlaySetup>) =>
    setSetupState((cur) => {
      const next = { ...cur, ...patch };
      saveSetup(next);
      return next;
    });

  const coach = COACH_BOT(playElo.r);
  const sel = setup.opponent === 'custom' || setup.opponent === 'coach' || BOTS.some((b) => b.id === setup.opponent) ? setup.opponent : 'coach';
  const bot: Bot = sel === 'coach' ? coach : sel === 'custom' ? customBot(coach, setup.customElo) : BOTS.find((b) => b.id === sel)!;
  const nextOpponent = BOTS.find((b) => b.elo > playElo.r + 50 && !(results[b.id]?.w > 0)) ?? BOTS[BOTS.length - 1];
  const defeatedCount = BOTS.filter((b) => (results[b.id]?.w ?? 0) > 0).length;
  const totalSavedGames = games.length + pausedGames.length + (active && !pausedGames.some((p) => p.id === active.id) ? 1 : 0);
  const lichessKeys = lichessReady && lichessAccount ? mainPerfs(lichessAccount, 2) : [];
  const lastBotGame = games.find((g) => (!g.source || g.source === 'bot') && g.botId !== 'coach');
  const lastBot = lastBotGame ? botById(lastBotGame.botId, playElo.r) : null;
  const record = results[bot.id];

  const launch = (botId: string, o: Partial<Pick<PlaySetup, 'color' | 'tc' | 'assist'>> = {}) => {
    const color = o.color ?? setup.color;
    const c = color === 'random' ? (Math.random() < 0.5 ? 'white' : 'black') : color;
    navigate(gameLink(botId, { color: c, tc: o.tc ?? setup.tc, assist: o.assist ?? setup.assist }));
  };

  const pick = (id: string) => {
    setSetup({ opponent: id });
    if (window.matchMedia('(max-width: 1023.98px), (hover: none)').matches) {
      setTimeout(() => setupRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
    }
  };

  const commitElo = (raw: string) => {
    const n = clampElo(Number.parseInt(raw, 10));
    setEloDraft(String(n));
    setSetup({ customElo: n });
  };

  const quickItems: QuickItem[] = [
    {
      lead: <Avatar bot={nextOpponent} />,
      title: `Nächste Herausforderung: ${nextOpponent.name}`,
      meta: `${nextOpponent.elo} Elo · ${nextOpponent.title}`,
      onSelect: () => launch(nextOpponent.id),
    },
  ];
  if (lastBot && lastBot.id !== nextOpponent.id) {
    quickItems.push({
      lead: <Avatar bot={lastBot} />,
      title: `Revanche gegen ${lastBot.name}`,
      meta: `${lastBot.elo} Elo · zuletzt ${lastBotGame!.result === '1/2-1/2' ? 'Remis' : (lastBotGame!.result === '1-0') === (lastBotGame!.userColor === 'white') ? 'gewonnen' : 'verloren'}`,
      onSelect: () => launch(lastBot.id),
    });
  }
  if (lichessReady) {
    quickItems.push({
      icon: 'globe',
      title: 'Auf Lichess spielen',
      meta: 'Echte Gegner oder Freunde – gewertet',
      onSelect: () => navigate('/lichess'),
    });
  }

  return (
    <Page>
      <PageHeader title="Spielen" />

      <StatLine
        items={[
          { value: Math.round(playElo.r), label: playElo.games < 5 ? 'Spielstärke (vorläufig)' : 'Spielstärke' },
          { value: `${defeatedCount}/${BOTS.length}`, label: 'Bots besiegt' },
          totalSavedGames > 0 && { value: totalSavedGames, label: 'Partien', onClick: () => navigate('/games') },
          ...lichessKeys.map((k) => {
            const p = lichessAccount?.perfs?.[k];
            return {
              value: p ? `${p.rating}${p.prov ? '?' : ''}` : '–',
              label: `Lichess ${PERF_LABEL[k]}`,
              tone: p?.prog ? (p.prog > 0 ? ('up' as const) : ('down' as const)) : undefined,
              onClick: () => navigate('/lichess'),
            };
          }),
        ]}
      />

      {active && <ResumeCard />}

      <div className="split split-aside">
        <div className="stack">
          <QuickAccess
            lead={<Avatar bot={coach} size="lg" />}
            title="Coach Theo"
            meta={`Passt sich dir an · spielt gerade ~${Math.round(playElo.r)}`}
            action={{ label: 'Spielen', icon: 'play', onClick: () => launch('coach') }}
            items={quickItems}
          />

          <section className="card stack" ref={setupRef} aria-labelledby={`${opponentId}-h`}>
            <div className="card-head">
              <h2 className="card-title" id={`${opponentId}-h`}>
                Eigene Partie
              </h2>
              {record ? (
                <span className="text-xs muted num" title="Siege / Remis / Niederlagen gegen diesen Gegner">
                  {record.w}/{record.d}/{record.l}
                </span>
              ) : null}
            </div>

            <div className="field">
              <label className="field-label" htmlFor={opponentId}>
                Gegner
              </label>
              <div className="sa-opponent-row">
                <Avatar bot={bot} />
                <select id={opponentId} className="select" value={sel} onChange={(e) => pick(e.target.value)}>
                  <optgroup label="Passt sich an">
                    <option value="coach">Coach Theo – dein Niveau (~{Math.round(playElo.r)})</option>
                  </optgroup>
                  <optgroup label="Persönlichkeiten">
                    {BOTS.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name} – {b.elo}
                        {results[b.id]?.w ? ' ✓' : ''} · {b.title}
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="Frei">
                    <option value="custom">Eigene Stärke (Elo eingeben)</option>
                  </optgroup>
                </select>
              </div>
              <span className="field-help">{bot.bio}</span>
            </div>

            {sel === 'custom' && (
              <div className="field">
                <label className="field-label" htmlFor={eloId}>
                  Spielstärke (Elo)
                </label>
                <div className="sa-elo-row">
                  <input
                    id={eloId}
                    className="input num"
                    type="number"
                    inputMode="numeric"
                    min={250}
                    max={3200}
                    step={10}
                    value={eloDraft}
                    onChange={(e) => setEloDraft(e.target.value)}
                    onBlur={(e) => commitElo(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') commitElo((e.target as HTMLInputElement).value);
                    }}
                  />
                  <input
                    type="range"
                    className="sa-range"
                    aria-label="Spielstärke grob einstellen"
                    min={250}
                    max={3200}
                    step={50}
                    value={setup.customElo}
                    onChange={(e) => {
                      setEloDraft(e.target.value);
                      setSetup({ customElo: +e.target.value });
                    }}
                  />
                </div>
              </div>
            )}

            <div className="field">
              <span className="field-label">Deine Farbe</span>
              <Seg
                label="Deine Farbe"
                block
                value={setup.color}
                options={[
                  { value: 'white', label: '♔ Weiß' },
                  { value: 'random', label: 'Zufall' },
                  { value: 'black', label: '♚ Schwarz' },
                ]}
                onChange={(v) => setSetup({ color: v })}
              />
            </div>
            <div className="field">
              <span className="field-label">Bedenkzeit</span>
              <Seg label="Bedenkzeit" value={setup.tc} options={TIME_CONTROLS} onChange={(v) => setSetup({ tc: v })} />
            </div>
            <div className="spread">
              <div>
                <label htmlFor={assistId} className="field-label">
                  Lernmodus
                </label>
                <div className="field-help">Warnt vor groben Fehlern, erlaubt Tipps und Zurücknehmen.</div>
              </div>
              <Switch id={assistId} checked={setup.assist} onChange={(v) => setSetup({ assist: v })} />
            </div>
            <Button variant="primary" size="lg" block icon="play" onClick={() => launch(bot.id)}>
              Gegen {sel === 'custom' ? `${setup.customElo} Elo` : bot.name} spielen
            </Button>
          </section>
        </div>

        <section className="section sa-play-more" aria-labelledby="sa-play-more-h">
          <div className="section-head">
            <h2 id="sa-play-more-h">Mehr zum Spielen</h2>
          </div>
          <div className="list is-boxed">
            {[
              { icon: 'globe' as const, title: 'Lichess', meta: 'Echte Gegner, Freunde, gewertet', to: '/lichess' },
              { icon: 'users' as const, title: 'Zu zweit', meta: 'Am selben Gerät, mit Uhr', to: '/local' },
              { icon: 'clock' as const, title: 'Schachuhr', meta: 'Fürs echte Brett', to: '/clock' },
              { icon: 'download' as const, title: 'Partien importieren', meta: 'Lichess, Chess.com oder PGN', to: '/import' },
              { icon: 'grid' as const, title: 'Meine Partien', meta: totalSavedGames ? `${totalSavedGames} gespeichert` : 'Noch keine Partien', to: '/games' },
            ].map((r) => (
              <button key={r.to} type="button" className="list-row" onClick={() => navigate(r.to)}>
                <span className="list-lead">
                  <Icon name={r.icon} size={20} />
                </span>
                <span className="list-body">
                  <span className="list-title">{r.title}</span>
                  <span className="list-meta">{r.meta}</span>
                </span>
                <span className="list-trail">
                  <Icon name="right" size={20} />
                </span>
              </button>
            ))}
          </div>
        </section>
      </div>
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
