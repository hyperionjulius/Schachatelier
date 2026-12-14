// Lichess-Zentrale: Konto, Wertungen, echte Partien starten, Herausforderungen, laufende Partien und Werkzeuge.
import { useEffect, useMemo, useState } from 'react';
import Icon from '../components/Icon';
import { Seg, Toggle, toast } from '../components/ui';
import { LichessConnectCard, LichessRatingChart, LichessRatings } from '../components/LichessConnect';
import { navigate, useRoute } from '../lib/router';
import { useStore } from '../lib/store';
import { allCourses } from '../lib/openings';
import { parseCoursePgn } from '../lib/coursePgn';
import { PERF_LABEL, lichessApi, speedOf, syncLichess, tcLabel, useLichess, type ChallengeInfo, type LiveGameInfo } from '../lib/lichess';
import { fetchLichess, outcomeFor } from '../lib/importGames';

let autoImported = false;

type Mode = 'seek' | 'friend' | 'ai';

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

function tcOk(tc: Tc, mode: Mode): string | null {
  if (tc.days) return null;
  const speed = speedOf((tc.time ?? 0) * 60, tc.increment ?? 0);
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
      <Seg value={list.some((t) => t.v === value) ? value : ''} options={list.map((t) => ({ v: t.v, l: t.l }))} onChange={onChange} />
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

function PlayPanel() {
  const seek = useLichess((s) => s.live.seek);
  const connected = useLichess((s) => s.live.connected);
  const [mode, setMode] = useState<Mode>('seek');
  const [tcv, setTcv] = useState('10+5');
  const [rated, setRated] = useState(true);
  const [color, setColor] = useState<'random' | 'white' | 'black'>('random');
  const [friend, setFriend] = useState('');
  const [level, setLevel] = useState(3);
  const [busy, setBusy] = useState(false);
  const [blind, setBlind] = useState(() => {
    try {
      return localStorage.getItem('lichess-blind') === '1';
    } catch {
      return false;
    }
  });
  const tc = findTc(mode, tcv);
  const problem = tc ? tcOk(tc, mode) : 'Bitte eine Bedenkzeit wählen.';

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
        if (r.correspondence) toast({ icon: '✓', title: 'Fernschach-Gesuch erstellt', text: 'Die Partie startet, sobald jemand annimmt.' });
      } else if (mode === 'friend') {
        const name = friend.trim();
        if (!name) return;
        await lichessApi.challenge({ username: name, ...t, rated, color });
        toast({ icon: '⚔', title: 'Herausforderung gesendet', text: `Warte auf ${name} …` });
      } else {
        const r = await lichessApi.challengeAi({ level, ...t, color });
        if (r.gameId) navigate(`/lichess/game/${r.gameId}`);
      }
    } catch (e) {
      toast({ icon: '!', title: 'Lichess lehnt ab', text: (e as Error).message });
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
    <div className="card col" style={{ gap: 14 }}>
      <h2 style={{ fontSize: 19 }}>Auf Lichess spielen</h2>
      <Seg
        value={mode}
        options={[
          { v: 'seek', l: 'Gegner suchen' },
          { v: 'friend', l: 'Freund herausfordern' },
          { v: 'ai', l: 'Lichess-KI' },
        ]}
        onChange={(m) => {
          setMode(m);
          if (m === 'seek' && !findTc('seek', tcv)) setTcv('10+5');
        }}
      />
      {mode === 'friend' && (
        <input className="input" placeholder="Lichess-Benutzername deines Freundes" value={friend} onChange={(e) => setFriend(e.target.value)} autoCapitalize="none" autoCorrect="off" spellCheck={false} />
      )}
      {mode === 'ai' && (
        <div>
          <div className="spread small">
            <span className="muted">Stärke</span>
            <b>Stufe {level}</b>
          </div>
          <input type="range" min={1} max={8} step={1} value={level} onChange={(e) => setLevel(+e.target.value)} style={{ width: '100%', accentColor: 'var(--accent)' }} />
        </div>
      )}
      <div>
        <div className="small muted" style={{ marginBottom: 6 }}>
          Bedenkzeit
        </div>
        <TcPicker mode={mode} value={tcv} onChange={setTcv} />
      </div>
      {mode !== 'ai' && (
        <div className="spread">
          <div>
            <div style={{ fontWeight: 600 }}>Gewertet</div>
            <div className="tiny muted">Zählt für deine Lichess-Wertung</div>
          </div>
          <Toggle on={rated} onChange={setRated} />
        </div>
      )}
      {!(mode === 'seek' && tc?.days) && (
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
      )}
      <div className="spread">
        <div>
          <div style={{ fontWeight: 600 }}>Blind spielen</div>
          <div className="tiny muted">Figuren verdeckt, Züge per Stimme oder Text – gegen echte Gegner</div>
        </div>
        <Toggle on={blind} onChange={setBlindPref} />
      </div>
      {problem && <div className="tiny" style={{ color: 'var(--gold)' }}>{problem}</div>}
      {!connected && <div className="tiny dim">Verbindung zu Lichess wird aufgebaut …</div>}
      <button className="btn btn-primary btn-lg btn-block" onClick={() => void start()} disabled={busy || !!problem || (mode === 'friend' && !friend.trim())}>
        {busy ? <span className="spinner" /> : <Icon name="play" />} {mode === 'seek' ? 'Gegner suchen' : mode === 'friend' ? 'Herausfordern' : 'Partie starten'}
      </button>
      <p className="tiny dim">
        Lichess-Regel für Apps wie diese: Gegnersuche ab Schnellschach, Blitz nur bei Herausforderungen und gegen die KI, kein Bullet. Während der Partie sind Engine und Tutor gesperrt.
      </p>
    </div>
  );
}

