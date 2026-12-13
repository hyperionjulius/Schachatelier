import { useState } from 'react';
import Icon from '../components/Icon';
import { Seg, toast } from '../components/ui';
import { useStore } from '../lib/store';
import { navigate } from '../lib/router';
import { fetchChessCom, fetchLichess, outcomeFor, parsePgnGames, playable, type ImportCandidate } from '../lib/importGames';

type Src = 'lichess' | 'chesscom' | 'pgn';

export default function ImportGames() {
  const settings = useStore((s) => s.settings);
  const games = useStore((s) => s.games);
  const [src, setSrc] = useState<Src>(() => (settings.chesscomUser && !settings.lichessUser ? 'chesscom' : 'lichess'));
  const [user, setUser] = useState(() => (src === 'chesscom' ? settings.chesscomUser : settings.lichessUser));
  const [pgn, setPgn] = useState('');
  const [color, setColor] = useState<'auto' | 'white' | 'black'>('auto');
  const [list, setList] = useState<ImportCandidate[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const have = new Set(games.map((g) => g.id));

  const switchSrc = (s: Src) => {
    setSrc(s);
    setList(null);
    setError('');
    if (s !== 'pgn') setUser(s === 'chesscom' ? settings.chesscomUser : settings.lichessUser);
  };

  const load = async () => {
    setError('');
    setList(null);
    if (src === 'pgn') {
      const found = parsePgnGames(pgn, color, useStore.getState().profile.name).filter((c) => playable(c.game));
      if (!found.length) setError('Im Text wurde keine gültige Partie gefunden.');
      setList(found);
      return;
    }
    const name = user.trim();
    if (!name) return;
    setLoading(true);
    try {
      const found = (src === 'lichess' ? await fetchLichess(name) : await fetchChessCom(name)).filter((c) => playable(c.game));
      useStore.getState().setSettings(src === 'lichess' ? { lichessUser: name } : { chesscomUser: name });
      setList(found);
      if (!found.length) setError('Keine passenden Partien gefunden (nur Standardschach wird übernommen).');
    } catch (e) {
      setError(e instanceof Error && e.message !== 'Failed to fetch' ? e.message : 'Keine Verbindung – das Gerät braucht für den Import Internet.');
    } finally {
      setLoading(false);
    }
  };

  const importOne = (c: ImportCandidate, open: boolean) => {
    if (!have.has(c.game.id)) useStore.getState().addGames([c.game]);
    if (open) navigate(`/review/${c.game.id}`);
  };

  const importAll = () => {
    if (!list) return;
    const n = useStore.getState().addGames(list.map((c) => c.game));
    toast({ icon: '📥', title: n ? `${n} Partien importiert` : 'Alles schon vorhanden', text: n ? 'Tippe eine Partie an, um sie analysieren zu lassen.' : undefined });
  };

  const fresh = list?.filter((c) => !have.has(c.game.id)).length ?? 0;

  return (
    <div className="page" style={{ maxWidth: 900 }}>
      <div className="page-header">
        <div>
          <h1>Partien importieren</h1>
          <p>Hole deine echten Partien ins Schachatelier: Stockfish analysiert sie wie eine Bot-Partie, und deine Fehler werden zu persönlichen Trainingsaufgaben.</p>
        </div>
      </div>

      <div className="card col" style={{ gap: 14 }}>
        <Seg
          value={src}
          options={[
            { v: 'lichess', l: '🐴 Lichess' },
            { v: 'chesscom', l: '♟️ Chess.com' },
            { v: 'pgn', l: '📄 PGN einfügen' },
          ]}
          onChange={switchSrc}
        />
        {src !== 'pgn' ? (
          <form
            className="row"
            onSubmit={(e) => {
              e.preventDefault();
              void load();
            }}
          >
            <input className="input grow" placeholder={src === 'lichess' ? 'Lichess-Benutzername' : 'Chess.com-Benutzername'} value={user} onChange={(e) => setUser(e.target.value)} autoCapitalize="none" autoCorrect="off" spellCheck={false} />
            <button className="btn btn-primary" type="submit" disabled={loading || !user.trim()}>
              {loading ? <span className="spinner" /> : <Icon name="download" />} Laden
            </button>
          </form>
        ) : (
          <>
            <textarea className="input" rows={7} placeholder="[Event &quot;…&quot;] 1. e4 e5 2. Sf3 …  (auch mehrere Partien auf einmal)" value={pgn} onChange={(e) => setPgn(e.target.value)} />
            <div className="spread" style={{ flexWrap: 'wrap' }}>
              <div className="row small muted" style={{ gap: 8 }}>
                Ich hatte:
                <Seg
                  value={color}
                  options={[
                    { v: 'auto', l: 'Automatisch' },
                    { v: 'white', l: 'Weiß' },
                    { v: 'black', l: 'Schwarz' },
                  ]}
                  onChange={setColor}
                />
              </div>
              <button className="btn btn-primary" onClick={() => void load()} disabled={!pgn.trim()}>
                <Icon name="search" /> Lesen
              </button>
            </div>
          </>
        )}
        <p className="tiny dim">
          {src === 'lichess'
            ? 'Lädt deine letzten 30 beendeten Partien über die öffentliche Lichess-Schnittstelle. Kein Passwort nötig.'
            : src === 'chesscom'
              ? 'Lädt deine Partien der letzten Monate über die öffentliche Chess.com-Schnittstelle. Kein Passwort nötig.'
              : 'Funktioniert mit PGN aus jeder Quelle, z. B. aus Turnierprogrammen oder anderen Apps. „Automatisch“ erkennt deine Farbe an deinem Namen im Profil.'}
        </p>
        {error && <div className="feedback bad"><div className="icon">!</div><div><p style={{ color: 'var(--text)' }}>{error}</p></div></div>}
      </div>

      {list && list.length > 0 && (
        <div className="section">
          <div className="section-title">
            <h2>{list.length} Partien gefunden</h2>
            <button className="btn btn-primary btn-sm" onClick={importAll} disabled={!fresh}>
              <Icon name="download" /> {fresh ? `${fresh} neue importieren` : 'Alle importiert'}
            </button>
          </div>
          <div className="col" style={{ gap: 8 }}>
            {list.map((c) => {
              const g = c.game;
              const o = outcomeFor(g);
              const done = have.has(g.id);
              return (
                <div key={g.id} className="line-item" onClick={() => importOne(c, true)}>
                  <div className="status" style={{ background: g.userColor === 'white' ? '#e9ebee' : '#15171c', color: g.userColor === 'white' ? '#111' : '#eee', border: '1px solid var(--line-2)' }}>
                    {g.userColor === 'white' ? '♔' : '♚'}
                  </div>
                  <div className="grow">
                    <div style={{ fontWeight: 650, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      gegen {g.botName} {g.botElo > 0 && <span className="dim small">({g.botElo})</span>}
                    </div>
                    <div className="tiny dim" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {new Date(g.date).toLocaleDateString('de-DE')} · {c.speed} · {Math.ceil(g.sans.length / 2)} Züge{g.opening ? ` · ${g.opening}` : ''}
                    </div>
                  </div>
                  <span className={`badge ${o === 'win' ? 'green' : o === 'draw' ? 'gray' : 'red'}`}>{o === 'win' ? 'Sieg' : o === 'draw' ? 'Remis' : 'Niederlage'}</span>
                  {done ? (
                    <span className="tiny dim" title="Bereits importiert">
                      ✓
                    </span>
                  ) : (
                    <button
                      className="btn btn-sm btn-icon"
                      title="Nur importieren"
                      onClick={(e) => {
                        e.stopPropagation();
                        importOne(c, false);
                      }}
                    >
                      <Icon name="plus" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
