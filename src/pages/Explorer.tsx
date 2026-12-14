import { useEffect, useMemo, useState } from 'react';
import { Chess } from 'chess.js';
import type { Key } from '@lichess-org/chessground/types';
import Board, { type DrawShape } from '../components/Board';
import { Seg } from '../components/ui';
import Icon from '../components/Icon';
import { loadOpenings, allCourses, type OpeningEntry, type TrieNode } from '../lib/openings';
import { lineSans } from '../lib/coursePgn';
import { useStore } from '../lib/store';
import { navigate } from '../lib/router';
import { epd, fenAfterSans, formatSan, moveToUci } from '../lib/chess';
import { moveSound } from '../lib/sound';
import { formatEval, getEngine, type EngineLine } from '../lib/engine';

interface MastersMove {
  uci: string;
  san: string;
  white: number;
  draws: number;
  black: number;
  averageRating?: number;
}

interface MastersData {
  white: number;
  draws: number;
  black: number;
  moves: MastersMove[];
  opening?: { eco: string; name: string };
}

export default function Explorer() {
  const notation = useStore((s) => s.settings.notation);
  const [data, setData] = useState<Awaited<ReturnType<typeof loadOpenings>> | null>(null);
  const [path, setPath] = useState<string[]>([]);
  const [orientation, setOrientation] = useState<'white' | 'black'>('white');
  const [search, setSearch] = useState('');
  const [hover, setHover] = useState<string | null>(null);
  const [evalLine, setEvalLine] = useState<EngineLine | null>(null);
  const [source, setSource] = useState<'eco' | 'masters'>('eco');
  const [masters, setMasters] = useState<MastersData | null>(null);
  const [mastersErr, setMastersErr] = useState<string | null>(null);
  const [mastersLoading, setMastersLoading] = useState(false);

  useEffect(() => {
    void loadOpenings().then(setData);
  }, []);

  const fen = useMemo(() => fenAfterSans(path), [path]);
  const node = useMemo(() => {
    if (!data) return null;
    let n: TrieNode | undefined = data.root;
    for (const s of path) {
      n = n?.children.get(s);
      if (!n) return null;
    }
    return n;
  }, [data, path]);
  const named = data?.byEpd.get(epd(fen));

  useEffect(() => {
    setEvalLine(null);
    const eng = getEngine('analysis');
    eng.stop();
    let alive = true;
    void eng.search(fen, { depth: 16 }).then((r) => alive && setEvalLine(r.lines[0] ?? null));
    return () => {
      alive = false;
    };
  }, [fen]);

  useEffect(() => {
    if (source !== 'masters') return;
    let alive = true;
    const ctrl = new AbortController();
    setMasters(null);
    setMastersLoading(true);
    setMastersErr(null);
    fetch(`/api/lichess/explore?fen=${encodeURIComponent(fen)}&db=masters`, { signal: ctrl.signal })
      .then(async (r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return (await r.json()) as MastersData;
      })
      .then((d) => {
        if (alive) setMasters(d);
      })
      .catch((e: unknown) => {
        if (alive && !(e instanceof DOMException && e.name === 'AbortError')) {
          setMasters(null);
          setMastersErr('Meisterexplorer benötigt den Schachatelier-Server mit Internetverbindung.');
        }
      })
      .finally(() => {
        if (alive) setMastersLoading(false);
      });
    return () => {
      alive = false;
      ctrl.abort();
    };
  }, [fen, source]);

  const children = node ? [...node.children.values()].sort((a, b) => b.count - a.count) : [];
  const total = children.reduce((n, c) => n + c.count, 0);

  const courseHits = useMemo(() => {
    const out: { courseId: string; course: string; line: string; lineId: string }[] = [];
    for (const c of allCourses())
      for (const l of c.lines) {
        const s = lineSans(l.pgn);
        if (s.length > path.length && path.every((m, i) => s[i] === m)) out.push({ courseId: c.id, course: c.name, line: l.name, lineId: l.id });
      }
    return out.slice(0, 6);
  }, [path]);

  const results = useMemo<OpeningEntry[]>(() => {
    if (!data || search.trim().length < 2) return [];
    const q = search.trim().toLowerCase();
    return data.list.filter((e) => e.name.toLowerCase().includes(q) || e.en.toLowerCase().includes(q) || e.eco.toLowerCase() === q).slice(0, 30);
  }, [data, search]);

  const onMove = (from: string, to: string, promotion?: string) => {
    const c = new Chess(fen);
    try {
      const m = c.move({ from, to, promotion });
      moveSound(m.san);
      setPath((p) => [...p, m.san]);
    } catch {
      /* illegal */
    }
  };

  const shapes: DrawShape[] = [];
  if (hover) {
    try {
      const m = new Chess(fen).move(hover);
      const u = moveToUci(m);
      shapes.push({ orig: u.slice(0, 2) as Key, dest: u.slice(2, 4) as Key, brush: 'paleBlue' });
    } catch {
      /* */
    }
  }
  const lastMove = (() => {
    if (!path.length) return null;
    const c = new Chess(fenAfterSans(path.slice(0, -1)));
    const m = c.move(path[path.length - 1]);
    return [m.from, m.to];
  })();

  const continuation = (san: string) => ({
    onMouseEnter: () => setHover(san),
    onMouseLeave: () => setHover(null),
    onFocus: () => setHover(san),
    onBlur: () => setHover(null),
    onClick: () => {
      moveSound(san);
      setPath([...path, san]);
      setHover(null);
    },
  });

  return (
    <div className="page page-wide opening-workspace">
      <div className="board-layout">
        <div className="board-col">
          <div className="board-size no-eval">
            <Board fen={fen} orientation={orientation} movable="both" lastMove={lastMove} onMove={onMove} shapes={shapes} />
          </div>
          <div className="row opening-navigation">
            <button className="btn btn-ghost btn-icon btn-sm" aria-label="Zur Ausgangsstellung" title="Zur Ausgangsstellung" onClick={() => setPath([])} disabled={!path.length}>
              <Icon name="first" />
            </button>
            <button className="btn btn-ghost btn-icon btn-sm" aria-label="Zug zurück" title="Zug zurück" onClick={() => setPath(path.slice(0, -1))} disabled={!path.length}>
              <Icon name="left" />
            </button>
            <button className="btn btn-ghost btn-icon btn-sm" aria-label="Brett drehen" title="Brett drehen" onClick={() => setOrientation((o) => o === 'white' ? 'black' : 'white')}>
              <Icon name="flip" />
            </button>
            <span className="small muted">Stockfish <b>{evalLine ? formatEval(evalLine) : '…'}</b></span>
          </div>
        </div>

        <div className="side-panel">
          <header className="col">
            <div className="spread">
              <h2>Eröffnungsbaum</h2>
              <button className="btn btn-ghost btn-sm" onClick={() => navigate('/openings')}><Icon name="left" /> Kurse</button>
            </div>
            <label className="opening-search">
              <Icon name="search" size={16} />
              <input className="input" type="search" aria-label="Eröffnung oder ECO-Code suchen" placeholder="Name oder ECO-Code suchen…" value={search} onChange={(e) => setSearch(e.target.value)} />
            </label>
            {search.trim().length >= 2 && (
              <div className="hair-list opening-options">
                {results.map((r) => (
                  <button
                    key={r.eco + r.sans.join() + r.name}
                    className="hair-row small"
                    onClick={() => { setPath(r.sans); setSearch(''); }}
                  >
                    <span className="num">{r.eco}</span>
                    {r.name}
                  </button>
                ))}
                {!results.length && <p className="small muted" role="status">{data ? 'Keine passende Eröffnung.' : 'Lade Eröffnungen …'}</p>}
              </div>
            )}
          </header>

          <section className="col">
            {named ? (
              <div>
                <h3>{named.name}</h3>
                <p className="tiny muted">{named.eco}{named.en !== named.name && ` · ${named.en}`}</p>
              </div>
            ) : <h3>{path.length ? 'Unbenannte Stellung' : 'Ausgangsstellung'}</h3>}
            {path.length > 0 && (
              <div className="opening-notation">
                {path.map((san, i) => (
                  <button key={i} className={i === path.length - 1 ? 'mv-inline active' : 'mv-inline'} onClick={() => setPath(path.slice(0, i + 1))}>
                    {i % 2 === 0 && <span className="muted">{i / 2 + 1}.</span>}
                    {formatSan(san, notation)}
                  </button>
                ))}
              </div>
            )}
          </section>

          <section className="block">
            <div className="block-head">
              <Seg
                value={source}
                options={[{ v: 'eco', l: 'ECO' }, { v: 'masters', l: 'Lichess Masters' }]}
                onChange={setSource}
              />
              <span className="tiny muted">
                {source === 'eco' ? data && `${data.list.length.toLocaleString('de-DE')} Varianten · offline` : 'Cache · 7 Tage'}
              </span>
            </div>
            <div className="hair-list opening-options">
              {source === 'eco' ? (
                !data ? <p>Lade Varianten …</p> : children.length ? children.map((c) => (
                  <button key={c.san} className="hair-row" {...continuation(c.san)}>
                    <b>{formatSan(c.san, notation)}</b>
                    <span className="small muted grow">{firstNamed(c)?.name}</span>
                    <span className="opening-frequency" title={`${c.count} von ${total} Varianten`}>
                      <span style={{ width: `${100 * c.count / total}%` }} />
                    </span>
                    <span className="num">{c.count.toLocaleString('de-DE')}</span>
                  </button>
                )) : <p>Keine weiteren ECO-Züge. Gehe einen Zug zurück oder spiele frei weiter.</p>
              ) : mastersLoading ? (
                <p role="status">Lade Meisterpartien …</p>
              ) : mastersErr ? (
                <p role="alert">{mastersErr}</p>
              ) : masters?.moves.length ? (
                masters.moves.map((m) => {
                  const sum = m.white + m.draws + m.black;
                  const results = [m.white, m.draws, m.black].map((n) => Math.round(n * 100 / Math.max(1, sum)));
                  const label = `Weiß ${results[0]} % · Remis ${results[1]} % · Schwarz ${results[2]} %`;
                  return (
                    <button key={m.uci} className="hair-row" {...continuation(m.san)}>
                      <b>{formatSan(m.san, notation)}</b>
                      <span className="num">{sum.toLocaleString('de-DE')}</span>
                      <span className="opening-outcomes grow" role="img" aria-label={label} title={label}>
                        <span style={{ flex: m.white }} />
                        <span style={{ flex: m.draws }} />
                        <span style={{ flex: m.black }} />
                      </span>
                    </button>
                  );
                })
              ) : <p>Keine Meisterpartien für diese Stellung gefunden.</p>}
            </div>
          </section>

          {courseHits.length > 0 && (
            <section className="block">
              <div className="block-head"><h3>In deinen Kursen</h3></div>
              {courseHits.map((h) => (
                <button key={h.courseId + h.lineId} className="hair-row" onClick={() => navigate(`/openings-train?course=${h.courseId}&mode=learn&line=${h.lineId}`)}>
                  <span className="grow">
                    <span className="title">{h.line}</span>
                    <span className="sub">{h.course}</span>
                  </span>
                  <Icon name="right" className="chev" />
                </button>
              ))}
            </section>
          )}
        </div>
      </div>
    </div>
  );
}

function firstNamed(n: TrieNode): OpeningEntry | undefined {
  if (n.entry) return n.entry;
  for (const c of n.children.values()) {
    const e = firstNamed(c);
    if (e) return e;
  }
  return undefined;
}
