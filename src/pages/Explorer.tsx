import { useEffect, useMemo, useState } from 'react';
import { Chess } from 'chess.js';
import type { Key } from '@lichess-org/chessground/types';
import Board, { type DrawShape } from '../components/Board';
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
    const out: { courseId: string; course: string; line: string; lineId: string; emoji: string }[] = [];
    for (const c of allCourses())
      for (const l of c.lines) {
        const s = lineSans(l.pgn);
        if (s.length > path.length && path.every((m, i) => s[i] === m)) out.push({ courseId: c.id, course: c.name, line: l.name, lineId: l.id, emoji: c.emoji });
      }
    return out.slice(0, 6);
  }, [path]);

  const results = useMemo<OpeningEntry[]>(() => {
    if (!data || search.trim().length < 2) return [];
    const q = search.toLowerCase();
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

  return (
    <div className="page page-wide">
      <div className="board-layout">
        <div className="board-col">
          <div className="board-size no-eval">
            <Board fen={fen} orientation={orientation} movable="both" lastMove={lastMove} onMove={onMove} shapes={shapes} />
          </div>
        </div>
        <div className="side-panel">
          <div className="card">
            <div className="spread">
              <h3>
                <Icon name="tree" size={18} style={{ verticalAlign: -3, marginRight: 6 }} />
                Eröffnungsbaum
              </h3>
              <span className="tiny dim">{data ? `${data.list.length.toLocaleString('de-DE')} Varianten` : 'lädt …'}</span>
            </div>
            <div style={{ marginTop: 10 }}>
              {named ? (
                <>
                  <div className="badge gray">{named.eco}</div>
                  <div style={{ fontWeight: 700, fontSize: 16, marginTop: 4 }}>{named.name}</div>
                  <div className="tiny dim">{named.en}</div>
                </>
              ) : (
                <div className="small muted">{path.length ? 'Keine benannte Stellung' : 'Ausgangsstellung'}</div>
              )}
            </div>
            <div className="row wrap" style={{ gap: 2, marginTop: 10, fontSize: 14 }}>
              {path.map((s, i) => (
                <span key={i} className="mv-inline" onClick={() => setPath(path.slice(0, i + 1))}>
                  {i % 2 === 0 && <span className="dim">{i / 2 + 1}.</span>}
                  {formatSan(s, notation)}
                </span>
              ))}
            </div>
            <div className="row" style={{ marginTop: 10, gap: 6 }}>
              <button className="btn btn-sm" onClick={() => setPath([])}>
                <Icon name="first" />
              </button>
              <button className="btn btn-sm" onClick={() => setPath(path.slice(0, -1))} disabled={!path.length}>
                <Icon name="left" />
              </button>
              <button className="btn btn-sm" onClick={() => setOrientation((o) => (o === 'white' ? 'black' : 'white'))}>
                <Icon name="flip" />
              </button>
              <span className="grow" />
              <span className="small" title="Stockfish-Bewertung">
                {evalLine ? <b>{formatEval(evalLine)}</b> : <span className="spinner" style={{ width: 12, height: 12 }} />}
              </span>
            </div>
          </div>

          <div className="card" style={{ padding: 10 }}>
            <div className="spread" style={{ padding: '2px 6px 8px', gap: 8 }}>
              <span className="tiny dim">{source === 'eco' ? 'Bekannte Fortsetzungen (Offline)' : 'Lichess Meisterpartien (Cache 7 Tage)'}</span>
              <div className="row" style={{ gap: 4 }}>
                <button className={`btn btn-sm${source === 'eco' ? ' btn-primary' : ''}`} onClick={() => setSource('eco')}>
                  ECO
                </button>
                <button className={`btn btn-sm${source === 'masters' ? ' btn-primary' : ''}`} onClick={() => setSource('masters')}>
                  Masters
                </button>
              </div>
            </div>
            {source === 'eco' ? (
              children.length ? (
                <div className="col" style={{ gap: 2, maxHeight: 330, overflowY: 'auto' }}>
                  {children.map((c) => (
                    <div
                      key={c.san}
                      className="engine-line"
                      style={{ alignItems: 'center' }}
                      onMouseEnter={() => setHover(c.san)}
                      onMouseLeave={() => setHover(null)}
                      onClick={() => {
                        moveSound(c.san);
                        setPath([...path, c.san]);
                        setHover(null);
                      }}
                    >
                      <b style={{ minWidth: 52 }}>{formatSan(c.san, notation)}</b>
                      <span className="pv grow" style={{ fontSize: 12.5 }}>
                        {c.entry?.name ?? firstNamed(c)?.name ?? ''}
                      </span>
                      <span style={{ width: 70, height: 6, borderRadius: 4, background: 'var(--panel-3)', overflow: 'hidden', flex: 'none' }}>
                        <span style={{ display: 'block', height: '100%', width: `${(c.count / Math.max(1, total)) * 100}%`, background: 'var(--blue)' }} />
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="small dim" style={{ padding: 6 }}>
                  Hier endet die Eröffnungsdatenbank – ab jetzt beginnt das Mittelspiel.
                </div>
              )
            ) : mastersLoading ? (
              <div className="row" style={{ padding: 10, gap: 8 }}>
                <span className="spinner" style={{ width: 14, height: 14 }} />
                <span className="small muted">Lade Meisterpartien …</span>
              </div>
            ) : mastersErr ? (
              <div className="small muted" style={{ padding: 6 }}>
                {mastersErr}
              </div>
            ) : masters && masters.moves.length > 0 ? (
              <div className="col" style={{ gap: 2, maxHeight: 330, overflowY: 'auto' }}>
                {masters.moves.map((m) => {
                  const sum = Math.max(1, m.white + m.draws + m.black);
                  const wPct = Math.round((m.white / sum) * 100);
                  const dPct = Math.round((m.draws / sum) * 100);
                  const bPct = Math.max(0, 100 - wPct - dPct);
                  return (
                    <div
                      key={m.uci}
                      className="engine-line"
                      style={{ alignItems: 'center', gap: 8 }}
                      onMouseEnter={() => setHover(m.san)}
                      onMouseLeave={() => setHover(null)}
                      onClick={() => {
                        moveSound(m.san);
                        setPath([...path, m.san]);
                        setHover(null);
                      }}
                    >
                      <b style={{ minWidth: 52 }}>{formatSan(m.san, notation)}</b>
                      <span className="tiny dim" style={{ minWidth: 58 }}>
                        {sum.toLocaleString('de-DE')}
                      </span>
                      <span
                        title={`Weiß ${wPct}% · Remis ${dPct}% · Schwarz ${bPct}%`}
                        style={{ flex: 1, height: 8, borderRadius: 4, overflow: 'hidden', display: 'flex', background: 'var(--panel-3)' }}
                      >
                        <span style={{ width: `${wPct}%`, background: '#e8eaed' }} />
                        <span style={{ width: `${dPct}%`, background: '#7c8594' }} />
                        <span style={{ width: `${bPct}%`, background: '#2a2f3a' }} />
                      </span>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="small dim" style={{ padding: 6 }}>
                Keine Meisterpartien für diese Stellung gefunden.
              </div>
            )}
          </div>

          {courseHits.length > 0 && (
            <div className="card" style={{ padding: 12 }}>
              <div className="tiny dim" style={{ marginBottom: 6 }}>
                In deinen Kursen
              </div>
              {courseHits.map((h) => (
                <div key={h.courseId + h.lineId} className="engine-line" onClick={() => navigate(`/openings-train?course=${h.courseId}&mode=learn&line=${h.lineId}`)}>
                  <span>{h.emoji}</span>
                  <span className="grow">
                    <b>{h.line}</b> <span className="dim">· {h.course}</span>
                  </span>
                </div>
              ))}
            </div>
          )}

          <div className="card" style={{ padding: 12 }}>
            <input className="input" placeholder="Eröffnung suchen, z. B. „Najdorf“ oder „B12“" value={search} onChange={(e) => setSearch(e.target.value)} />
            {results.length > 0 && (
              <div className="col" style={{ gap: 2, marginTop: 8, maxHeight: 260, overflowY: 'auto' }}>
                {results.map((r) => (
                  <div
                    key={r.eco + r.sans.join()}
                    className="engine-line"
                    onClick={() => {
                      setPath(r.sans);
                      setSearch('');
                    }}
                  >
                    <span className="badge gray">{r.eco}</span>
                    <span className="pv" style={{ color: 'var(--text)' }}>
                      {r.name}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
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
