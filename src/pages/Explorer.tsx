import { useEffect, useMemo, useState } from 'react';
import { Chess } from 'chess.js';
import type { Key } from '@lichess-org/chessground/types';
import { Dialog, Icon, IconButton, Page, PageHeader, Seg, Spinner, back, navigate, useRoute } from '../design/react/index.ts';
import Board, { type DrawShape } from '../components/Board';
import { allCourses, parseMoveQuery, searchOpenings, useOpeningData, type OpeningEntry, type TrieNode } from '../lib/openings';
import { lineSans } from '../lib/coursePgn';
import { useStore } from '../lib/store';
import { useBoardLayout } from '../lib/useBoardLayout';
import { epd, fenAfterSans, formatSan, moveToUci, playSan } from '../lib/chess';
import { moveSound } from '../lib/sound';
import { formatEval, getEngine, type EngineLine } from '../lib/engine';

interface DatabaseMove {
  uci: string;
  san: string;
  white: number;
  draws: number;
  black: number;
  averageRating?: number;
}

interface ExplorerResponse {
  data: { moves: DatabaseMove[] };
  notice?: string | null;
}

function pathFromQuery(moves: string): string[] {
  const chess = new Chess();
  const path: string[] = [];
  for (const san of parseMoveQuery(moves) ?? []) {
    const move = playSan(chess, san);
    if (!move) return [];
    path.push(move.san);
  }
  return path;
}

export default function Explorer() {
  const { query, url } = useRoute();
  const { data, failed } = useOpeningData();
  const moves = query.get('moves');
  const eco = query.get('eco')?.trim().toUpperCase();
  if (!moves && eco && !data && !failed) return <Page><span role="status">Lade Varianten …</span></Page>;
  const opening = !moves && eco && data && /^[A-E]\d{2}$/.test(eco) ? searchOpenings(data.list, eco, 1)[0] : null;
  return <ExplorerBoard key={url} data={data} failed={failed} moves={moves} opening={opening} />;
}