function ChallengeRow({ c }: { c: ChallengeInfo }) {
  const incoming = c.direction === 'in';
  const other = incoming ? c.challenger : c.destUser;
  const act = (a: 'accept' | 'decline' | 'cancel') =>
    lichessApi
      .challengeAction(c.id, a)
      .then(() => a === 'decline' && toast({ icon: '✓', title: 'Abgelehnt' }))
      .catch((e: Error) => toast({ icon: '!', title: 'Nicht möglich', text: e.message }));
  return (
    <div className="line-item" style={{ cursor: 'default' }}>
      <div className="status" style={{ background: 'var(--panel-3)' }}>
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
          <button className="btn btn-primary btn-sm" onClick={() => void act('accept')}>
            Annehmen
          </button>
          <button className="btn btn-sm" onClick={() => void act('decline')}>
            Ablehnen
          </button>
        </div>
      ) : (
        <button className="btn btn-sm" onClick={() => void act('cancel')}>
          Zurückziehen
        </button>
      )}
    </div>
  );
}

function StudyExport() {
  const customCourses = useStore((s) => s.customCourses);
  const lines = useStore((s) => s.lines);
  const courses = useMemo(() => allCourses().filter((c) => c.lines.length), [customCourses]); // eslint-disable-line react-hooks/exhaustive-deps
  const [courseId, setCourseId] = useState(() => customCourses[0]?.id ?? courses[0]?.id ?? '');
  const [onlyLearned, setOnlyLearned] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ url: string; imported: number; failed: number } | null>(null);
  const course = courses.find((c) => c.id === courseId);

  const exportNow = async () => {
    if (!course) return;
    const chosen = course.lines.filter((l) => !onlyLearned || course.custom || lines[`${course.id}/${l.id}`]?.learned);
    if (!chosen.length) {
      toast({ icon: '!', title: 'Keine Linien', text: 'In diesem Kurs ist noch keine Linie gelernt.' });
      return;
    }
    const chapters = chosen.map((l) => {
      const parsed = parseCoursePgn(l.pgn);
      let text = '';
      parsed.moves.forEach((m, i) => {
        if (i % 2 === 0) text += `${i / 2 + 1}. `;
        text += m.san + ' ';
        if (m.comment) text += `{ ${m.comment.replace(/[{}]/g, '')} } ${i % 2 === 0 ? `${Math.floor(i / 2) + 1}... ` : ''}`;
      });
      const intro = parsed.intro ? `{ ${parsed.intro.replace(/[{}]/g, '')} } ` : '';
      const pgn = `[Event "${course.name} – ${l.name}"]\n[Site "Schachatelier"]\n[Result "*"]\n\n${intro}${text.trim()} *`;
      return { name: l.name.slice(0, 100), pgn, orientation: course.side };
    });
    setBusy(true);
    setResult(null);
    try {
      const r = await lichessApi.study({ name: `${course.name} (Schachatelier)`.slice(0, 100), chapters, visibility: 'private' });
      setResult({ url: r.url, imported: r.imported, failed: r.failed.length });
      toast({ icon: '✓', title: 'Studie angelegt', text: `${r.imported} Kapitel exportiert` });
    } catch (e) {
      toast({ icon: '!', title: 'Export fehlgeschlagen', text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card col" style={{ gap: 10 }}>
      <h3>Repertoire als Lichess-Studie</h3>
      <p className="tiny muted">Legt eine private Studie auf Lichess an – jede Linie wird ein Kapitel, Kommentare bleiben erhalten.</p>
      <select className="input" value={courseId} onChange={(e) => setCourseId(e.target.value)}>
        {courses.map((c) => (
          <option key={c.id} value={c.id}>
            {c.custom ? '★ ' : ''}
            {c.name} ({c.side === 'white' ? 'Weiß' : 'Schwarz'}, {c.lines.length} Linien)
          </option>
        ))}
      </select>
      {course && !course.custom && (
        <div className="spread">
          <span className="small">Nur gelernte Linien</span>
          <Toggle on={onlyLearned} onChange={setOnlyLearned} />
        </div>
      )}
      <button className="btn" onClick={() => void exportNow()} disabled={busy || !course}>
        {busy ? <span className="spinner" /> : <Icon name="upload" />} Als Studie exportieren
      </button>
      {result && (
        <div className="small">
          {result.imported} Kapitel exportiert{result.failed ? `, ${result.failed} fehlgeschlagen` : ''} ·{' '}
          <a href={result.url} target="_blank" rel="noreferrer">
            Studie öffnen
          </a>
        </div>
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
  const games = useStore((s) => s.games);
  const [perf, setPerf] = useState('rapid');
  const [confirmOff, setConfirmOff] = useState(false);
  const recent = games.filter((g) => g.source === 'lichess').slice(0, 6);

  useEffect(() => {
    void syncLichess(true);
  }, []);

  // Rückmeldung nach der Lichess-Anmeldung
  useEffect(() => {
    const o = query.get('oauth');
    if (!o) return;
    if (o === 'ok') toast({ icon: '✓', title: 'Mit Lichess verbunden' });
    else toast({ icon: '!', title: 'Verbindung fehlgeschlagen', text: query.get('msg') ?? undefined });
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
        if (n) toast({ icon: '📥', title: `${n} neue Lichess-Partien übernommen`, text: 'Öffne sie zur Auswertung.' });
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
      toast({ icon: '✓', title: 'Lichess getrennt' });
    } catch (e) {
      toast({ icon: '!', title: 'Trennen fehlgeschlagen', text: (e as Error).message });
    }
  };

  const connectedView = phase === 'on' && valid !== false && account;

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1>Lichess</h1>
          <p>Echte Partien, deine Wertung und Lichess-Aufgaben – mit allen Trainingswerkzeugen des Schachateliers drumherum.</p>
        </div>
        {connectedView && (
          <div className="row" style={{ gap: 8 }}>
            <span className="status-tag" title={live.connected ? 'Live-Verbindung steht' : live.error ?? 'Verbinde …'}>
              <span className={`signal ${live.connected ? 'ready' : ''}`} aria-hidden />
              {live.connected ? 'Live' : 'Verbinde …'}
            </span>
          </div>
        )}
      </div>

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

          <div className="card" style={{ marginBottom: 16 }}>
            <div className="spread wrap" style={{ gap: 10, marginBottom: 12 }}>
              <div className="row" style={{ gap: 10 }}>
                <div className="avatar lg" style={{ background: 'var(--panel-2)', border: '1px solid var(--line-2)' }}>
                  <Icon name="user" size={20} />
                </div>
                <div>
                  <h2 style={{ fontSize: 20 }}>
                    {account.title ? <span style={{ color: 'var(--gold)' }}>{account.title} </span> : null}
                    {account.username}
                  </h2>
                  <a className="tiny" href={account.url} target="_blank" rel="noreferrer">
                    Profil auf lichess.org
                  </a>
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
            <div style={{ marginTop: 14 }}>
              <LichessRatingChart username={account.username} perf={perf} />
            </div>
            {meta?.expiresAt ? <div className="tiny dim" style={{ marginTop: 8 }}>Zugang gültig bis {new Date(meta.expiresAt).toLocaleDateString('de-DE')}</div> : null}
          </div>

          {(live.games.length > 0 || live.challenges.length > 0) && (
            <div className="section" style={{ marginTop: 0 }}>
              {live.games.length > 0 && (
                <>
                  <div className="section-title">
                    <h2>Laufende Partien</h2>
                  </div>
                  <div className="col" style={{ gap: 8, marginBottom: 16 }}>
                    {live.games.map((g) => (
                      <div key={g.gameId} className="line-item" onClick={() => navigate(`/lichess/game/${g.gameId}`)}>
                        <div className="status" style={{ background: g.color === 'white' ? '#e9ebee' : '#15171c', color: g.color === 'white' ? '#111' : '#eee', border: '1px solid var(--line-2)' }}>
                          {g.color === 'white' ? '♔' : '♚'}
                        </div>
                        <div className="grow" style={{ minWidth: 0 }}>
                          <div style={{ fontWeight: 650 }}>gegen {opponentLabel(g)}</div>
                          <div className="tiny dim">
                            {PERF_LABEL[g.speed ?? ''] ?? g.speed} · {g.rated ? 'gewertet' : 'ungewertet'}
                          </div>
                        </div>
                        {g.isMyTurn ? <span className="badge green">Du bist am Zug</span> : <span className="badge gray">Gegner am Zug</span>}
                        <Icon name="play" size={16} style={{ color: 'var(--accent)' }} />
                      </div>
                    ))}
                  </div>
                </>
              )}
              {live.challenges.length > 0 && (
                <>
                  <div className="section-title">
                    <h2>Herausforderungen</h2>
                  </div>
                  <div className="col" style={{ gap: 8, marginBottom: 16 }}>
                    {live.challenges.map((c) => (
                      <ChallengeRow key={c.id} c={c} />
                    ))}
                  </div>
                </>
              )}
            </div>
          )}

          <div className="split split-aside">
            <div className="col" style={{ gap: 16 }}>
              <div className="feature-grid">
                <div className="feature-tile" onClick={() => navigate('/lichess/puzzles')}>
                  <div className="icon-box">
                    <Icon name="puzzle" size={18} />
                  </div>
                  <div className="grow">
                    <div style={{ fontWeight: 650 }}>Lichess-Aufgaben</div>
                    <div className="tiny muted">Gewertet – zählt für deine Lichess-Aufgabenwertung ({account.perfs.puzzle?.rating ?? '–'})</div>
                  </div>
                </div>
                <div className="feature-tile" onClick={() => navigate('/lichess/tv')}>
                  <div className="icon-box">
                    <Icon name="eye" size={18} />
                  </div>
                  <div className="grow">
                    <div style={{ fontWeight: 650 }}>Lichess-TV mit Kommentar</div>
                    <div className="tiny muted">Top-Partien live, mit Stockfish und Sprachkommentar</div>
                  </div>
                </div>
                <div
                  className="feature-tile"
                  onClick={() => {
                    useStore.getState().setSettings({ lichessUser: account.username });
                    navigate('/import');
                  }}
                >
                  <div className="icon-box">
                    <Icon name="download" size={18} />
                  </div>
                  <div className="grow">
                    <div style={{ fontWeight: 650 }}>Ältere Partien importieren</div>
                    <div className="tiny muted">Neue Lichess-Partien kommen automatisch dazu</div>
                  </div>
                </div>
              </div>

              <div>
                <div className="section-title">
                  <h2>Letzte Lichess-Partien</h2>
                </div>
                {recent.length ? (
                  <div className="col" style={{ gap: 8 }}>
                    {recent.map((g) => {
                      const o = outcomeFor(g);
                      return (
                        <div key={g.id} className="line-item" onClick={() => navigate(`/review/${g.id}`)}>
                          <div className="status" style={{ background: g.userColor === 'white' ? '#e9ebee' : '#15171c', color: g.userColor === 'white' ? '#111' : '#eee', border: '1px solid var(--line-2)' }}>
                            {g.userColor === 'white' ? '♔' : '♚'}
                          </div>
                          <div className="grow" style={{ minWidth: 0 }}>
                            <div style={{ fontWeight: 650, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              gegen {g.botName} {g.botElo > 0 && <span className="dim small">({g.botElo})</span>}
                            </div>
                            <div className="tiny dim">
                              {new Date(g.date).toLocaleDateString('de-DE')} · {g.timeControl === 'none' ? '' : `${g.timeControl} · `}
                              {g.review ? 'ausgewertet' : 'noch nicht ausgewertet'}
                              {g.opening ? ` · ${g.opening}` : ''}
                            </div>
                          </div>
                          <span className={`badge ${o === 'win' ? 'green' : o === 'draw' ? 'gray' : 'red'}`}>{o === 'win' ? 'Sieg' : o === 'draw' ? 'Remis' : 'Niederlage'}</span>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="card-flat small muted">Noch keine Lichess-Partien hier gespielt. Nach jeder Partie wird automatisch ausgewertet, und deine Fehler landen im Training.</div>
                )}
              </div>

              <StudyExport />
            </div>
            <div className="sticky-card">
              <PlayPanel />
            </div>
          </div>
        </>
      )}

      {confirmOff && (
        <div className="modal-back" onClick={() => setConfirmOff(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h2>Lichess trennen?</h2>
            <p className="muted" style={{ margin: '10px 0 18px' }}>
              Der Zugang wird vom Server gelöscht. Optional wird er auch auf Lichess widerrufen.
            </p>
            <div className="row wrap" style={{ justifyContent: 'flex-end', gap: 8 }}>
              <button className="btn" onClick={() => setConfirmOff(false)}>
                Abbrechen
              </button>
              <button className="btn" onClick={() => void disconnect(false)}>
                Nur hier trennen
              </button>
              <button className="btn btn-danger" onClick={() => void disconnect(true)}>
                Trennen und widerrufen
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
