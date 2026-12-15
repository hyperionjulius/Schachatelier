// Lichess-Bereich: echte Partien spielen und die Lichess-Wertungen im Blick behalten.
// Alles, was die App ohnehin kann (Aufgaben, Eröffnungen, Analyse, Import), bleibt an seinem Platz
// und ist dort mit Lichess verknüpft – hier gibt es nichts doppelt.
import { useEffect, useId, useRef, useState } from 'react';
import { Button, Dialog, Icon, IconButton, Page, PageHeader, Seg, Spinner, Switch, navigate, toast, useRoute } from '../design/react/index.ts';
import { LichessConnectCard, LichessRatingChart, LichessRatings } from '../components/LichessConnect';
import { LICHESS_USERNAME, useStore } from '../lib/store';
import { PERF_LABEL, acceptChallenge, lichessApi, speedOf, syncLichess, tcLabel, useLichess, type ChallengeInfo, type LiveGameInfo } from '../lib/lichess';
import { fetchLichess } from '../lib/importGames';

let autoImported = false;

type Mode = 'seek' | 'friend';

interface Tc {
  v: string;
  l: string;
  time?: number;
  increment?: number;
  days?: number;
}

const SEEK_TCS: Tc[] = [
  { v: '10+0', l: '10+0', time: 10, increment: 0 },
  { v: '10+5', l: '10+5', time: 10, increment: 5 },
  { v: '15+10', l: '15+10', time: 15, increment: 10 },
  { v: '30+0', l: '30+0', time: 30, increment: 0 },
  { v: '30+20', l: '30+20', time: 30, increment: 20 },
  { v: 'd1', l: 'Fern 1 Tag', days: 1 },
  { v: 'd3', l: 'Fern 3 Tage', days: 3 },
];

const CHALLENGE_TCS: Tc[] = [
  { v: '3+2', l: '3+2', time: 3, increment: 2 },
  { v: '5+3', l: '5+3', time: 5, increment: 3 },
  ...SEEK_TCS,
];

function parseCustom(v: string): Tc | null {
  const m = v.trim().match(/^(\d{1,3})\s*[+ ]\s*(\d{1,3})$/);
  if (!m) return null;
  return { v, l: v, time: +m[1], increment: +m[2] };
}

function perfOf(tc: Tc): string {
  return tc.days ? 'correspondence' : speedOf((tc.time ?? 0) * 60, tc.increment ?? 0);
}

function tcOk(tc: Tc, mode: Mode): string | null {
  const speed = perfOf(tc);
  if (mode === 'seek' && (speed === 'bullet' || speed === 'blitz' || speed === 'ultraBullet')) return 'Bei der Gegnersuche erlaubt Lichess über diese Schnittstelle nur Schnellschach und länger (z. B. 10+0).';
  if (speed === 'bullet' || speed === 'ultraBullet') return 'Bullet ist über die Board-API nicht erlaubt.';
  return null;
}

function opponentLabel(g: LiveGameInfo) {
  const o = g.opponent;
  if (!o) return 'Gegner';
  if (o.ai) return `Lichess-KI Stufe ${o.ai}`;
  return `${o.username ?? 'Gegner'}${o.rating ? ` (${o.rating})` : ''}`;
}

function TcPicker({ mode, value, onChange }: { mode: Mode; value: string; onChange: (v: string) => void }) {
  const list = mode === 'seek' ? SEEK_TCS : CHALLENGE_TCS;
  const [custom, setCustom] = useState('');
  return (
    <div className="col" style={{ gap: 8 }}>
      <Seg label="Bedenkzeit" value={list.some((t) => t.v === value) ? value : ''} options={list.map((t) => ({ value: t.v, label: t.l }))} onChange={onChange} />
      <div className="row" style={{ gap: 6 }}>
        <input
          className="input"
          style={{ width: 150 }}
          placeholder="Eigene, z. B. 20+10"
          value={custom}
          onChange={(e) => {
            setCustom(e.target.value);
            if (parseCustom(e.target.value)) onChange(e.target.value.trim());
          }}
        />
        <span className="tiny dim">Minuten + Sekunden pro Zug</span>
      </div>
    </div>
  );
}

function findTc(mode: Mode, v: string): Tc | null {
  return (mode === 'seek' ? SEEK_TCS : CHALLENGE_TCS).find((t) => t.v === v) ?? parseCustom(v);
}

