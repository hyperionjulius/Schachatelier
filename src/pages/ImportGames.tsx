import { useState } from 'react';
import { Button, Icon, IconButton, Page, PageHeader, Seg, Spinner, navigate, toast } from '../design/react/index.ts';
import { useStore } from '../lib/store';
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
    toast({ icon: 'download', title: n ? `${n} Partien importiert` : 'Alles schon vorhanden', text: n ? 'Tippe eine Partie an, um sie analysieren zu lassen.' : undefined });
  };

  const fresh = list?.filter((c) => !have.has(c.game.id)).length ?? 0;

  return (
    <Page width="narrow">
      <PageHeader
        title="Partien importieren"
        subtitle="Hole deine echten Partien ins Schachatelier – Stockfish analysiert sie und deine Fehler werden zu Aufgaben."
        back="/games"
      />

      <div className="card stack">
        <Seg
          label="Quelle"
          value={src}
          options={[
            { value: 'lichess', label: 'Lichess', icon: 'globe' },
            { value: 'chesscom', label: 'Chess.com', icon: 'grid' },
            { value: 'pgn', label: 'PGN einfügen', icon: 'edit' },
          ]}
          onChange={switchSrc}
        />
        {src !== 'pgn' ? (
          <form
            className="cluster"
            onSubmit={(e) => {
              e.preventDefault();
              void load();
            }}
          >
            <input className="input grow" placeholder={src === 'lichess' ? 'Lichess-Benutzername' : 'Chess.com-Benutzername'} value={user} onChange={(e) => setUser(e.target.value)} autoCapitalize="none" autoCorrect="off" spellCheck={false} />
            <Button variant="primary" type="submit" icon={loading ? undefined : 'download'} disabled={loading || !user.trim()}>
              {loading ? <Spinner /> : null} Laden
            </Button>
          </form>
        ) : (
          <>
            <textarea className="textarea" rows={7} placeholder="[Event &quot;…&quot;] 1. e4 e5 2. Sf3 …  (auch mehrere Partien auf einmal)" value={pgn} onChange={(e) => setPgn(e.target.value)} />
            <div className="spread wrap">
              <div className="cluster text-sm muted">
                <span>Ich hatte:</span>
                <Seg
                  label="Eigene Farbe"
                  value={color}
                  options={[
                    { value: 'auto', label: 'Automatisch' },
                    { value: 'white', label: 'Weiß' },
                    { value: 'black', label: 'Schwarz' },
                  ]}
                  onChange={setColor}
                />
              </div>
              <Button variant="primary" icon="search" onClick={() => void load()} disabled={!pgn.trim()}>
                Lesen
              </Button>
            </div>
          </>
        )}
        <p className="text-xs muted">
          {src === 'lichess'
            ? 'Lädt deine letzten 30 beendeten Partien über die öffentliche Lichess-Schnittstelle. Kein Passwort nötig.'
            : src === 'chesscom'
              ? 'Lädt deine Partien der letzten Monate über die öffentliche Chess.com-Schnittstelle. Kein Passwort nötig.'
              : 'Funktioniert mit PGN aus jeder Quelle, z. B. aus Turnierprogrammen oder anderen Apps. „Automatisch“ erkennt deine Farbe an deinem Namen im Profil.'}
        </p>
        {error ? (
          <div className="notice is-danger">
            <Icon name="alert" size={20} />
            <div className="notice-body">{error}</div>
          </div>
        ) : null}
      </div>

      {list && list.length > 0 && (
        <section className="section">
          <div className="section-head">
            <h2>{list.length} Partien gefunden</h2>
            <Button variant="primary" size="sm" icon="download" onClick={importAll} disabled={!fresh}>
              {fresh ? `${fresh} neue importieren` : 'Alle importiert'}
            </Button>
          </div>
          <div className="list is-boxed">
            {list.map((c) => {
              const g = c.game;
              const o = outcomeFor(g);
              const done = have.has(g.id);
              return (
                <div key={g.id} className="list-row sa-clickable" onClick={() => importOne(c, true)}>
                  <span className={`list-lead ${g.userColor === 'white' ? 'sa-side-w' : 'sa-side-b'}`}>
                    {g.userColor === 'white' ? '♔' : '♚'}
                  </span>
                  <span className="list-body">
                    <span className="list-title">
                      gegen {g.botName} {g.botElo > 0 ? <span className="muted num">({g.botElo})</span> : null}
                    </span>
                    <span className="list-meta">
                      {new Date(g.date).toLocaleDateString('de-DE')} · {c.speed} · {Math.ceil(g.sans.length / 2)} Züge{g.opening ? ` · ${g.opening}` : ''}
                    </span>
                  </span>
                  <span className="list-trail">
                    <span className={`badge ${o === 'win' ? 'is-success' : o === 'draw' ? '' : 'is-danger'}`}>
                      {o === 'win' ? 'Sieg' : o === 'draw' ? 'Remis' : 'Niederlage'}
                    </span>
                    {done ? (
                      <Icon name="check" size={18} className="muted" />
                    ) : (
                      <IconButton
                        icon="plus"
                        size="sm"
                        label="Nur importieren"
                        onClick={(e) => {
                          e.stopPropagation();
                          importOne(c, false);
                        }}
                      />
                    )}
                  </span>
                </div>
              );
            })}
          </div>
        </section>
      )}
    </Page>
  );
}
