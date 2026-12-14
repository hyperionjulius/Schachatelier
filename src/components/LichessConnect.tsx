// Bausteine rund um das Lichess-Konto: Verbinden/Trennen, Wertungsübersicht, Wertungsverlauf.
import { useEffect, useMemo, useState } from 'react';
import Icon from './Icon';
import { toast } from './ui';
import { navigate } from '../lib/router';
import { PERF_LABEL, TOKEN_CREATE_URL, lichessApi, syncLichess, useLichess, type LichessAccount } from '../lib/lichess';

/** Verbinden per Lichess-Anmeldung (OAuth) oder persönlichem Token */
export function LichessConnectCard({ compact = false }: { compact?: boolean }) {
  const phase = useLichess((s) => s.phase);
  const valid = useLichess((s) => s.valid);
  const error = useLichess((s) => s.error);
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [showToken, setShowToken] = useState(false);

  if (phase === 'offline') {
    return (
      <div className="card">
        <h3>Server nicht erreichbar</h3>
        <p className="small muted" style={{ marginTop: 6 }}>
          Die Lichess-Verbindung läuft über deinen Schachatelier-Server (Docker). Öffne die App über die Server-Adresse, z. B. http://homeserver:4848.
        </p>
      </div>
    );
  }

  const saveToken = async () => {
    const t = token.trim();
    if (!t) return;
    setBusy(true);
    try {
      await lichessApi.saveToken(t);
      setToken('');
      await syncLichess(true);
      toast({ icon: '✓', title: 'Lichess verbunden' });
    } catch (e) {
      toast({ icon: '!', title: 'Token nicht gespeichert', text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card col" style={{ gap: 12 }}>
      {!compact && (
        <div className="row" style={{ gap: 12 }}>
          <div className="icon-box" style={{ width: 44, height: 44, borderRadius: 12, display: 'grid', placeItems: 'center', background: 'var(--panel-2)', border: '1px solid var(--line-2)' }}>
            <Icon name="link" size={20} />
          </div>
          <div>
            <h2 style={{ fontSize: 19 }}>Mit Lichess verbinden</h2>
            <p className="small muted">Dann kannst du hier echte Partien spielen, Freunde herausfordern, gewertete Lichess-Aufgaben lösen und Repertoires als Studie exportieren.</p>
          </div>
        </div>
      )}
      {valid === false && error && (
        <div className="feedback bad">
          <div className="icon">!</div>
          <div>
            <p style={{ color: 'var(--text)' }}>{error}</p>
          </div>
        </div>
      )}
      <a className="btn btn-primary btn-lg" href="/api/lichess/oauth/start">
        <Icon name="link" /> Bei Lichess anmelden
      </a>
      <p className="tiny dim">
        Du wirst zu lichess.org weitergeleitet und bestätigst dort die Berechtigungen. Kein Passwort landet im Schachatelier – nur ein Zugangsschlüssel, verschlüsselt auf deinem Server.
      </p>
      {!showToken ? (
        <button className="btn btn-ghost btn-sm" onClick={() => setShowToken(true)}>
          Stattdessen persönlichen Token eintragen
        </button>
      ) : (
        <div className="col" style={{ gap: 8 }}>
          <div className="small">
            1.{' '}
            <a href={TOKEN_CREATE_URL} target="_blank" rel="noreferrer">
              Token auf Lichess erstellen
            </a>{' '}
            (die nötigen Rechte sind schon angehakt) · 2. hier einfügen:
          </div>
          <div className="row" style={{ gap: 6 }}>
            <input className="input grow" type="password" placeholder="lip_…" value={token} onChange={(e) => setToken(e.target.value)} />
            <button className="btn" onClick={() => void saveToken()} disabled={!token.trim() || busy}>
              {busy ? <span className="spinner" /> : 'Speichern'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

const MAIN_PERFS = ['bullet', 'blitz', 'rapid', 'classical', 'correspondence', 'puzzle'];

/** Wertungen des Kontos als Kachelreihe */
export function LichessRatings({ account, onSelect, selected }: { account: LichessAccount; onSelect?: (perf: string) => void; selected?: string }) {
  const perfs = account.perfs ?? {};
  return (
    <div className="kpi-strip" style={{ flexWrap: 'wrap' }}>
      {MAIN_PERFS.map((k) => {
        const p = perfs[k];
        return (
          <div
            key={k}
            className="stat"
            style={{ cursor: onSelect ? 'pointer' : undefined, opacity: p?.games ? 1 : 0.55, outline: selected === k ? '1px solid var(--accent)' : undefined, borderRadius: 8, padding: selected === k ? '2px 6px' : undefined }}
            onClick={() => onSelect?.(k)}
          >
            <span className="l">{PERF_LABEL[k]}</span>
            <span className="v">
              {p?.rating ?? '–'}
              {p?.prov ? <span className="tiny dim">?</span> : null}
            </span>
            <span className={`d ${p?.prog ? (p.prog > 0 ? 'up' : 'down') : 'dim'}`}>
              {p?.prog ? `${p.prog > 0 ? '+' : '−'}${Math.abs(p.prog)}` : `${p?.games ?? 0} Partien`}
            </span>
          </div>
        );
      })}
      {perfs.storm?.score ? (
        <div className="stat">
          <span className="l">Puzzle Storm</span>
          <span className="v">{perfs.storm.score}</span>
          <span className="d dim">{perfs.storm.runs ?? 0} Läufe</span>
        </div>
      ) : null}
    </div>
  );
}

/** Wertungsverlauf der letzten 12 Monate für eine Spielart */
export function LichessRatingChart({ username, perf }: { username: string; perf: string }) {
  const [data, setData] = useState<{ name: string; points: [number, number, number, number][] }[] | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    let alive = true;
    lichessApi
      .ratingHistory(username)
      .then((r) => alive && setData(r.data))
      .catch((e: Error) => alive && setErr(e.message));
    return () => {
      alive = false;
    };
  }, [username]);

  const series = useMemo(() => {
    if (!data) return null;
    const name = PERF_LABEL[perf] ?? perf;
    const en: Record<string, string> = { bullet: 'Bullet', blitz: 'Blitz', rapid: 'Rapid', classical: 'Classical', correspondence: 'Correspondence', puzzle: 'Puzzles' };
    const s = data.find((d) => d.name === en[perf] || d.name === name);
    if (!s) return [];
    const since = Date.now() - 365 * 86_400_000;
    return s.points.map(([y, m, d, r]) => ({ t: new Date(y, m, d).getTime(), r })).filter((p) => p.t >= since);
  }, [data, perf]);

  if (err) return <div className="tiny dim">Verlauf nicht verfügbar: {err}</div>;
  if (!series) return <div className="tiny dim">Lade Wertungsverlauf …</div>;
  if (series.length < 2) return <div className="tiny dim">In den letzten 12 Monaten keine {PERF_LABEL[perf] ?? perf}-Partien.</div>;

  const w = 600;
  const h = 140;
  const t0 = series[0].t;
  const t1 = series[series.length - 1].t || t0 + 1;
  const rs = series.map((p) => p.r);
  const lo = Math.min(...rs) - 15;
  const hi = Math.max(...rs) + 15;
  const x = (t: number) => ((t - t0) / Math.max(1, t1 - t0)) * (w - 8) + 4;
  const y = (r: number) => h - 6 - ((r - lo) / Math.max(1, hi - lo)) * (h - 12);
  const path = series.map((p, i) => `${i ? 'L' : 'M'}${x(p.t).toFixed(1)},${y(p.r).toFixed(1)}`).join(' ');
  const last = series[series.length - 1];
  return (
    <div>
      <svg viewBox={`0 0 ${w} ${h}`} width="100%" height={h} preserveAspectRatio="none" role="img" aria-label={`Wertungsverlauf ${PERF_LABEL[perf] ?? perf}`}>
        <path d={`${path} L${x(last.t)},${h} L${x(t0)},${h} Z`} fill="var(--accent-soft)" stroke="none" />
        <path d={path} fill="none" stroke="var(--accent)" strokeWidth={2} vectorEffect="non-scaling-stroke" />
      </svg>
      <div className="spread tiny dim">
        <span>{new Date(t0).toLocaleDateString('de-DE', { month: 'short', year: '2-digit' })}</span>
        <span>
          Tief {Math.min(...rs)} · Hoch {Math.max(...rs)} · aktuell {last.r}
        </span>
        <span>{new Date(t1).toLocaleDateString('de-DE', { month: 'short', year: '2-digit' })}</span>
      </div>
    </div>
  );
}

/** Kompakte Karte für die Startseite */
export function LichessSummaryCard() {
  const phase = useLichess((s) => s.phase);
  const account = useLichess((s) => s.account);
  const games = useLichess((s) => s.live.games);
  const challenges = useLichess((s) => s.live.challenges);
  if (phase !== 'on' || !account) return null;
  const myTurn = games.filter((g) => g.isMyTurn).length;
  const incoming = challenges.filter((c) => c.direction === 'in').length;
  const p = account.perfs ?? {};
  return (
    <div className="card" style={{ cursor: 'pointer' }} onClick={() => navigate('/lichess')}>
      <div className="spread" style={{ marginBottom: 10 }}>
        <div className="row" style={{ gap: 8 }}>
          <Icon name="link" size={16} style={{ color: 'var(--accent)' }} />
          <b>Lichess · {account.username}</b>
        </div>
        <div className="row" style={{ gap: 6 }}>
          {myTurn > 0 && <span className="badge green">{myTurn} am Zug</span>}
          {incoming > 0 && <span className="badge gold">{incoming} Herausforderung{incoming > 1 ? 'en' : ''}</span>}
          {games.length > 0 && !myTurn && <span className="badge gray">{games.length} läuft</span>}
        </div>
      </div>
      <div className="row wrap" style={{ gap: 18 }}>
        {(['blitz', 'rapid', 'classical', 'puzzle'] as const).map((k) => (
          <div key={k} className="stat">
            <span className="l">{PERF_LABEL[k]}</span>
            <span className="v" style={{ fontSize: 20 }}>
              {p[k]?.rating ?? '–'}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