function ExplorerBoard({ data, failed, moves, opening }: ReturnType<typeof useOpeningData> & {
  moves: string | null; opening: OpeningEntry | null;
}) {
  const notation = useStore((s) => s.settings.notation);
  const [path, setPath] = useState<string[]>(() => moves ? pathFromQuery(moves) : opening?.sans ?? []);
  const { panelCollapsed, togglePanel } = useBoardLayout();
  const [orientation, setOrientation] = useState<'white' | 'black'>('white');
  const [search, setSearch] = useState('');
  const [hover, setHover] = useState<string | null>(null);
  const [evalLine, setEvalLine] = useState<EngineLine | null>(null);
  const [source, setSource] = useState<'eco' | 'masters' | 'lichess'>('eco');
  const [response, setResponse] = useState<{ url: string; stats: ExplorerResponse | null } | null>(null);
  const games = source === 'masters' ? 'Meisterpartien' : 'Lichess-Partien';

  const [panelOpen, setPanelOpen] = useState(false);
  const fen = useMemo(() => fenAfterSans(path), [path]);
  const url = source === 'eco' ? '' : `/api/lichess/explore?fen=${encodeURIComponent(fen)}&db=${source}`;
  const stats = response?.url === url ? response.stats : undefined;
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
      eng.stop();
    };
  }, [fen]);

  useEffect(() => {
    if (!url) return;
    const ctrl = new AbortController();
    fetch(url, { signal: ctrl.signal })
      .then(async (r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const result = await r.json() as ExplorerResponse;
        if (!Array.isArray(result.data?.moves)) throw new Error('Ungültige Explorer-Daten');
        return result;
      })
      .then((stats) => {
        if (!ctrl.signal.aborted) setResponse({ url, stats });
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setResponse({ url, stats: null });
      });
    return () => ctrl.abort();
  }, [url]);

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
    return searchOpenings(data.list, search, 40);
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

  const renderExplorerCards = (closeSheet = false) => (
    <div className="col gap-12">
      <div className="card stack">
        <div className="spread">
          <div className="cluster">
            <Icon name="tree" size={18} />
            <span className="card-title">Eröffnungsbaum</span>
          </div>
          <span className="text-xs muted num">{data ? `${data.list.length.toLocaleString('de-DE')} Varianten` : failed ? 'ECO nicht verfügbar' : 'lädt …'}</span>
        </div>
        <div>
          {named ? (
            <>
              <span className="badge">{named.eco}</span>
              <h3 className="sa-semibold sa-mt-4">{named.name}</h3>
              <div className="text-xs muted">{named.en}</div>
            </>
          ) : (
            <h3 className="text-sm muted">{path.length ? 'Keine benannte Stellung' : 'Ausgangsstellung'}</h3>
          )}
        </div>
        <div className="cluster text-label">
          {path.map((s, i) => (
            <span key={i} className="mv-inline" onClick={() => setPath(path.slice(0, i + 1))}>
              {i % 2 === 0 && <span className="muted">{i / 2 + 1}.</span>}
              {formatSan(s, notation)}
            </span>
          ))}
        </div>
        <div className="cluster">
          <IconButton icon="first" size="sm" label="Anfang" onClick={() => setPath([])} />
          <IconButton icon="left" size="sm" label="Zurück" onClick={() => setPath(path.slice(0, -1))} disabled={!path.length} />
          <IconButton icon="flip" size="sm" label="Brett drehen" onClick={() => setOrientation((o) => (o === 'white' ? 'black' : 'white'))} />
          <span className="grow" />
          <span className="text-sm num" title="Stockfish-Bewertung">
            {evalLine ? <strong>{formatEval(evalLine)}</strong> : <Spinner size="sm" />}
          </span>
        </div>
      </div>

      <div className="card stack">
        <div className="spread wrap">
          <span className="text-xs muted">{source === 'eco' ? 'Bekannte Fortsetzungen (Offline)' : games}</span>
          <Seg
            label="Quelle"
            value={source}
            options={[
              { value: 'eco', label: 'ECO' },
              { value: 'masters', label: 'Masters' },
              { value: 'lichess', label: 'Lichess' },
            ]}
            onChange={setSource}
          />
        </div>
        {stats?.notice && <p className="text-xs muted">{stats.notice}</p>}
        {source === 'eco' ? (
          !data ? <div className="text-sm muted">{failed ? 'Eröffnungsdatenbank nicht verfügbar.' : 'Lade Varianten …'}</div> : children.length ? (
            <div className="sa-explorer-list">
              {children.map((c) => (
                <div
                  key={c.san}
                  className="engine-line"
                  onMouseEnter={() => setHover(c.san)}
                  onMouseLeave={() => setHover(null)}
                  onClick={() => {
                    moveSound(c.san);
                    setPath([...path, c.san]);
                    setHover(null);
                    if (closeSheet) setPanelOpen(false);
                  }}
                >
                  <strong className="sa-mv-col">{formatSan(c.san, notation)}</strong>
                  <span className="pv grow text-xs">{c.entry?.name ?? firstNamed(c)?.name ?? ''}</span>
                  <span className="sa-eco-bar">
                    <span style={{ width: `${(c.count / Math.max(1, total)) * 100}%` }} />
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <div className="text-sm muted">Hier endet die Eröffnungsdatenbank – ab jetzt beginnt das Mittelspiel.</div>
          )
        ) : stats === undefined ? (
          <div className="cluster">
            <Spinner />
            <span className="text-sm muted">Lade {games} …</span>
          </div>
        ) : stats === null ? (
          <div className="text-sm muted">{games} sind gerade nicht verfügbar. Prüfe die Verbindung zum Server und zu Lichess.</div>
        ) : stats.data.moves.length > 0 ? (
          <div className="sa-explorer-list">
            {stats.data.moves.map((m) => {
              const sum = Math.max(1, m.white + m.draws + m.black);
              const wPct = Math.round((m.white / sum) * 100);
              const dPct = Math.round((m.draws / sum) * 100);
              const bPct = Math.max(0, 100 - wPct - dPct);
              const outcomes = `Weiß ${wPct} % · Remis ${dPct} % · Schwarz ${bPct} %`;
              return (
                <div
                  key={m.uci}
                  className="engine-line"
                  onMouseEnter={() => setHover(m.san)}
                  onMouseLeave={() => setHover(null)}
                  onClick={() => {
                    moveSound(m.san);
                    setPath([...path, m.san]);
                    setHover(null);
                    if (closeSheet) setPanelOpen(false);
                  }}
                >
                  <strong className="sa-mv-col">{formatSan(m.san, notation)}</strong>
                  <span className="text-xs muted num sa-count-col">{sum.toLocaleString('de-DE')}</span>
                  <span role="img" aria-label={outcomes} title={outcomes} className="sa-wdl-bar opening-outcomes">
                    <span className="sa-wdl-w" style={{ width: `${wPct}%` }} />
                    <span className="sa-wdl-d" style={{ width: `${dPct}%` }} />
                    <span className="sa-wdl-b" style={{ width: `${bPct}%` }} />
                  </span>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="text-sm muted">Keine {games} für diese Stellung gefunden.</div>
        )}
      </div>

      {courseHits.length > 0 && (
        <div className="card stack">
          <div className="eyebrow">In deinen Kursen</div>
          {courseHits.map((h) => (
            <div key={h.courseId + h.lineId} className="engine-line" onClick={() => navigate(`/openings-train?course=${h.courseId}&mode=learn&line=${h.lineId}`)}>
              <Icon name="book" size={16} className="muted" />
              <span className="grow">
                <strong>{h.line}</strong> <span className="muted">· {h.course}</span>
              </span>
            </div>
          ))}
        </div>
      )}

      <div className="card stack">
        <div className="search-field">
          <Icon name="search" size={20} />
          <input
            type="search"
            className="input"
            placeholder="Name, ECO oder Züge, z. B. e4 c5"
            aria-label="Eröffnung suchen"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          {search ? <IconButton icon="x" size="sm" label="Suche leeren" onClick={() => setSearch('')} /> : null}
        </div>
        {data && search.trim().length >= 2 && !results.length && <span className="text-sm muted" role="status">Keine Variante gefunden.</span>}
        {results.length > 0 && (
          <div className="sa-explorer-list">
            {results.map((r) => (
              <div
                key={r.eco + r.sans.join()}
                className="engine-line"
                onClick={() => {
                  setPath(r.sans);
                  setSearch('');
                  if (closeSheet) setPanelOpen(false);
                }}
              >
                <span className="badge">{r.eco}</span>
                <span className="pv sa-text-main">{r.name}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );

  const quickMoves = source === 'eco' ? children.slice(0, 4).map((c) => c.san) : (stats?.data.moves ?? []).slice(0, 4).map((m) => m.san);

  return (
    <Page width="wide" className="sa-board-page">
      <header className="sa-mobile-topbar">
        <IconButton icon="left" size="sm" label="Zurück" onClick={() => back('/openings')} />
        <div className="sa-mobile-top-main">
          {named && <span className="badge">{named.eco}</span>}
          <span className="sa-mobile-top-title">{named ? named.name : 'Eröffnungsbaum'}</span>
          {evalLine && <span className="badge is-accent sa-tnum">{formatEval(evalLine)}</span>}
        </div>
        <div className="sa-mobile-top-actions">
          <IconButton icon="search" size="sm" label="Varianten und Suche" onClick={() => setPanelOpen(true)} />
        </div>
      </header>

      <PageHeader
        title="Eröffnungsbaum"
        back="/openings"
        actions={
          <IconButton
            icon="panelRight"
            size="sm"
            label={panelCollapsed ? 'Explorer-Leiste einblenden' : 'Explorer-Leiste einklappen'}
            active={!panelCollapsed}
            onClick={togglePanel}
          />
        }
      />

      <div className="board-layout" data-panel-collapsed={panelCollapsed ? '' : undefined}>
        <div className="board-col">
          {/* Mobil: schnelle Hauptzüge direkt antippbar */}
          {quickMoves.length > 0 && (
            <div className="only-mobile sa-inline-bar">
              <div className="row gap-4 sa-min-0" style={{ overflowX: 'auto' }}>
                {quickMoves.map((san) => (
                  <button
                    key={san}
                    type="button"
                    className="chip"
                    style={{ minHeight: 26, padding: '0 10px', fontSize: 'var(--fs-xs)' }}
                    onClick={() => {
                      moveSound(san);
                      setPath([...path, san]);
                    }}
                  >
                    {formatSan(san, notation)}
                  </button>
                ))}
              </div>
              <IconButton icon="list" size="sm" label="Alle Varianten" onClick={() => setPanelOpen(true)} />
            </div>
          )}

          <div className="sa-board-fit">
            <div className="board-row">
              <div className="board-size no-eval">
                <Board fen={fen} orientation={orientation} movable="both" lastMove={lastMove} onMove={onMove} shapes={shapes} />
              </div>
            </div>
          </div>

          {panelCollapsed && (
            <div className="sa-stage-quickbar">
              <IconButton icon="first" size="sm" label="Anfang" onClick={() => setPath([])} disabled={!path.length} />
              <IconButton icon="left" size="sm" label="Zurück" onClick={() => setPath(path.slice(0, -1))} disabled={!path.length} />
              <IconButton icon="flip" size="sm" label="Brett drehen" onClick={() => setOrientation((o) => (o === 'white' ? 'black' : 'white'))} />
              {named && <span className="badge">{named.eco} · {named.name}</span>}
              {evalLine && <span className="badge is-accent sa-tnum">{formatEval(evalLine)}</span>}
            </div>
          )}
        </div>

        <div className="side-panel">{renderExplorerCards(false)}</div>
      </div>

      <div className="sa-mobile-dock" role="toolbar" aria-label="Explorer-Steuerung">
        <div className="sa-dock-group">
          <button type="button" className="sa-dock-btn is-ghost" onClick={() => setPath([])} disabled={!path.length} aria-label="Anfang">
            <Icon name="first" size={20} />
          </button>
          <button type="button" className="sa-dock-btn is-ghost" onClick={() => setPath(path.slice(0, -1))} disabled={!path.length} aria-label="Zurück">
            <Icon name="left" size={20} />
          </button>
          <button type="button" className="sa-dock-btn" onClick={() => setOrientation((o) => (o === 'white' ? 'black' : 'white'))} aria-label="Brett drehen">
            <Icon name="flip" size={20} />
            <span className="sa-dock-label">Drehen</span>
          </button>
        </div>
        <button type="button" className="sa-dock-btn is-primary" onClick={() => setPanelOpen(true)} aria-label="Varianten und Suche">
          <Icon name="tree" size={18} />
          <span>Varianten</span>
        </button>
      </div>

      <Dialog open={panelOpen} onClose={() => setPanelOpen(false)} title="Eröffnungsbaum">
        {renderExplorerCards(true)}
      </Dialog>
    </Page>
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