function FriendsPanel({ onChallenge }: { onChallenge?: (name: string) => void }) {
  const friends = useStore((s) => s.lichessFriends);
  const seeking = useLichess((s) => !!s.live.seek);
  const [username, setUsername] = useState('');
  const add = () => {
    const name = username.trim();
    const result = useStore.getState().addLichessFriend(name);
    if (result === 'invalid') {
      toast({ icon: 'alert', tone: 'danger', title: 'Ungültiger Benutzername', text: 'Nutze 2 bis 30 Zeichen aus A–Z, a–z, 0–9, Bindestrich und Unterstrich.' });
      return;
    }
    if (result === 'duplicate') {
      toast({ icon: 'user', title: `${name} ist schon in deiner Liste.` });
      return;
    }
    setUsername('');
    toast({ icon: 'checkCircle', title: `${name} hinzugefügt` });
  };

  return (
    <section className="card stack" aria-label="Freunde">
      <h2>Freunde</h2>
      <form className="cluster" onSubmit={(event) => { event.preventDefault(); add(); }}>
        <input
          className="input"
          style={{ flex: '1 1 190px', minWidth: 0 }}
          placeholder="Lichess-Benutzername"
          aria-label="Lichess-Benutzername hinzufügen"
          value={username}
          onChange={(event) => setUsername(event.target.value)}
          autoCapitalize="none" autoCorrect="off" spellCheck={false}
        />
        <Button type="submit" icon="plus" disabled={!username.trim()}>Freund hinzufügen</Button>
      </form>
      {friends.length > 0 && (
        <div className="list">
          {friends.map((name) => (
            <div className="list-row row wrap" key={name}>
              <a className="grow sa-semibold" style={{ flexBasis: 110, overflowWrap: 'anywhere' }} href={`https://lichess.org/@/${name}`} target="_blank" rel="noreferrer" title="Profil auf Lichess öffnen">
                @{name}
              </a>
              <div className="cluster gap-4">
                <Button size="sm" icon="sword" disabled={!onChallenge} onClick={() => onChallenge?.(name)}>Herausfordern</Button>
                <IconButton size="sm" icon="x" label={`${name} entfernen`} onClick={() => {
                  useStore.getState().removeLichessFriend(name);
                  toast({ icon: 'checkCircle', title: `${name} entfernt` });
                }} />
              </div>
            </div>
          ))}
        </div>
      )}
      <p className="text-xs muted">
        Die Liste bleibt im Atelier. {onChallenge ? 'Die Einladung sendest du erst unter „Partie starten“.'
          : seeking ? 'Beende zuerst die laufende Gegnersuche.' : 'Verbinde dein Lichess-Konto, um Freunde herauszufordern.'}
      </p>
    </section>
  );
}

function PlayPanel({ opponent, setOpponent }: { opponent: string | null; setOpponent: (value: string | null) => void }) {
  const seek = useLichess((s) => s.live.seek);
  const connected = useLichess((s) => s.live.connected);
  const perfs = useLichess((s) => s.account?.perfs);
  const friends = useStore((s) => s.lichessFriends);
  const mode: Mode = opponent === null ? 'seek' : 'friend';
  const friend = opponent ?? '';
  const validFriend = LICHESS_USERNAME.test(friend.trim());
  const [tcv, setTcv] = useState('10+5');
  const [rated, setRated] = useState(true);
  const [color, setColor] = useState<'random' | 'white' | 'black'>('random');
  const [busy, setBusy] = useState(false);
  const ratedId = useId();
  const blindId = useId();
  const [blind, setBlind] = useState(() => {
    try {
      return localStorage.getItem('lichess-blind') === '1';
    } catch {
      return false;
    }
  });
  const tc = findTc(mode, tcv);
  const problem = tc ? tcOk(tc, mode) : 'Bitte eine Bedenkzeit wählen.';
  const perfKey = tc ? perfOf(tc) : null;
  const perf = perfKey ? perfs?.[perfKey] : undefined;

  const setBlindPref = (v: boolean) => {
    setBlind(v);
    try {
      localStorage.setItem('lichess-blind', v ? '1' : '0');
    } catch {
      // ignorieren
    }
  };

  const start = async () => {
    if (!tc || problem) return;
    setBusy(true);
    const t = tc.days ? { days: tc.days } : { time: tc.time, increment: tc.increment };
    try {
      if (mode === 'seek') {
        const r = await lichessApi.seek({ ...t, rated, color: tc.days ? undefined : color === 'random' ? undefined : color });
        if (r.correspondence) toast({ icon: 'checkCircle', title: 'Fernschach-Gesuch erstellt', text: 'Die Partie startet, sobald jemand annimmt.' });
      } else {
        const name = friend.trim();
        if (!validFriend) return;
        await lichessApi.challenge({ username: name, ...t, rated, color });
        toast({ icon: 'sword', title: 'Herausforderung gesendet', text: `Warte auf ${name} …` });
      }
    } catch (e) {
      toast({ icon: 'alert', tone: 'danger', title: 'Lichess lehnt ab', text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };

  const [, setTick] = useState(0);
  useEffect(() => {
    if (!seek) return;
    const t = window.setInterval(() => setTick((x) => x + 1), 1000);
    return () => clearInterval(t);
  }, [seek]);

  if (seek) {
    const secs = Math.floor((Date.now() - seek.startedAt) / 1000);
    return (
      <div className="card col" style={{ gap: 12, alignItems: 'center', textAlign: 'center' }}>
        <span className="spinner" style={{ width: 28, height: 28 }} />
        <h3>Suche Gegner …</h3>
        <p className="small muted">
          {seek.days ? `Fernschach ${seek.days} Tage/Zug` : `${seek.time}+${seek.increment}`} · {seek.rated ? 'gewertet' : 'ungewertet'} · seit {secs} s
        </p>
        <p className="tiny dim">Sobald jemand annimmt, öffnet sich die Partie automatisch.</p>
        <button className="btn btn-danger" onClick={() => void lichessApi.cancelSeek().catch(() => {})}>
          <Icon name="x" /> Suche abbrechen
        </button>
      </div>
    );
  }

  return (
    <div className="card stack">
      <h3>Partie starten</h3>
      <Seg
        label="Spielmodus"
        value={mode}
        options={[
          { value: 'seek', label: 'Gegner suchen' },
          { value: 'friend', label: 'Freund herausfordern' },
        ]}
        onChange={(m) => {
          setOpponent(m === 'seek' ? null : friend);
          if (m === 'seek' && !findTc('seek', tcv)) setTcv('10+5');
        }}
      />
      {mode === 'friend' && (
        <div className="stack gap-8">
          {friends.length > 0 && (
            <div className="cluster" role="group" aria-label="Freund auswählen">
              {friends.map((name) => (
                <button key={name} type="button" className="chip sa-ellipsis" style={{ maxWidth: '100%' }}
                  aria-pressed={name.toLowerCase() === friend.trim().toLowerCase()} onClick={() => setOpponent(name)}>
                  {name}
                </button>
              ))}
            </div>
          )}
          <input className="input" aria-label="Gegner" placeholder="Lichess-Benutzername deines Freundes" value={friend} onChange={(e) => setOpponent(e.target.value)} autoCapitalize="none" autoCorrect="off" spellCheck={false} />
          {friend.trim() && !validFriend && <span className="text-xs text-warning">Ungültiger Lichess-Benutzername.</span>}
        </div>
      )}
      <div className="field">
        <span className="field-label">Bedenkzeit</span>
        <TcPicker mode={mode} value={tcv} onChange={setTcv} />
      </div>
      <div className="spread">
        <div>
          <label htmlFor={ratedId} className="field-label">Gewertet</label>
          <div className="field-help">
            {perfKey && !problem
              ? `Zählt für ${PERF_LABEL[perfKey] ?? perfKey}${perf ? ` – aktuell ${perf.rating}${perf.prov ? '?' : ''}` : ''}`
              : 'Zählt für deine Lichess-Wertung'}
          </div>
        </div>
        <Switch id={ratedId} checked={rated} onChange={setRated} />
      </div>
      {!(mode === 'seek' && tc?.days) && (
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
      )}
      <div className="spread">
        <div>
          <label htmlFor={blindId} className="field-label">Blind spielen</label>
          <div className="field-help">Figuren verdeckt, Züge per Stimme oder Text – gegen echte Gegner</div>
        </div>
        <Switch id={blindId} checked={blind} onChange={setBlindPref} />
      </div>
      {problem && <div className="text-xs text-warning">{problem}</div>}
      {!connected && <div className="text-xs muted">Verbindung zu Lichess wird aufgebaut …</div>}
      <Button variant="primary" size="lg" block icon={busy ? undefined : 'play'} onClick={() => void start()} disabled={busy || !!problem || (mode === 'friend' && !validFriend)}>
        {busy ? <Spinner /> : null} {mode === 'seek' ? 'Gegner suchen' : 'Herausfordern'}
      </Button>
      <p className="text-xs muted">
        Lichess-Regel für Apps wie diese: Gegnersuche ab Schnellschach, Blitz nur bei Herausforderungen, kein Bullet. Während der Partie sind Engine und Tutor gesperrt. Gegen Computer spielst du über „Spielen“ mit den Bots des Ateliers.
      </p>
    </div>
  );
}

function ChallengeRow({ c }: { c: ChallengeInfo }) {
  const myId = useLichess((s) => s.account?.id?.toLowerCase());
  const incoming = c.direction === 'in' || (!c.direction && Boolean(myId && c.challenger?.id?.toLowerCase() !== myId));
  const other = incoming ? c.challenger : c.destUser;
  const [busy, setBusy] = useState(false);
  const act = (a: 'accept' | 'decline' | 'cancel') => {
    setBusy(true);
    const action = a === 'accept' ? acceptChallenge(c) : lichessApi.challengeAction(c.id, a).then(() => null);
    return action
      .then((gameId) => {
        if (gameId) {
          toast({ icon: 'play', title: 'Herausforderung angenommen', text: other?.name ? `Partie gegen ${other.name} startet …` : 'Partie startet …' });
          navigate(`/lichess/game/${gameId}`);
        } else if (a === 'decline') {
          toast({ icon: 'checkCircle', title: 'Abgelehnt' });
        }
      })
      .catch((e: Error) => toast({ icon: 'alert', tone: 'danger', title: 'Nicht möglich', text: e.message }))
      .finally(() => setBusy(false));
  };
  return (
    <div className="line-item" style={{ cursor: 'default' }}>
      <div className="status sa-status-neutral">
        <Icon name={incoming ? 'sword' : 'clock'} size={15} />
      </div>
      <div className="grow" style={{ minWidth: 0 }}>
        <div style={{ fontWeight: 650 }}>
          {incoming ? 'Von' : 'An'} {other ? `${other.title ? `${other.title} ` : ''}${other.name}${other.rating ? ` (${other.rating})` : ''}` : 'offen'}
        </div>
        <div className="tiny dim">
          {tcLabel(c.timeControl)} · {c.rated ? 'gewertet' : 'ungewertet'} · {PERF_LABEL[c.speed] ?? c.speed}
          {c.color !== 'random' ? ` · ${incoming ? (c.color === 'white' ? 'du Schwarz' : 'du Weiß') : c.color === 'white' ? 'du Weiß' : 'du Schwarz'}` : ''}
        </div>
      </div>
      {incoming ? (
        <div className="row" style={{ gap: 6 }}>
          <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => void act('accept')}>
            {busy ? 'Nehme an …' : 'Annehmen'}
          </button>
          <button className="btn btn-sm" disabled={busy} onClick={() => void act('decline')}>
            Ablehnen
          </button>
        </div>
      ) : (
        <button className="btn btn-sm" disabled={busy} onClick={() => void act('cancel')}>
          Zurückziehen
        </button>
      )}
    </div>
  );
}

export default function LichessHub() {
  const { query } = useRoute();
  const phase = useLichess((s) => s.phase);
  const account = useLichess((s) => s.account);
  const valid = useLichess((s) => s.valid);
  const missing = useLichess((s) => s.missingScopes);
  const meta = useLichess((s) => s.meta);
  const live = useLichess((s) => s.live);
  const lichessGames = useStore((s) => s.games.filter((g) => g.source === 'lichess').length);
  const [perf, setPerf] = useState('rapid');
  const [opponent, setOpponent] = useState<string | null>(null);
  const playPanel = useRef<HTMLDivElement>(null);
  const prepareChallenge = (name: string) => {
    setOpponent(name);
    playPanel.current?.focus({ preventScroll: true });
    playPanel.current?.scrollIntoView?.({ block: 'start' });
  };
  const [confirmOff, setConfirmOff] = useState(false);

  useEffect(() => {
    void syncLichess(true);
  }, []);

  // Rückmeldung nach der Lichess-Anmeldung
  useEffect(() => {
    const o = query.get('oauth');
    if (!o) return;
    if (o === 'ok') toast({ icon: 'checkCircle', title: 'Mit Lichess verbunden' });
    else toast({ icon: 'alert', tone: 'danger', title: 'Verbindung fehlgeschlagen', text: query.get('msg') ?? undefined });
    navigate('/lichess', { replace: true });
    void syncLichess(true);
  }, [query]);

  // Neue Lichess-Partien (auch direkt auf lichess.org gespielte) einmal pro Sitzung übernehmen
  useEffect(() => {
    if (!account || autoImported) return;
    autoImported = true;
    fetchLichess(account.username, 15)
      .then((list) => {
        const n = useStore.getState().addGames(list.filter((c) => c.game.sans.length >= 2).map((c) => c.game));
        if (n) toast({ icon: 'download', title: `${n} neue Lichess-Partien übernommen`, text: 'Öffne sie zur Auswertung.' });
      })
      .catch(() => {});
  }, [account]);

  // Wertungsverlauf: die meistgespielte Spielart vorauswählen
  useEffect(() => {
    if (!account) return;
    const best = ['blitz', 'rapid', 'classical', 'bullet', 'correspondence'].sort((a, b) => (account.perfs[b]?.games ?? 0) - (account.perfs[a]?.games ?? 0))[0];
    setPerf(best);
  }, [account]);

  const disconnect = async (revoke: boolean) => {
    setConfirmOff(false);
    try {
      await lichessApi.disconnect(revoke);
      await syncLichess();
      toast({ icon: 'checkCircle', title: 'Lichess getrennt' });
    } catch (e) {
      toast({ icon: 'alert', tone: 'danger', title: 'Trennen fehlgeschlagen', text: (e as Error).message });
    }
  };

  const connectedView = phase === 'on' && valid !== false && account;

  return (
    <Page>
      <PageHeader
        title="Lichess"
        subtitle="Echte Partien gegen echte Gegner – und deine Lichess-Wertungen. Nach jeder Partie wertet das Atelier sie automatisch aus."
        back="/mehr"
        actions={
          connectedView ? (
            <span className="badge" title={live.connected ? 'Live-Verbindung steht' : live.error ?? 'Verbinde …'}>
              <span className={`status-dot ${live.connected ? 'is-success' : 'is-warning'}`} aria-hidden="true" />
              {live.connected ? 'Live' : 'Verbinde …'}
            </span>
          ) : undefined
        }
      />

      {phase === 'unknown' && (
        <div className="card empty">
          <span className="spinner" />
        </div>
      )}

      {(phase === 'off' || phase === 'offline' || (phase === 'on' && valid === false)) && <LichessConnectCard />}

      {phase === 'on' && valid !== false && !account && (
        <div className="card col" style={{ gap: 10 }}>
          <h3>Lichess gerade nicht erreichbar</h3>
          <p className="small muted">{useLichess.getState().error ?? 'Das Konto konnte nicht geladen werden.'}</p>
          <button className="btn" style={{ alignSelf: 'flex-start' }} onClick={() => void syncLichess(true)}>
            <Icon name="refresh" /> Nochmal versuchen
          </button>
        </div>
      )}

      {!connectedView && phase !== 'unknown' && <FriendsPanel />}

      {connectedView && account && (
        <>
          {missing.length > 0 && (
            <div className="feedback warn" style={{ marginBottom: 14 }}>
              <div className="icon">!</div>
              <div className="grow">
                <h3>Es fehlen Berechtigungen</h3>
                <p>
                  Dem Zugang fehlt: {missing.join(', ')}. Einige Funktionen gehen dann nicht. Am einfachsten neu verbinden:{' '}
                  <a href="/api/lichess/oauth/start">Bei Lichess anmelden</a>
                </p>
              </div>
            </div>
          )}

          <div className="split split-aside">
            <div className="col sa-min-0" style={{ gap: 16 }}>
              {live.games.length > 0 && (
                <div>
                  <div className="section-title">
                    <h2>Laufende Partien</h2>
                  </div>
                  <div className="col" style={{ gap: 8 }}>
                    {live.games.map((g) => (
                      <div key={g.gameId} className="line-item" onClick={() => navigate(`/lichess/game/${g.gameId}`)}>
                        {g.color ? (
                          <div className={`status ${g.color === 'white' ? 'sa-side-w' : 'sa-side-b'}`}>
                            {g.color === 'white' ? '♔' : '♚'}
                          </div>
                        ) : <Icon name="clock" size={16} />}
                        <div className="grow sa-min-0">
                          <div className="sa-semibold">gegen {opponentLabel(g)}</div>
                          <div className="tiny dim">
                            {PERF_LABEL[g.speed ?? ''] ?? g.speed} · {g.rated ? 'gewertet' : 'ungewertet'}
                          </div>
                        </div>
                        {g.isMyTurn != null && (g.isMyTurn ? <span className="badge is-success">Du bist am Zug</span> : <span className="badge">Gegner am Zug</span>)}
                        <Icon name="play" size={16} style={{ color: 'var(--accent)' }} />
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {live.challenges.length > 0 && (
                <div>
                  <div className="section-title">
                    <h2>Herausforderungen</h2>
                  </div>
                  <div className="col" style={{ gap: 8 }}>
                    {live.challenges.map((c) => (
                      <ChallengeRow key={c.id} c={c} />
                    ))}
                  </div>
                </div>
              )}

              <FriendsPanel onChallenge={live.seek ? undefined : prepareChallenge} />

              <div className="card">
                <div className="spread cluster" style={{ gap: 10, marginBottom: 12 }}>
                  <div className="row sa-min-0" style={{ gap: 10 }}>
                    <div className="avatar lg sa-avatar-neutral">
                      <Icon name="user" size={20} />
                    </div>
                    <div className="sa-min-0">
                      <h2 className="sa-lichess-user sa-ellipsis">
                        {account.title ? <span className="sa-text-warn">{account.title} </span> : null}
                        {account.username}
                      </h2>
                      <div className="tiny dim">
                        {account.count?.rated ? `${account.count.rated} gewertete Partien · ${account.count.win ?? 0}S ${account.count.draw ?? 0}R ${account.count.loss ?? 0}N · ` : 'Noch keine gewerteten Partien · '}
                        <a href={account.url} target="_blank" rel="noreferrer">
                          Profil auf lichess.org
                        </a>
                      </div>
                    </div>
                  </div>
                  <div className="row" style={{ gap: 6 }}>
                    <button className="btn btn-sm" onClick={() => void syncLichess(true)}>
                      <Icon name="refresh" /> Aktualisieren
                    </button>
                    <button className="btn btn-sm btn-ghost" onClick={() => setConfirmOff(true)}>
                      Trennen
                    </button>
                  </div>
                </div>
                <LichessRatings account={account} onSelect={setPerf} selected={perf} />
                <div className="tiny dim" style={{ marginTop: 6 }}>
                  „?“ = vorläufige Wertung: Lichess startet bei 1500 und stellt sie in den ersten gewerteten Partien schnell ein. Aufgaben zählen, wenn du sie im Training löst.
                </div>
                <div style={{ marginTop: 14 }}>
                  <LichessRatingChart username={account.username} perf={perf} />
                </div>
                {meta?.expiresAt ? <div className="tiny dim" style={{ marginTop: 8 }}>Zugang gültig bis {new Date(meta.expiresAt).toLocaleDateString('de-DE')}</div> : null}
              </div>

              <div className="feature-grid">
                <div className="feature-tile" onClick={() => navigate('/games')}>
                  <div className="icon-box">
                    <Icon name="grid" size={18} />
                  </div>
                  <div className="grow">
                    <div style={{ fontWeight: 650 }}>Deine Lichess-Partien</div>
                    <div className="tiny muted">{lichessGames ? `${lichessGames} in „Meine Partien“ – mit Auswertung` : 'Landen nach jeder Partie automatisch in „Meine Partien“'}</div>
                  </div>
                </div>
                <div className="feature-tile" onClick={() => navigate('/lichess/tv')}>
                  <div className="icon-box">
                    <Icon name="tv" size={18} />
                  </div>
                  <div className="grow">
                    <div style={{ fontWeight: 650 }}>Lichess-TV</div>
                    <div className="tiny muted">Top-Partien live, mit Stockfish und Sprachkommentar</div>
                  </div>
                </div>
              </div>
            </div>
            <div className="sticky-card sa-min-0" tabIndex={-1} ref={playPanel}>
              <PlayPanel opponent={opponent} setOpponent={setOpponent} />
            </div>
          </div>
        </>
      )}

      <Dialog
        open={confirmOff}
        onClose={() => setConfirmOff(false)}
        title="Lichess trennen?"
        actions={
          <>
            <Button variant="ghost" onClick={() => setConfirmOff(false)}>
              Abbrechen
            </Button>
            <Button onClick={() => void disconnect(false)}>Nur hier trennen</Button>
            <Button variant="danger" onClick={() => void disconnect(true)}>
              Trennen und widerrufen
            </Button>
          </>
        }
      >
        <p className="muted">Der Zugang wird vom Server gelöscht. Optional wird er auch auf Lichess widerrufen.</p>
      </Dialog>
    </Page>
  );
}
