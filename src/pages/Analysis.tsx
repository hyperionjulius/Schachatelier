import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Chess, type Move } from 'chess.js';
import type { Key } from '@lichess-org/chessground/types';
import Board, { type DrawShape } from '../components/Board';
import TutorDrawer, { type TutorAction } from '../components/TutorDrawer';
import EvalChart, { type EvalChartPoint, type EvalChartProgress } from '../components/EvalChart';
import MoveStrip from '../components/MoveStrip';
import { EvalBar, EvalBarH } from '../components/ui';
import { Button, Dialog, Icon, IconButton, Seg, Spinner, Switch, back, navigate, toast, useRoute } from '../design/react/index.ts';
import { formatEval, getEngine, isEngineLocked, type EngineLine } from '../lib/engine';
import { analyzeOpeningTheory, identifyOpening, useOpeningData, type OpeningEntry, type OpeningTheory, type TrieNode } from '../lib/openings';
import { OpeningTheoryCard } from './Review';
import { useStore } from '../lib/store';
import { useLichess } from '../lib/lichess';
import { fetchLichess, outcomeFor, playable, type ImportCandidate } from '../lib/importGames';
import type { GameRecord } from '../lib/types';
import { buildPgn, epd, formatSan, moveToUci, parseUci, playUci, START_FEN, turnColor, uciLineToSan, type Color, type Notation } from '../lib/chess';
import { moveSound } from '../lib/sound';
import { useBoardLayout, useBoardShortcuts, useIsWideStudio } from '../lib/useBoardLayout';

interface Node {
  id: number;
  san: string;
  uci: string;
  fen: string;
  ply: number;
  children: Node[];
  parent: Node | null;
}

interface PreviewState {
  fens: string[];
  sans: string[];
  lastMoves: ([string, string] | null)[];
  idx: number;
  label: string;
}

let nextId = 1;

/** Halbzug der Stellung laut FEN (Zugnummer + Seite am Zug), damit FEN-Starts korrekt nummeriert werden. */
function basePlyFromFen(fen: string): number {
  const parts = fen.trim().split(/\s+/);
  const turn = parts[1] === 'b' ? 1 : 0;
  const full = Math.max(1, Number.parseInt(parts[5] || '1', 10) || 1);
  return (full - 1) * 2 + turn;
}

function makeRoot(fen: string): Node {
  return { id: nextId++, san: '', uci: '', fen, ply: basePlyFromFen(fen), children: [], parent: null };
}

function addMove(parent: Node, uci: string): Node | null {
  const existing = parent.children.find((c) => c.uci === uci);
  if (existing) return existing;
  const chess = new Chess(parent.fen);
  const m = playUci(chess, uci);
  if (!m) return null;
  const node: Node = { id: nextId++, san: m.san, uci: moveToUci(m), fen: chess.fen(), ply: parent.ply + 1, children: [], parent };
  parent.children.push(node);
  return node;
}

function pathTo(n: Node): Node[] {
  const out: Node[] = [];
  for (let x: Node | null = n; x && x.parent; x = x.parent) out.unshift(x);
  return out;
}

function mainlineSans(root: Node): string[] {
  const out: string[] = [];
  let n = root;
  while (n.children.length) {
    n = n.children[0];
    out.push(n.san);
  }
  return out;
}

/** Bewertung einer Stellung aus Sicht von Weiß (Partieende: ±10000 cp bzw. 0). */
interface NodeEval {
  cp?: number;
  mate?: number;
  depth: number;
}

/** Tiefe der schnellen Hintergrund-Berechnung für den Bewertungsverlauf */
const CHART_DEPTH = 12;
/** Höhe des Bewertungsverlaufs unter dem Brett (inkl. Kopfzeile) */
const CHART_H = 84;

function terminalEval(fen: string): NodeEval | null {
  try {
    const c = new Chess(fen);
    if (c.isCheckmate()) return { cp: c.turn() === 'w' ? -10000 : 10000, depth: 99 };
    if (c.isGameOver()) return { cp: 0, depth: 99 };
  } catch {
    // ungültige FEN
  }
  return null;
}

const DE_PIECES: Record<string, string> = { S: 'N', L: 'B', T: 'R', D: 'Q' };

/** Wandelt einen (auch deutschen oder nummerierten) SAN-Zug der KI in UCI für die Stellung um. */
function sanToUci(fen: string, raw: string): string | null {
  const clean = raw
    .trim()
    .replace(/^\d+\s*\.+\s*/, '')
    .replace(/^\.+\s*/, '')
    .replace(/[!?]+$/, '')
    .replace(/0-0-0/g, 'O-O-O')
    .replace(/0-0/g, 'O-O')
    .trim();
  if (!clean) return null;
  const candidates = [clean];
  if (DE_PIECES[clean[0]]) candidates.push(DE_PIECES[clean[0]] + clean.slice(1));
  for (const cand of candidates) {
    try {
      const m = new Chess(fen).move(cand);
      return moveToUci(m);
    } catch {
      // nächster Kandidat
    }
  }
  return null;
}

const NAV_LABEL: Record<'first' | 'prev' | 'next' | 'last', string> = {
  first: 'Zum Anfang gesprungen',
  prev: 'Einen Zug zurück',
  next: 'Einen Zug vor',
  last: 'Zum Ende gesprungen',
};

function stepNode(n: Node, dir: 'first' | 'prev' | 'next' | 'last'): Node {
  if (dir === 'prev') return n.parent ?? n;
  if (dir === 'next') return n.children[0] ?? n;
  let x = n;
  if (dir === 'first') while (x.parent) x = x.parent;
  else while (x.children[0]) x = x.children[0];
  return x;
}

// ---------- Eröffnungsbuch (ECO + Lichess-Datenbank) ----------

interface ExplorerMove {
  uci: string;
  san: string;
  white: number;
  draws: number;
  black: number;
  averageRating?: number;
}

interface ExplorerStats {
  white?: number;
  draws?: number;
  black?: number;
  moves: ExplorerMove[];
  notice?: string | null;
}

/** Erfolgreiche Explorer-Antworten pro URL (Server cacht zusätzlich 7 Tage) */
const explorerCache = new Map<string, ExplorerStats>();

function firstNamed(n: TrieNode): OpeningEntry | undefined {
  if (n.entry) return n.entry;
  for (const c of n.children.values()) {
    const e = firstNamed(c);
    if (e) return e;
  }
  return undefined;
}

function WdlBar({ white, draws, black }: { white: number; draws: number; black: number }) {
  const sum = Math.max(1, white + draws + black);
  const pct = [white, draws, black].map((v) => Math.round((v * 100) / sum));
  const label = `Weiß ${pct[0]} % · Remis ${pct[1]} % · Schwarz ${pct[2]} %`;
  const seg = (value: number, p: number, cls: string) =>
    value > 0 ? (
      <span className={cls} style={{ flex: value, whiteSpace: 'nowrap' }}>
        {p >= 14 ? `${p}%` : ''}
      </span>
    ) : null;
  return (
    <span role="img" aria-label={label} title={label} className="sa-wdl-bar sa-tnum sa-shrink-0" style={{ width: 118 }}>
      {seg(white, pct[0], 'sa-wdl-w')}
      {seg(draws, pct[1], 'sa-wdl-d')}
      {seg(black, pct[2], 'sa-wdl-b')}
    </span>
  );
}

function BookPanel({
  fen,
  sansFromStart,
  notation,
  onPlay,
  onHover,
  theory,
  side,
  onJump,
}: {
  fen: string;
  /** Züge ab der Grundstellung (für den ECO-Baum); null bei FEN-Ausgangsstellungen */
  sansFromStart: string[] | null;
  notation: Notation;
  onPlay: (san: string) => void;
  onHover: (san: string | null) => void;
  /** Theorie-Abgleich des aktuellen Pfads (nur ab der Grundstellung) */
  theory?: OpeningTheory | null;
  side: Color;
  onJump?: (ply: number) => void;
}) {
  const { data, failed } = useOpeningData();
  const [db, setDb] = useState<'lichess' | 'masters'>('lichess');
  const online = typeof navigator === 'undefined' || navigator.onLine !== false;
  const url = online ? `/api/lichess/explore?fen=${encodeURIComponent(fen)}&db=${db}` : '';
  const [resp, setResp] = useState<{ url: string; stats: ExplorerStats | null } | null>(null);

  useEffect(() => {
    if (!url) return;
    if (explorerCache.has(url)) return;
    const ctrl = new AbortController();
    fetch(url, { signal: ctrl.signal, headers: { Accept: 'application/json' } })
      .then(async (r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        if (!(r.headers.get('content-type') ?? '').includes('application/json')) throw new Error('Kein JSON');
        const json = (await r.json()) as { data?: Partial<ExplorerStats>; notice?: string | null };
        if (!json.data || !Array.isArray(json.data.moves)) throw new Error('Ungültige Explorer-Daten');
        return { ...json.data, moves: json.data.moves, notice: json.notice ?? null } as ExplorerStats;
      })
      .then((stats) => {
        explorerCache.set(url, stats);
        if (!ctrl.signal.aborted) setResp({ url, stats });
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setResp({ url, stats: null });
      });
    return () => ctrl.abort();
  }, [url]);

  // undefined = lädt, null = nicht verfügbar
  const stats = !url ? null : (explorerCache.get(url) ?? (resp?.url === url ? resp.stats : undefined));

  const trieNode = useMemo(() => {
    if (!data || !sansFromStart) return null;
    let n: TrieNode | undefined = data.root;
    for (const s of sansFromStart) {
      n = n?.children.get(s);
      if (!n) return null;
    }
    return n;
  }, [data, sansFromStart]);

  const named = data?.byEpd.get(epd(fen));

  interface BookRow {
    san: string;
    name?: string;
    ecoCount?: number;
    games?: number;
    white?: number;
    draws?: number;
    black?: number;
    rating?: number;
  }
  const rows: BookRow[] = [];
  const bySan = new Map<string, BookRow>();
  for (const m of stats?.moves ?? []) {
    const row: BookRow = { san: m.san, games: m.white + m.draws + m.black, white: m.white, draws: m.draws, black: m.black, rating: m.averageRating };
    bySan.set(m.san, row);
    rows.push(row);
  }
  const trieChildren = trieNode ? [...trieNode.children.values()].sort((a, b) => b.count - a.count) : [];
  for (const c of trieChildren) {
    const name = firstNamed(c)?.name;
    const existing = bySan.get(c.san);
    if (existing) {
      existing.name = name;
      existing.ecoCount = c.count;
    } else {
      const row: BookRow = { san: c.san, name, ecoCount: c.count };
      bySan.set(c.san, row);
      rows.push(row);
    }
  }
  const visible = rows.slice(0, 16);
  const totalGames = stats ? (stats.white ?? 0) + (stats.draws ?? 0) + (stats.black ?? 0) : 0;
  const games = db === 'masters' ? 'Meisterpartien' : 'Lichess-Partien';

  return (
    <div className="col gap-8 sa-min-0">
      <div className="spread" style={{ alignItems: 'flex-start' }}>
        <div className="col sa-min-0" style={{ gap: 1 }}>
          <span className="small sa-semibold sa-ellipsis">
            {named ? named.name : sansFromStart && !sansFromStart.length ? 'Grundstellung' : 'Unbenannte Stellung'}
          </span>
          <span className="tiny muted sa-tnum">
            {named ? `${named.eco} · ` : ''}
            {totalGames > 0 ? `${totalGames.toLocaleString('de-DE')} ${games}` : failed ? 'ECO-Buch nicht verfügbar' : 'ECO-Buch offline'}
          </span>
        </div>
        <div className="sa-shrink-0">
          <Seg
            label="Partiedatenbank"
            value={db}
            onChange={setDb}
            options={[
              { value: 'lichess', label: 'Lichess' },
              { value: 'masters', label: 'Masters' },
            ]}
          />
        </div>
      </div>

      {stats?.notice && (
        <p className="tiny muted" role="status" style={{ margin: 0 }}>
          {stats.notice}
        </p>
      )}

      <div className="engine-lines">
        {visible.map((r) => (
          <div
            key={r.san}
            role="button"
            tabIndex={0}
            className="engine-line"
            style={{ alignItems: 'center' }}
            onClick={() => onPlay(r.san)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onPlay(r.san);
              }
            }}
            onMouseEnter={() => onHover(r.san)}
            onMouseLeave={() => onHover(null)}
            onFocus={() => onHover(r.san)}
            onBlur={() => onHover(null)}
            title={`${formatSan(r.san, notation)} aufs Brett spielen`}
          >
            <b className="sa-tnum" style={{ minWidth: 44 }}>{formatSan(r.san, notation)}</b>
            <span className="tiny muted sa-ellipsis grow">{r.name ?? (r.rating ? `Ø ${r.rating}` : '')}</span>
            {r.games !== undefined ? (
              <>
                <span className="tiny dim sa-tnum sa-shrink-0">
                  {r.games >= 10000 ? `${Math.round(r.games / 1000).toLocaleString('de-DE')}k` : r.games.toLocaleString('de-DE')}
                </span>
                <WdlBar white={r.white ?? 0} draws={r.draws ?? 0} black={r.black ?? 0} />
              </>
            ) : (
              <span className="tiny dim sa-shrink-0" title={`${r.ecoCount} benannte Varianten`}>
                ECO · {r.ecoCount}
              </span>
            )}
          </div>
        ))}
        {!visible.length && (
          <p className="small muted" role="status" style={{ margin: '6px 2px' }}>
            {stats === undefined || (!data && !failed)
              ? 'Lade Eröffnungsbuch …'
              : sansFromStart === null && !stats
                ? 'Für FEN-Ausgangsstellungen gibt es kein ECO-Buch; die Lichess-Statistik ist offline nicht verfügbar.'
                : 'Keine Buchzüge mehr – ab hier beginnt eigenes Terrain.'}
          </p>
        )}
      </div>

      {stats === null && (
        <p className="tiny dim" style={{ margin: 0 }}>
          {online ? 'Lichess-Statistik nicht erreichbar – zeige nur das ECO-Buch.' : 'Offline – zeige nur das ECO-Buch.'}
        </p>
      )}

      {theory && sansFromStart && sansFromStart.length >= 2 && (
        <div style={{ borderTop: '1px solid var(--border)', paddingTop: 10, marginTop: 2 }}>
          <OpeningTheoryCard theory={theory} side={side} notation={notation} onJump={onJump} limit={4} bare />
        </div>
      )}
    </div>
  );
}

// ---------- Letzte & Lichess-Partien ----------

const SOURCE_LABEL: Record<string, string> = {
  lichess: 'Lichess',
  chesscom: 'Chess.com',
  bot: 'Bot',
  local: 'Lokal',
  pgn: 'PGN',
};

const OUTCOME_COLOR = {
  win: 'var(--good)',
  draw: 'var(--text-muted)',
  loss: 'var(--danger)',
} as const;

let lichessRecentCache: { user: string; list: ImportCandidate[]; fetchedAt: number } | null = null;

function formatShortDate(ts: number): string {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' });
}

function AnalysisGamesPanel({ onLoad }: { onLoad: (g: GameRecord) => void }) {
  const accountUser = useLichess((s) => s.account?.username ?? '');
  const savedUser = useStore((s) => s.settings.lichessUser);
  const savedGames = useStore((s) => s.games);
  const defaultUser = accountUser || savedUser || '';

  const [tab, setTab] = useState<'lichess' | 'saved'>(() => (defaultUser || !savedGames.length ? 'lichess' : 'saved'));
  const [userInput, setUserInput] = useState(defaultUser);
  const [lichessList, setLichessList] = useState<ImportCandidate[] | null>(() =>
    lichessRecentCache && lichessRecentCache.user.toLowerCase() === defaultUser.toLowerCase() ? lichessRecentCache.list : null,
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const fetchUserGames = useCallback(async (rawUser: string, force = false) => {
    const name = rawUser.trim();
    if (!name) return;
    if (!force && lichessRecentCache && lichessRecentCache.user.toLowerCase() === name.toLowerCase() && Date.now() - lichessRecentCache.fetchedAt < 60_000) {
      setLichessList(lichessRecentCache.list);
      setError('');
      return;
    }
    setLoading(true);
    setError('');
    try {
      const found = (await fetchLichess(name, 20)).filter((c) => playable(c.game));
      lichessRecentCache = { user: name, list: found, fetchedAt: Date.now() };
      useStore.getState().setSettings({ lichessUser: name });
      setLichessList(found);
      if (!found.length) setError('Keine fertigen Standardschach-Partien gefunden.');
    } catch (e) {
      setError(e instanceof Error && e.message !== 'Failed to fetch' ? e.message : 'Lichess gerade nicht erreichbar.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (accountUser && !userInput) setUserInput(accountUser);
  }, [accountUser, userInput]);

  useEffect(() => {
    if (tab !== 'lichess' || !defaultUser) return;
    void fetchUserGames(defaultUser, false);
  }, [tab, defaultUser, fetchUserGames]);

  const renderRow = (g: GameRecord, metaExtra?: string) => {
    const out = outcomeFor(g);
    const movesCount = Math.ceil(g.sans.length / 2);
    const resLabel = g.result === '1/2-1/2' ? '½–½' : g.result;
    return (
      <button
        key={g.id}
        type="button"
        onClick={() => onLoad(g)}
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          width: '100%',
          textAlign: 'left',
          padding: '8px 10px',
          borderRadius: 'var(--radius-sm)',
          border: '1px solid var(--border)',
          background: 'var(--surface-2)',
          color: 'var(--text)',
          cursor: 'pointer',
        }}
      >
        <span
          aria-hidden
          style={{
            width: 8,
            height: 8,
            borderRadius: '50%',
            flex: '0 0 auto',
            background: OUTCOME_COLOR[out],
          }}
        />
        <span className="col sa-min-0 grow" style={{ gap: 2 }}>
          <span className="row spread gap-6 sa-min-0">
            <span className="small sa-semibold sa-ellipsis">
              vs. {g.botName}
              {g.botElo > 0 ? <span className="tiny muted"> ({g.botElo})</span> : null}
            </span>
            <span className="tiny sa-tnum sa-shrink-0 muted">{resLabel}</span>
          </span>
          <span className="row spread gap-6 tiny muted sa-min-0">
            <span className="sa-ellipsis">{g.opening || (metaExtra ?? SOURCE_LABEL[g.source ?? 'bot'] ?? 'Partie')}</span>
            <span className="sa-tnum sa-shrink-0">
              {movesCount} Z. · {formatShortDate(g.date)}
            </span>
          </span>
        </span>
      </button>
    );
  };

  return (
    <div className="col gap-8 sa-min-0">
      <div className="row spread gap-6" style={{ flexWrap: 'wrap' }}>
        <Seg
          label="Partien-Quelle"
          value={tab}
          onChange={setTab}
          options={[
            { value: 'lichess', label: 'Lichess' },
            { value: 'saved', label: `Gespeichert (${savedGames.length})` },
          ]}
        />
        {tab === 'lichess' && (userInput.trim() || defaultUser) && (
          <IconButton
            icon="refresh"
            size="sm"
            label="Lichess-Partien aktualisieren"
            disabled={loading}
            onClick={() => void fetchUserGames(userInput.trim() || defaultUser, true)}
          />
        )}
      </div>

      {tab === 'lichess' && (
        <>
          <form
            className="row gap-6"
            onSubmit={(e) => {
              e.preventDefault();
              void fetchUserGames(userInput, true);
            }}
          >
            <input
              className="input grow"
              style={{ minWidth: 0, padding: '6px 9px', fontSize: 13 }}
              value={userInput}
              onChange={(e) => setUserInput(e.target.value)}
              placeholder="Lichess-Benutzername"
              aria-label="Lichess-Benutzername"
            />
            <Button type="submit" size="sm" variant="secondary" disabled={loading || !userInput.trim()}>
              {loading ? '…' : 'Laden'}
            </Button>
          </form>

          {loading && !lichessList?.length && (
            <div className="row gap-8 small muted" style={{ padding: '12px 4px' }}>
              <Spinner size="sm" /> Lade letzte Lichess-Partien …
            </div>
          )}

          {error && <div className="tiny muted">{error}</div>}

          {!loading && !error && !userInput.trim() && (
            <div className="small muted">Gib deinen Lichess-Namen ein oder verbinde dein Konto im Lichess-Tab, um deine letzten Partien direkt hier zu laden.</div>
          )}

          {lichessList && lichessList.length > 0 && (
            <div className="col gap-6">{lichessList.map((c) => renderRow(c.game, c.speed))}</div>
          )}
        </>
      )}

      {tab === 'saved' && (
        <>
          {savedGames.length === 0 ? (
            <div className="small muted">Noch keine gespeicherten Partien vorhanden.</div>
          ) : (
            <div className="col gap-6">{savedGames.slice(0, 30).map((g) => renderRow(g))}</div>
          )}
        </>
      )}
    </div>
  );
}

// ---------- Partie-Import (Link / PGN / FEN) ----------

const GAME_URL_RE = /^https?:\/\/(?:www\.)?(?:lichess\.org|chess\.com)\/\S+$/i;
const FEN_PREFIX_RE = /^([rnbqkpRNBQKP1-8]+\/){7}/;

/** Holt das PGN einer Lichess-/Chess.com-Partie über den eigenen Server-Endpunkt. */
async function fetchPgnFromUrl(url: string): Promise<string> {
  const res = await fetch(`/api/import-url?url=${encodeURIComponent(url)}`);
  const ct = res.headers.get('content-type') ?? '';
  let pgn = '';
  let error = '';
  if (ct.includes('application/json')) {
    const data = (await res.json().catch(() => null)) as { pgn?: unknown; error?: unknown } | null;
    if (typeof data?.pgn === 'string') pgn = data.pgn;
    if (typeof data?.error === 'string') error = data.error;
  } else if (!ct.includes('text/html')) {
    pgn = await res.text();
  } else {
    error = 'Import-Server nicht erreichbar.';
  }
  if (!res.ok || !pgn.trim()) throw new Error(error || `Import fehlgeschlagen (${res.status}).`);
  return pgn;
}

/** Ziel-Halbzug aus dem Link (Lichess: …#23, Chess.com: …?move=23), sonst null = Partieende. */
function plyFromUrl(url: string): number | null {
  const m = url.match(/#(\d+)\s*$/) ?? url.match(/[?&]move=(\d+)/);
  return m ? Number(m[1]) : null;
}

/** Extrahiert eine FEN direkt aus Lichess-/analysis/- oder /editor/-Links. */
function extractLichessFenUrl(raw: string): { fen: string; orientation?: Color } | null {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (!/^(?:www\.)?lichess\.org$/i.test(u.hostname)) return null;
  const m = u.pathname.match(/^\/(?:analysis|editor)(?:\/(?:standard|fromPosition))?\/(.+)$/i);
  if (!m) return null;
  let candidate = decodeURIComponent(m[1]).replace(/_/g, ' ').trim();
  // Optionales /black oder /white am Ende abtrennen
  let orientation: Color | undefined;
  const colorParam = u.searchParams.get('color');
  if (colorParam === 'black' || colorParam === 'white') orientation = colorParam;
  if (/\/black$/i.test(candidate)) {
    orientation = 'black';
    candidate = candidate.replace(/\/black$/i, '').trim();
  } else if (/\/white$/i.test(candidate)) {
    orientation = 'white';
    candidate = candidate.replace(/\/white$/i, '').trim();
  }
  if (!FEN_PREFIX_RE.test(candidate)) return null;
  const parts = candidate.split(/\s+/);
  const fullFen = parts.length === 4 ? `${candidate} 0 1` : candidate;
  try {
    new Chess(fullFen);
    return { fen: fullFen, orientation };
  } catch {
    return null;
  }
}

export default function Analysis() {
  const { query } = useRoute();
  const notation = useStore((s) => s.settings.notation);
  const wideStudio = useIsWideStudio();
  const { deskFocus, setDeskFocus, tutorCollapsed, toggleTutor, panelCollapsed, togglePanel, zenActive, toggleZen } = useBoardLayout();

  useBoardShortcuts({
    onTutor: () => {
      if (wideStudio) toggleTutor();
      else setTutorOpen((v) => !v);
    },
  });

  const [root, setRoot] = useState<Node>(() => {
    const startFen = query.get('fen') || START_FEN;
    let r: Node;
    try {
      new Chess(startFen);
      r = makeRoot(startFen);
    } catch {
      r = makeRoot(START_FEN);
    }
    let n = r;
    const sans = query.get('sans');
    const moves = query.get('moves');
    if (sans) {
      const c = new Chess(r.fen);
      for (const s of sans.split(' ').filter(Boolean)) {
        try {
          const m = c.move(s);
          n = addMove(n, moveToUci(m)) ?? n;
        } catch {
          break;
        }
      }
    } else if (moves) for (const u of moves.split(',')) n = addMove(n, u) ?? n;
    return r;
  });
  const [cur, setCur] = useState<Node>(() => {
    const ply = +(query.get('ply') ?? -1);
    let n = root;
    // ?ply= zählt ab der Ausgangsstellung (auch bei FEN-Starts mit eigener Zugnummer)
    const target = ply < 0 ? (query.get('moves') ? 1 : 0) : ply;
    while (n.children.length && n.ply - root.ply < target) n = n.children[0];
    return n;
  });
  const [version, setVersion] = useState(0);
  const [evals, setEvals] = useState<Map<number, NodeEval>>(() => new Map());
  const [chartProgress, setChartProgress] = useState<EvalChartProgress | null>(null);
  const computeTokenRef = useRef(0);
  const [tutorArrows, setTutorArrows] = useState<{ nodeId: number; shapes: DrawShape[] } | null>(null);
  const [railTab, setRailTab] = useState<'moves' | 'book' | 'games'>('moves');
  const [orientation, setOrientation] = useState<Color>(() => (query.get('moves') ? (turnColor(root.fen) === 'white' ? 'black' : 'white') : 'white'));
  const [engineOn, setEngineOn] = useState(true);
  const [lines, setLines] = useState<EngineLine[]>([]);
  const [opening, setOpening] = useState('');
  const [importOpen, setImportOpen] = useState(false);
  const [importText, setImportText] = useState('');
  const [importing, setImporting] = useState(false);
  const [tutorOpen, setTutorOpen] = useState(false);
  /** Partie geladen (Link/PGN/Partienliste/URL mit Zügen) – sonst freie Analyse mit schlankerer Handy-Ansicht */
  const [gameMode, setGameMode] = useState(() => !!(query.get('moves') || query.get('sans')));
  /** Handy/Tablet in der freien Analyse: Fenster mit Partien & Buch */
  const [librarySheetOpen, setLibrarySheetOpen] = useState(false);
  /** Handy/Tablet: Reiter im Bereich unter dem Brett */
  const [panelTab, setPanelTab] = useState<'moves' | 'engine' | 'book' | 'games'>('moves');
  const [toolsSheetOpen, setToolsSheetOpen] = useState(false);
  const [hoverUci, setHoverUci] = useState<string | null>(null);
  const [preview, setPreview] = useState<PreviewState | null>(null);
  const curRef = useRef(cur);
  curRef.current = cur;

  const fen = cur.fen;
  const chess = useMemo(() => new Chess(fen), [fen]);

  /** Merkt sich die beste bekannte Bewertung je Knoten (tiefere Suche gewinnt). */
  const recordEval = useCallback((nodeId: number, e: NodeEval) => {
    setEvals((prev) => {
      const old = prev.get(nodeId);
      if (old && (old.depth > e.depth || (old.depth === e.depth && old.cp === e.cp && old.mate === e.mate))) return prev;
      const next = new Map(prev);
      next.set(nodeId, e);
      return next;
    });
  }, [setEvals]);

  // Live-Analyse: 45 ms Entprellung beim schnellen Durchklicken, onInfo höchstens alle 140 ms ins UI
  useEffect(() => {
    setHoverUci(null);
    const nodeId = curRef.current.id;
    const term = terminalEval(fen);
    if (term) recordEval(nodeId, term);
    if (!engineOn) {
      setLines([]);
      return;
    }
    const eng = getEngine('analysis');
    eng.stop();
    setLines([]);
    if (chess.isGameOver()) return;
    let alive = true;
    let lastEmit = 0;
    let pending: EngineLine[] | null = null;
    let flushTimer: number | null = null;
    const keep = (ls: EngineLine[]) => {
      const top = ls[0];
      if (top && top.depth >= 8 && (top.cp !== undefined || top.mate !== undefined)) recordEval(nodeId, { cp: top.cp, mate: top.mate, depth: top.depth });
    };
    const emit = (ls: EngineLine[]) => {
      lastEmit = performance.now();
      pending = null;
      setLines(ls);
      keep(ls);
    };
    const startTimer = window.setTimeout(() => {
      if (!alive) return;
      void eng
        .search(fen, {
          depth: 24,
          multipv: 3,
          onInfo: (ls) => {
            if (!alive) return;
            const now = performance.now();
            if (now - lastEmit >= 140) {
              if (flushTimer !== null) {
                window.clearTimeout(flushTimer);
                flushTimer = null;
              }
              emit(ls);
            } else {
              pending = ls;
              if (flushTimer === null) {
                flushTimer = window.setTimeout(() => {
                  flushTimer = null;
                  if (alive && pending) emit(pending);
                }, 140 - (now - lastEmit));
              }
            }
          },
        })
        .then((r) => {
          if (!alive || !r.lines.length) return;
          if (flushTimer !== null) {
            window.clearTimeout(flushTimer);
            flushTimer = null;
          }
          emit(r.lines);
        });
    }, 45);
    return () => {
      alive = false;
      window.clearTimeout(startTimer);
      if (flushTimer !== null) window.clearTimeout(flushTimer);
      eng.stop();
    };
  }, [fen, engineOn, chess, recordEval]);

  // Hintergrund-Berechnung des Verlaufs beim Verlassen der Seite verwerfen
  useEffect(
    () => () => {
      computeTokenRef.current += 1;
    },
    [],
  );

  useEffect(() => {
    void identifyOpening(pathTo(cur).map((n) => n.fen)).then((o) => setOpening(o ? `${o.eco} · ${o.name}` : ''));
  }, [cur]);

  // Theorie-Abgleich des aktuellen Pfads für „Diese Linie üben“ im Buch-Tab
  const [theory, setTheory] = useState<OpeningTheory | null>(null);
  useEffect(() => {
    if (root.fen !== START_FEN) return;
    const path = pathTo(cur);
    if (path.length < 2) return;
    let active = true;
    void analyzeOpeningTheory(path.map((n) => n.san), [root.fen, ...path.map((n) => n.fen)], { side: orientation }).then(
      (t) => { if (active) setTheory(t); },
      () => { if (active) setTheory(null); },
    );
    return () => { active = false; };
  }, [cur, root, orientation]);

  const play = useCallback((uci: string) => {
    const n = addMove(curRef.current, uci);
    if (!n) return;
    moveSound(n.san);
    setPreview(null);
    setTutorArrows(null);
    setCur(n);
    setVersion((v) => v + 1);
  }, [setCur, setTutorArrows, setVersion]);

  const onMove = (from: string, to: string, promotion?: string) => play(from + to + (promotion ?? ''));

  const go = useCallback((dir: 'prev' | 'next' | 'first' | 'last') => {
    const c = curRef.current;
    setPreview(null);
    if (dir === 'prev' && c.parent) setCur(c.parent);
    else if (dir === 'next' && c.children[0]) {
      moveSound(c.children[0].san);
      setCur(c.children[0]);
    } else if (dir === 'first') {
      let n = c;
      while (n.parent) n = n.parent;
      setCur(n);
    } else if (dir === 'last') {
      let n = c;
      while (n.children[0]) n = n.children[0];
      setCur(n);
    }
  }, [setCur]);

  const startPreview = useCallback(
    (uciMoves: string[], label: string) => {
      if (!uciMoves.length) return;
      try {
        const baseFen = curRef.current.fen;
        const temp = new Chess(baseFen);
        const pFens: string[] = [baseFen];
        const pSans: string[] = [''];
        const pLast: ([string, string] | null)[] = [null];
        for (const u of uciMoves.slice(0, 12)) {
          const parsed = parseUci(u);
          let m: Move;
          try {
            m = temp.move(parsed);
          } catch {
            break;
          }
          pFens.push(temp.fen());
          pSans.push(formatSan(m.san, notation));
          pLast.push([m.from, m.to]);
        }
        if (pFens.length <= 1) return;
        setPreview({
          fens: pFens,
          sans: pSans,
          lastMoves: pLast,
          idx: 1,
          label,
        });
      } catch {
        // ignore invalid FEN
      }
    },
    [notation],
  );

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'TEXTAREA' || target.tagName === 'INPUT' || target.isContentEditable)) return;
      if (preview) {
        if (e.key === 'Escape') {
          setPreview(null);
        } else if (e.key === 'ArrowLeft') {
          e.preventDefault();
          setPreview((p) => (p ? { ...p, idx: Math.max(0, p.idx - 1) } : null));
        } else if (e.key === 'ArrowRight') {
          e.preventDefault();
          setPreview((p) => (p ? { ...p, idx: Math.min(p.fens.length - 1, p.idx + 1) } : null));
        }
        return;
      }
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        go('prev');
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        go('next');
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        go('first');
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        go('last');
      } else if (e.key === 'f' || e.key === 'F') {
        setOrientation((o) => (o === 'white' ? 'black' : 'white'));
      }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [go, preview]);

  // Handy/Tablet: aktuellen Zug in der Zugliste unter dem Brett sichtbar halten
  useEffect(() => {
    if (panelTab !== 'moves') return;
    const el = document.querySelector('.sa-an-panel .mv-inline.active');
    el?.scrollIntoView({ block: 'nearest' });
  }, [cur, panelTab]);

  const deleteFrom = (n: Node) => {
    if (!n.parent) return;
    n.parent.children = n.parent.children.filter((c) => c !== n);
    setPreview(null);
    setCur(n.parent);
    setVersion((v) => v + 1);
  };

  const promote = (n: Node) => {
    if (!n.parent) return;
    const p = n.parent;
    p.children = [n, ...p.children.filter((c) => c !== n)];
    setVersion((v) => v + 1);
  };

  /** Lädt eine gespeicherte oder von Lichess geladene Partie direkt aufs Analysebrett. */
  const loadGameRecordIntoBoard = (g: GameRecord) => {
    const startFen = g.startFen || START_FEN;
    const r = makeRoot(startFen);
    const c = new Chess(startFen);
    let n = r;
    for (const san of g.sans) {
      try {
        const m = c.move(san);
        n = addMove(n, moveToUci(m)) ?? n;
      } catch {
        break;
      }
    }
    setRoot(r);
    setCur(n);
    setGameMode(true);
    setLibrarySheetOpen(false);
    setOrientation(g.userColor);
    setPreview(null);
    setTutorArrows(null);
    setRailTab('moves');
    setVersion((v) => v + 1);
    toast({ icon: 'check', title: `Partie vs. ${g.botName} geladen`, text: `${Math.ceil(g.sans.length / 2)} Züge auf dem Analysebrett.` });
  };

  /** Lädt PGN in einen neuen Zugbaum; targetPly = null springt ans Partieende. */
  const loadPgnIntoBoard = (pgnText: string, targetPly: number | null): number => {
    const c = new Chess();
    c.loadPgn(pgnText);
    const hist = c.history({ verbose: true });
    const startFen = hist.length ? hist[0].before : c.fen();
    const r = makeRoot(startFen);
    let n = r;
    for (const m of hist) n = addMove(n, moveToUci(m)) ?? n;
    let target = n;
    if (targetPly !== null) {
      target = r;
      while (target.children[0] && target.ply < targetPly) target = target.children[0];
    }
    setRoot(r);
    setCur(target);
    setGameMode(hist.length > 0);
    setTutorArrows(null);
    setVersion((v) => v + 1);
    return hist.length;
  };

  /** Akzeptiert Lichess-/Chess.com-Link, PGN oder FEN. */
  const importGame = async (raw: string, opts: { quietOnParseError?: boolean } = {}): Promise<boolean> => {
    const t = raw.trim();
    if (!t) return false;

    if (GAME_URL_RE.test(t)) {
      const fenFromLink = extractLichessFenUrl(t);
      if (fenFromLink) {
        const r = makeRoot(fenFromLink.fen);
        setRoot(r);
        setCur(r);
        setGameMode(false);
        if (fenFromLink.orientation) setOrientation(fenFromLink.orientation);
        setPreview(null);
        setTutorArrows(null);
        setVersion((v) => v + 1);
        toast({ icon: 'check', title: 'Stellung von Lichess geladen' });
        return true;
      }
      try {
        const pgnText = await fetchPgnFromUrl(t);
        const count = loadPgnIntoBoard(pgnText, plyFromUrl(t));
        if (/lichess\.org\/[^/?#\s]+\/black\b/i.test(t)) setOrientation('black');
        else if (/lichess\.org\/[^/?#\s]+\/white\b/i.test(t)) setOrientation('white');
        setPreview(null);
        const site = /lichess/i.test(t) ? 'Lichess' : 'Chess.com';
        toast({ icon: 'check', title: `Partie von ${site} geladen`, text: `${Math.ceil(count / 2)} Züge auf dem Analysebrett.` });
        return true;
      } catch (err) {
        toast({
          icon: 'alert',
          tone: 'danger',
          title: 'Link konnte nicht geladen werden',
          text: err instanceof Error && err.message ? err.message : 'Bitte prüfe den Link oder füge das PGN direkt ein.',
        });
        return false;
      }
    }

    try {
      if (FEN_PREFIX_RE.test(t)) {
        new Chess(t);
        const r = makeRoot(t);
        setRoot(r);
        setCur(r);
        setGameMode(false);
        setTutorArrows(null);
        setVersion((v) => v + 1);
        toast({ icon: 'check', title: 'Stellung geladen' });
      } else {
        const count = loadPgnIntoBoard(t, null);
        toast({ icon: 'check', title: 'Partie geladen', text: `${Math.ceil(count / 2)} Züge auf dem Analysebrett.` });
      }
      setPreview(null);
      return true;
    } catch {
      if (!opts.quietOnParseError) {
        toast({ icon: 'alert', tone: 'danger', title: 'Konnte nicht gelesen werden', text: 'Bitte Lichess-/Chess.com-Link, PGN oder FEN einfügen.' });
      }
      return false;
    }
  };

  const doImport = async () => {
    if (importing) return;
    setImporting(true);
    try {
      if (await importGame(importText)) {
        setImportOpen(false);
        setImportText('');
      }
    } finally {
      setImporting(false);
    }
  };

  // Aus dem KI-Tutor: PGN/FEN, die sich nicht lesen lassen, behandelt der Tutor als normale Frage
  const handleTutorImport = (textOrUrl: string) => importGame(textOrUrl, { quietOnParseError: !GAME_URL_RE.test(textOrUrl.trim()) });
  // Der Zugbaum wird in place verändert; `version` markiert jede Änderung
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const currentPgn = useMemo(() => (root.children.length ? buildPgn(mainlineSans(root), {}, root.fen) : ''), [root, version]);

  /** Führt KI-Tutor-Aktionen am Brett aus und liefert deutsche Bestätigungen für die Badges. */
  const handleTutorActions = useCallback(
    (actions: TutorAction[]): string[] => {
      const chips: string[] = [];
      const startNode = curRef.current;
      let node = startNode;
      let treeChanged = false;
      let arrows: DrawShape[] | null = null;

      for (const a of actions) {
        switch (a.type) {
          case 'toggle_engine':
            setEngineOn(a.on);
            chips.push(a.on ? 'Stockfish eingeschaltet' : 'Stockfish ausgeschaltet');
            break;
          case 'play_moves': {
            const branchHadOthers = node.children.length > 0;
            let played = 0;
            let created = false;
            let failedSan: string | null = null;
            for (const raw of a.sans) {
              const uci = sanToUci(node.fen, raw);
              const before = node.children.length;
              const next = uci ? addMove(node, uci) : null;
              if (!next) {
                failedSan = raw;
                break;
              }
              if (node.children.length > before) created = true;
              node = next;
              played++;
            }
            if (created) treeChanged = true;
            if (!played) chips.push(`Zug ${failedSan ?? ''} nicht spielbar`.replace(/\s+/g, ' ').trim());
            else {
              const base = created && branchHadOthers ? 'Variante am Brett angelegt' : `${played} ${played === 1 ? 'Zug' : 'Züge'} am Brett gespielt`;
              chips.push(failedSan ? `${base} (${failedSan} ungültig)` : base);
            }
            break;
          }
          case 'draw_arrows':
            arrows = a.arrows.map((x) => ({ orig: x.from as Key, dest: x.to as Key, brush: x.color ?? 'green' }));
            chips.push(`${arrows.length} ${arrows.length === 1 ? 'Pfeil' : 'Pfeile'} gezeichnet`);
            break;
          case 'navigate': {
            const next = stepNode(node, a.direction);
            chips.push(next === node ? 'Navigation: bereits am Ziel' : NAV_LABEL[a.direction]);
            node = next;
            break;
          }
          case 'flip_board':
            if (a.orientation) {
              setOrientation(a.orientation);
              chips.push(`Brett aus Sicht von ${a.orientation === 'white' ? 'Weiß' : 'Schwarz'}`);
            } else {
              setOrientation((o) => (o === 'white' ? 'black' : 'white'));
              chips.push('Brett gedreht');
            }
            break;
          case 'start_bot_game': {
            const botFen = node.fen;
            if (new Chess(botFen).isGameOver()) {
              chips.push('Stellung ist beendet – keine Partie möglich');
              break;
            }
            computeTokenRef.current += 1;
            navigate(`/play/coach?fen=${encodeURIComponent(botFen)}&color=${a.color ?? orientation}&assist=1&tc=none`);
            chips.push('Partie gegen Stockfish gestartet');
            break;
          }
          default:
            break;
        }
      }

      if (node !== startNode || treeChanged) {
        if (node !== startNode && node.san) moveSound(node.san);
        setPreview(null);
        setCur(node);
        setVersion((v) => v + 1);
      }
      if (arrows) setTutorArrows({ nodeId: node.id, shapes: arrows });
      return chips;
    },
    [orientation, setCur, setEngineOn, setOrientation, setTutorArrows, setVersion],
  );

  // Linie für den Bewertungsverlauf: Weg bis zum aktuellen Zug + Hauptfortsetzung danach
  const chartNodes: Node[] = [root, ...pathTo(cur)];
  const chartIndex = chartNodes.length - 1;
  for (let n = cur; n.children[0]; ) {
    n = n.children[0];
    chartNodes.push(n);
  }
  const chartPoints: EvalChartPoint[] = chartNodes.map((n) => {
    const e = evals.get(n.id);
    return { ply: n.ply, san: n.san ? formatSan(n.san, notation) : '', cp: e?.cp, mate: e?.mate };
  });

  const computeChart = async () => {
    if (isEngineLocked()) {
      toast({ icon: 'alert', tone: 'danger', title: 'Engine gesperrt', text: 'Während einer laufenden Lichess-Partie rechnet Stockfish nicht.' });
      return;
    }
    const todo = chartNodes.filter((n) => (evals.get(n.id)?.depth ?? 0) < CHART_DEPTH);
    if (!todo.length) return;
    const token = ++computeTokenRef.current;
    setChartProgress({ done: 0, total: todo.length });
    // Eigene Engine-Instanz, damit die Live-Analyse am Brett weiterläuft
    const eng = getEngine('review');
    for (let i = 0; i < todo.length; i++) {
      if (computeTokenRef.current !== token) return;
      const n = todo[i];
      const term = terminalEval(n.fen);
      if (term) recordEval(n.id, term);
      else {
        const r = await eng.search(n.fen, { depth: CHART_DEPTH, multipv: 1 });
        if (computeTokenRef.current !== token) return;
        const top = r.lines[0];
        if (top && (top.cp !== undefined || top.mate !== undefined)) recordEval(n.id, { cp: top.cp, mate: top.mate, depth: top.depth });
      }
      setChartProgress({ done: i + 1, total: todo.length });
    }
    if (computeTokenRef.current === token) setChartProgress(null);
  };

  const cancelChart = () => {
    computeTokenRef.current += 1;
    setChartProgress(null);
  };

  const playBookSan = (san: string) => {
    const uci = sanToUci(curRef.current.fen, san);
    if (uci) play(uci);
    setHoverUci(null);
  };

  const copy = (text: string, what: string) => {
    void navigator.clipboard?.writeText(text);
    toast({ icon: 'check', title: `${what} kopiert` });
  };

  const best = lines[0];
  const baseShapes: DrawShape[] = engineOn
    ? lines.slice(0, 2).flatMap((l, i) =>
        l.pv[0] ? [{ orig: l.pv[0].slice(0, 2) as Key, dest: l.pv[0].slice(2, 4) as Key, brush: i === 0 ? 'paleBlue' : 'paleGrey' }] : [],
      )
    : [];
  const hoverShape: DrawShape[] =
    hoverUci && hoverUci.length >= 4
      ? [{ orig: hoverUci.slice(0, 2) as Key, dest: hoverUci.slice(2, 4) as Key, brush: 'paleGreen' }]
      : [];
  const tutorShapes: DrawShape[] = tutorArrows && tutorArrows.nodeId === cur.id ? tutorArrows.shapes : [];
  const shapes: DrawShape[] = preview ? [] : [...baseShapes, ...tutorShapes, ...hoverShape];

  const boardFen = preview ? preview.fens[preview.idx] : fen;
  const boardChess = useMemo(() => (preview ? new Chess(boardFen) : chess), [preview, boardFen, chess]);
  const lastMove = preview
    ? preview.lastMoves[preview.idx]
    : cur.uci
      ? [cur.uci.slice(0, 2), cur.uci.slice(2, 4)]
      : null;

  const fmt = (s: string) => formatSan(s, notation);
  const endText = chess.isCheckmate() ? 'Schachmatt' : chess.isStalemate() ? 'Patt' : chess.isDraw() ? 'Remis' : '';
  const isFenStart = root.fen !== START_FEN;
  const positionLabel = cur.san ? `Nach ${fmt(cur.san)}` : isFenStart ? 'Ausgangsstellung' : 'Startstellung';
  const canBack = cur.parent !== null;
  const canForward = cur.children.length > 0;
  const backTitle = (label: string) => (!canBack && isFenStart ? 'FEN-Ausgangsstellung (keine vorherigen Züge gespeichert)' : label);

  const selectNode = (n: Node) => {
    setPreview(null);
    setCur(n);
  };

  const moveSpan = (n: Node, showNum: boolean): ReactNode => (
    <span
      key={n.id}
      className={`mv-inline ${!preview && n === cur ? 'active' : ''}`}
      onClick={() => selectNode(n)}
      onContextMenu={(e) => {
        e.preventDefault();
        deleteFrom(n);
      }}
      title="Rechtsklick: Zug löschen"
    >
      {(n.ply % 2 === 1 || showNum) && <span className="dim">{Math.ceil(n.ply / 2)}{n.ply % 2 === 1 ? '.' : '…'}</span>}
      {fmt(n.san)}
    </span>
  );

  const renderLine = (start: Node, first: boolean): ReactNode[] => {
    const out: ReactNode[] = [];
    let p = start;
    let needNum = first;
    while (p.children.length) {
      const main = p.children[0];
      out.push(moveSpan(main, needNum));
      needNum = false;
      if (p.children.length > 1) {
        for (const alt of p.children.slice(1)) {
          out.push(
            <div key={`v${alt.id}`} className="variation">
              {moveSpan(alt, true)}
              {renderLine(alt, false)}
              <button className="btn btn-ghost btn-sm" style={{ padding: '0 6px', marginLeft: 4 }} title="Zur Hauptvariante machen" onClick={() => promote(alt)}>
                ↑
              </button>
            </div>,
          );
        }
        needNum = true;
      }
      p = main;
    }
    return out;
  };

  // SAN-Umrechnung nur einmal je Engine-Update: Tutor, Engine-Zeilen und Mobil-Vorschau teilen sie
  const tutorLines = useMemo(
    () =>
      lines.map((l) => ({
        uci: l.pv.slice(0, 10),
        san: uciLineToSan(fen, l.pv, 10),
        scoreText: formatEval(l),
        cp: l.cp,
        mate: l.mate,
      })),
    [lines, fen],
  );

  const numberedLine = (sans: string[]) =>
    sans
      .map((s, i) => {
        const ply = cur.ply + i + 1;
        return (ply % 2 === 1 || i === 0 ? `${Math.ceil(ply / 2)}${ply % 2 === 1 ? '.' : '…'}` : '') + fmt(s);
      })
      .join(' ');

  const renderEngineLines = () =>
    engineOn ? (
      endText ? (
        <div className="small muted">{endText}</div>
      ) : (
        <>
          <div className="spread tiny dim sa-mb-6">
            <span className="sa-tnum">Tiefe {best?.depth ?? 0}</span>
            {!lines.length && <Spinner size="sm" />}
          </div>
          <div className="engine-lines">
            {lines.map((l, idx) => (
              <div
                key={l.multipv}
                className="engine-line"
                tabIndex={0}
                onClick={() => {
                  if (l.pv[0]) play(l.pv[0]);
                }}
                onMouseEnter={() => setHoverUci(l.pv[0] ?? null)}
                onMouseLeave={() => setHoverUci((curHover) => (curHover === l.pv[0] ? null : curHover))}
                onFocus={() => setHoverUci(l.pv[0] ?? null)}
                onBlur={() => setHoverUci((curHover) => (curHover === l.pv[0] ? null : curHover))}
                onKeyDown={(e) => {
                  if ((e.key === 'Enter' || e.key === ' ') && l.pv[0]) {
                    e.preventDefault();
                    play(l.pv[0]);
                  }
                }}
              >
                <span className={`score sa-tnum ${(l.mate ?? l.cp ?? 0) >= 0 ? 'sa-text-main' : 'muted'}`}>
                  {formatEval(l)}
                </span>
                <span className="pv">{numberedLine(tutorLines[idx]?.san ?? [])}</span>
              </div>
            ))}
          </div>
        </>
      )
    ) : null;

  /** Ausgangsstellungs-Pill + Variantenwahl am aktuellen Zug (Forken) */
  const renderForkBar = () => (
    <>
      <div className="row wrap gap-6">
        <Button size="sm" variant={!preview && cur === root ? 'primary' : 'ghost'} onClick={() => selectNode(root)}>
          {isFenStart ? `Ausgangsstellung (Zug ${Math.floor(root.ply / 2) + 1})` : 'Startstellung'}
        </Button>
        {isFenStart && !root.children.length && <span className="tiny muted">FEN ohne vorherige Züge – ziehe zum Forken</span>}
      </div>
      {cur.children.length > 1 && (
        <div
          className="row wrap gap-4"
          style={{ padding: '4px 6px', borderRadius: 'var(--radius-sm)', background: 'var(--surface-2)', border: '1px solid var(--border)' }}
        >
          <span className="tiny muted" style={{ marginRight: 2 }}>
            Varianten ab hier:
          </span>
          {cur.children.map((ch, idx) => (
            <Button
              key={ch.id}
              size="sm"
              variant={idx === 0 ? 'secondary' : 'ghost'}
              onClick={() => {
                moveSound(ch.san);
                selectNode(ch);
              }}
            >
              {`${Math.ceil(ch.ply / 2)}${ch.ply % 2 === 1 ? '.' : '…'}${fmt(ch.san)}`}
            </Button>
          ))}
        </div>
      )}
    </>
  );

  const renderBook = () => (
    <BookPanel
      fen={fen}
      sansFromStart={isFenStart ? null : pathTo(cur).map((n) => n.san)}
      notation={notation}
      onPlay={(san) => playBookSan(san)}
      onHover={(san) => setHoverUci(san ? sanToUci(fen, san) : null)}
      theory={isFenStart || pathTo(cur).length < 2 ? null : theory}
      side={orientation}
      onJump={(p) => setCur(p > 0 ? (pathTo(cur)[p - 1] ?? cur) : root)}
    />
  );

  const renderGames = () => <AnalysisGamesPanel onLoad={(g) => loadGameRecordIntoBoard(g)} />;

  const railTabs = (
    <Seg
      label="Ansicht der Analyseleiste"
      value={railTab}
      onChange={setRailTab}
      options={[
        { value: 'moves', label: 'Züge' },
        { value: 'book', label: 'Buch' },
        { value: 'games', label: 'Partien' },
      ]}
    />
  );

  const clearArrowsButton =
    tutorShapes.length > 0 && !preview ? (
      <Button size="sm" variant="ghost" icon="x" onClick={() => setTutorArrows(null)} title="Vom KI-Tutor gezeichnete Pfeile entfernen">
        Pfeile löschen
      </Button>
    ) : null;

  const toolsButtons = (closeAfter = false) => (
    <div className="grid grid-2 gap-8" onClick={closeAfter ? () => setToolsSheetOpen(false) : undefined}>
      <Button variant="primary" onClick={() => setImportOpen(true)}>
        <Icon name="link" /> Link / PGN laden
      </Button>
      <Button onClick={() => setOrientation((o) => (o === 'white' ? 'black' : 'white'))}>
        <Icon name="flip" /> Drehen
      </Button>
      <Button onClick={() => copy(buildPgn(mainlineSans(root), {}, root.fen), 'PGN')}>
        <Icon name="copy" /> PGN kopieren
      </Button>
      <Button onClick={() => copy(fen, 'FEN')}>
        <Icon name="copy" /> FEN kopieren
      </Button>
      <Button disabled={chess.isGameOver()} onClick={() => navigate(`/play/coach?fen=${encodeURIComponent(fen)}&color=${turnColor(fen)}&assist=1&tc=none`)}>
        <Icon name="bot" /> Gegen Bot ausspielen
      </Button>
      <Button
        onClick={() => {
          const r = makeRoot(START_FEN);
          setPreview(null);
          setTutorArrows(null);
          setRoot(r);
          setCur(r);
          setGameMode(false);
        }}
      >
        <Icon name="refresh" /> Neues Brett
      </Button>
    </div>
  );

  // Freie Analyse (Handy): drei verschiedene Kandidatenzüge – während Stockfish rechnet, können Zeilen kurz denselben ersten Zug haben
  const candidates = lines
    .map((line, i) => ({ line, sans: tutorLines[i]?.san ?? [] }))
    .filter((c, k, arr) => c.line.pv[0] && arr.findIndex((x) => x.line.pv[0] === c.line.pv[0]) === k);

  const bestPreviewSan = best?.pv.length ? numberedLine((tutorLines[0]?.san ?? []).slice(0, 5)) : '';

  const tutorPgn = root.children.length ? currentPgn : undefined;

  return (
    <div className="page-studio sa-analysis">
      {/* Kompakte einzeilige Kopfzeile für Handy & Hochformat-iPad (< 1024 px) */}
      <header className="sa-mobile-topbar">
        <IconButton icon="left" size="sm" label="Zurück" onClick={() => back('/mehr')} />
        <div className="sa-mobile-top-main">
          <span className="sa-mobile-top-title">Analyse</span>
          {opening && <span className="tiny muted sa-ellipsis">· {opening}</span>}
        </div>
        <div className="sa-mobile-top-actions">
          {!gameMode && <IconButton icon="book" size="sm" label="Partien & Eröffnungsbuch" onClick={() => setLibrarySheetOpen(true)} />}
          <IconButton icon="upload" size="sm" label="Partie laden (Link, PGN, FEN)" onClick={() => setImportOpen(true)} />
          <IconButton icon="more" size="sm" label="Werkzeuge" onClick={() => setToolsSheetOpen(true)} />
        </div>
      </header>

      <div
        className="desk"
        data-focus={deskFocus}
        data-tutor-collapsed={tutorCollapsed ? '' : undefined}
        data-panel-collapsed={panelCollapsed ? '' : undefined}
      >
        {/* Spalte 1: KI-Tutor (einklappbar ab 1360 px) */}
        <div className="desk-tutor">
          <TutorDrawer
            mode="docked"
            open={true}
            onClose={() => {}}
            fen={fen}
            lines={tutorLines}
            opening={opening || undefined}
            sessionKey="analysis"
            focused={deskFocus === 'chat'}
            onToggleFocus={() => setDeskFocus(deskFocus === 'chat' ? 'balanced' : 'chat')}
            onCollapse={toggleTutor}
            hasMove={canBack}
            positionLabel={positionLabel}
            pgn={tutorPgn}
            onImportGame={handleTutorImport}
            onPreviewLine={(uci, label) => startPreview(uci, label || 'Tutor-Variante')}
            onExecuteActions={handleTutorActions}
          />
        </div>

        {/* Spalte 2: Brett-Bühne */}
        <div className="desk-stage">
          <div className="desk-stage-inner">
            <div className="sa-stage-topbar">
              <div className="row gap-8 sa-min-0">
                {wideStudio && tutorCollapsed && (
                  <IconButton icon="panelLeft" size="sm" label="KI-Tutor einblenden" onClick={toggleTutor} />
                )}
                {!wideStudio && (
                  <IconButton icon="sparkle" size="sm" label="KI-Tutor öffnen" onClick={() => setTutorOpen(true)} />
                )}
                {opening && <span className="tiny muted sa-ellipsis">{opening}</span>}
              </div>
              <div className="row gap-6 sa-shrink-0">
                {panelCollapsed && engineOn && best && (
                  <span className="badge sa-tnum">{formatEval(best)}</span>
                )}
                <IconButton
                  icon="expand"
                  size="sm"
                  label={zenActive ? 'Fokusmodus beenden (Z)' : 'Fokusmodus (Z)'}
                  active={zenActive}
                  onClick={toggleZen}
                />
                {panelCollapsed && (
                  <IconButton icon="panelRight" size="sm" label="Analyseleiste einblenden" onClick={togglePanel} />
                )}
              </div>
            </div>

            {preview && (
              <div className="return-line">
                <div className="row gap-8 sa-min-0">
                  <span className="small sa-semibold sa-ellipsis">
                    Variante: {preview.label}
                  </span>
                  <span className="tiny muted sa-tnum sa-shrink-0">
                    {preview.idx}/{preview.fens.length - 1}
                    {preview.sans[preview.idx] ? ` · ${preview.sans[preview.idx]}` : ''}
                  </span>
                </div>
                <div className="row gap-4 sa-shrink-0">
                  <IconButton
                    icon="left"
                    size="sm"
                    label="Vorheriger Variantenzug"
                    disabled={preview.idx <= 0}
                    onClick={() => setPreview((p) => (p ? { ...p, idx: Math.max(0, p.idx - 1) } : null))}
                  />
                  <IconButton
                    icon="right"
                    size="sm"
                    label="Nächster Variantenzug"
                    disabled={preview.idx >= preview.fens.length - 1}
                    onClick={() => setPreview((p) => (p ? { ...p, idx: Math.min(p.fens.length - 1, p.idx + 1) } : null))}
                  />
                  <Button size="sm" onClick={() => setPreview(null)}>
                    Zurück
                  </Button>
                </div>
              </div>
            )}

            {/* Mobil: kompakte 1-Zeilen-Engine-Vorschau (antippbar zum Ausspielen) */}
            {engineOn && (bestPreviewSan || endText) && (
              <button
                type="button"
                className={`only-mobile sa-inline-bar ${gameMode ? '' : 'sa-hide-touch'}`}
                onClick={() => (best?.pv[0] ? play(best.pv[0]) : setPanelTab('engine'))}
                title="Antippen spielt den besten Zug"
              >
                <span className="sa-tnum sa-strong sa-shrink-0">{endText || formatEval(best)}</span>
                <span className="muted sa-ellipsis grow" style={{ textAlign: 'left' }}>
                  {endText ? '' : bestPreviewSan}
                </span>
                <span className="tiny dim sa-tnum sa-shrink-0">{best ? `T${best.depth}` : ''}</span>
              </button>
            )}

            <div className="sa-board-fit">
              <div className="board-row">
                {engineOn && <EvalBar line={best ?? (chess.isCheckmate() ? { mate: 0 } : undefined)} orientation={orientation} />}
                <div className={`board-size ${engineOn ? '' : 'no-eval'}`}>
                  <Board
                    onNavigate={(d) => {
                      if (preview) {
                        setPreview((p) =>
                          p
                            ? {
                                ...p,
                                idx: d === 'prev' ? Math.max(0, p.idx - 1) : Math.min(p.fens.length - 1, p.idx + 1),
                              }
                            : null,
                        );
                        return;
                      }
                      go(d);
                    }}
                    fen={boardFen}
                    orientation={orientation}
                    movable={preview ? null : 'both'}
                    lastMove={lastMove}
                    check={boardChess.inCheck()}
                    onMove={onMove}
                    shapes={shapes}
                  />
                </div>
              </div>
            </div>

            {/* Handy hochkant: Bewertungsbalken waagerecht unter dem Brett, damit das Brett die volle Breite bekommt */}
            {engineOn && (
              <EvalBarH
                className="only-mobile sa-an-hbar"
                line={best ?? (chess.isCheckmate() ? { mate: 0 } : undefined)}
                orientation={orientation}
              />
            )}

            {/* Freie Analyse (ohne geladene Partie) auf Handy/Tablet: Zugleiste + die drei besten Züge zum Antippen */}
            {!gameMode && (
              <div className="only-mobile sa-an-free">
                {root.children.length > 0 && (
                  <MoveStrip
                    startFen={root.fen}
                    sans={chartNodes.slice(1).map((n) => n.san)}
                    shown={preview ? 0 : chartIndex}
                    onSelect={(i) => {
                      const target = chartNodes[i];
                      if (target) selectNode(target);
                    }}
                    arrows={false}
                  />
                )}
                {!engineOn ? (
                  <div className="sa-an-cand-off">
                    <span className="small muted">Stockfish ist aus.</span>
                    <Button size="sm" variant="primary" onClick={() => setEngineOn(true)}>
                      Einschalten
                    </Button>
                  </div>
                ) : endText ? (
                  <div className="sa-an-cand-off small muted">{endText}</div>
                ) : (
                  <div className="sa-an-cands" role="list" aria-label="Beste Züge laut Stockfish">
                    {[0, 1, 2].map((idx) => {
                      const c = candidates[idx];
                      const l = c?.line;
                      const parts = c ? numberedLine(c.sans.slice(0, 5)).split(' ') : [];
                      return (
                        <button
                          key={idx}
                          type="button"
                          role="listitem"
                          className={`sa-an-cand ${idx === 0 ? 'is-best' : ''}`}
                          disabled={!l?.pv[0] || !!preview}
                          onClick={() => l?.pv[0] && play(l.pv[0])}
                          aria-label={l ? `${parts[0]} spielen (${formatEval(l)})` : 'Stockfish rechnet'}
                        >
                          <span className="sa-an-cand-eval sa-tnum">{l ? formatEval(l) : '…'}</span>
                          <span className="sa-an-cand-move">{parts[0] ?? ''}</span>
                          <span className="sa-an-cand-rest">{parts.slice(1).join(' ')}</span>
                        </button>
                      );
                    })}
                    <div className="tiny dim sa-tnum sa-an-cand-depth">
                      {best ? `Stockfish · Tiefe ${best.depth}` : 'Stockfish rechnet …'}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Bewertungsverlauf: Klick springt zum Zug, „Verlauf berechnen“ rechnet auf eigener Engine-Instanz */}
            <div className="eval-chart-slot only-desktop" style={{ width: '100%', maxWidth: 920, flex: '0 0 auto' }}>
              <EvalChart
                points={chartPoints}
                currentIndex={chartIndex}
                height={CHART_H}
                onSelect={(i) => {
                  const target = chartNodes[i];
                  if (target) selectNode(target);
                }}
                onComputeAll={() => void computeChart()}
                onCancelCompute={cancelChart}
                progress={chartProgress}
              />
            </div>

            {/* Handy/Tablet: fester Bereich unter (Querformat: neben) dem Brett – Züge immer sichtbar */}
            {gameMode && (
            <div className="only-mobile sa-an-panel">
              <div className="sa-an-panel-head">
                <Seg
                  block
                  label="Bereich unter dem Brett"
                  value={panelTab}
                  onChange={setPanelTab}
                  options={[
                    { value: 'moves', label: 'Züge' },
                    { value: 'engine', label: 'Engine' },
                    { value: 'book', label: 'Buch' },
                    { value: 'games', label: 'Partien' },
                  ]}
                />
                {clearArrowsButton}
              </div>
              <div className="sa-an-panel-body">
                {panelTab === 'moves' && (
                  <>
                    {cur.children.length > 1 && renderForkBar()}
                    <div className="sa-moves-inline sa-an-moves">
                      {root.children.length ? (
                        renderLine(root, true)
                      ) : (
                        <span className="small dim">Ziehe auf dem Brett oder lade oben rechts eine Partie (Link, PGN oder FEN). Zurückgehen und anders ziehen legt eine Variante an.</span>
                      )}
                    </div>
                    {root.children.length > 0 && (
                      <div className="sa-an-chart">
                        <EvalChart
                          points={chartPoints}
                          currentIndex={chartIndex}
                          height={64}
                          onSelect={(i) => {
                            const target = chartNodes[i];
                            if (target) selectNode(target);
                          }}
                          onComputeAll={() => void computeChart()}
                          onCancelCompute={cancelChart}
                          progress={chartProgress}
                        />
                      </div>
                    )}
                  </>
                )}
                {panelTab === 'engine' &&
                  (engineOn ? (
                    renderEngineLines()
                  ) : (
                    <div className="col gap-8 sa-align-start">
                      <span className="small muted">Stockfish ist ausgeschaltet.</span>
                      <Button size="sm" variant="primary" onClick={() => setEngineOn(true)}>
                        Stockfish einschalten
                      </Button>
                    </div>
                  ))}
                {panelTab === 'book' && renderBook()}
                {panelTab === 'games' && renderGames()}
              </div>
            </div>
            )}

            {panelCollapsed && (
              <div className="sa-stage-quickbar">
                <IconButton icon="first" size="sm" label={backTitle('Zum Anfang')} disabled={!canBack} onClick={() => go('first')} />
                <IconButton icon="left" size="sm" label={backTitle('Zug zurück')} disabled={!canBack} onClick={() => go('prev')} />
                <IconButton icon="right" size="sm" label="Zug vor" disabled={!canForward} onClick={() => go('next')} />
                <IconButton icon="last" size="sm" label="Zum Ende" disabled={!canForward} onClick={() => go('last')} />
                <IconButton icon="flip" size="sm" label="Brett drehen" onClick={() => setOrientation((o) => (o === 'white' ? 'black' : 'white'))} />
                <Button size="sm" variant={engineOn ? 'primary' : 'secondary'} onClick={() => setEngineOn((v) => !v)}>
                  Stockfish
                </Button>
              </div>
            )}
          </div>
        </div>

        {/* Spalte 3: Analyse-Steuerung (Desktop / iPad-Querformat, einklappbar) */}
        <div className="desk-moves">
          <div className="side-heading">
            <div className="col sa-min-0">
              <h3 className="sa-desk-title">Analysebrett</h3>
              {opening && <span className="tiny muted sa-ellipsis">{opening}</span>}
            </div>
            <div className="row gap-6 sa-shrink-0">
              <Switch checked={engineOn} onChange={setEngineOn} label="Stockfish 19" />
              <IconButton
                className="sa-desk-focus-btn"
                icon="expand"
                size="sm"
                label={deskFocus === 'moves' ? 'Analysebereich verkleinern' : 'Analysebereich vergrößern'}
                active={deskFocus === 'moves'}
                onClick={() => setDeskFocus(deskFocus === 'moves' ? 'balanced' : 'moves')}
              />
              <IconButton icon="panelRight" size="sm" label="Analyseleiste einklappen" onClick={togglePanel} />
            </div>
          </div>

          <div className="sa-desk-section spread" style={{ flexWrap: 'wrap', gap: 8 }}>
            {railTabs}
            {clearArrowsButton}
          </div>

          {railTab === 'book' && <div className="fill sa-moves-wrap">{renderBook()}</div>}

          {railTab === 'games' && <div className="desk-scroll sa-moves-wrap">{renderGames()}</div>}

          {railTab === 'moves' && engineOn && <div className="sa-desk-section">{renderEngineLines()}</div>}

          {railTab === 'moves' && (
            <div className="fill sa-moves-wrap gap-6">
              {renderForkBar()}
              <div className="moves tall sa-moves-inline">
                {root.children.length ? (
                  renderLine(root, true)
                ) : (
                  <span className="small dim">Ziehe auf dem Brett, um eine Analyse zu beginnen. Zurückgehen + anderer Zug legt automatisch eine neue Variante an.</span>
                )}
              </div>
            </div>
          )}

          <div className="sa-desk-strip">
            {toolsButtons(false)}
            <div className="tiny dim only-desktop">
              Tastatur: <span className="kbd">←</span> <span className="kbd">→</span> navigieren, <span className="kbd">F</span> Brett drehen. Rechtsklick auf einen Zug löscht ihn.
            </div>
          </div>

          <div className="board-controls">
            <Button className="only-narrow" onClick={() => setTutorOpen(true)}>
              <Icon name="sparkle" /> KI-Tutor
            </Button>
            <Button onClick={() => go('first')} disabled={!canBack} title={backTitle('Zum Anfang')} aria-label="Zum Anfang"><Icon name="first" /></Button>
            <Button onClick={() => go('prev')} disabled={!canBack} title={backTitle('Zug zurück')} aria-label="Zug zurück"><Icon name="left" /></Button>
            <Button onClick={() => go('next')} disabled={!canForward} aria-label="Zug vor"><Icon name="right" /></Button>
            <Button onClick={() => go('last')} disabled={!canForward} aria-label="Zum Ende"><Icon name="last" /></Button>
          </div>
        </div>
      </div>

      {/* Kompakte feste Aktionsleiste unten für Handy & Hochformat-iPad (< 1024 px): kein Scrollen */}
      <div className="sa-mobile-dock" role="toolbar" aria-label="Analyse-Steuerung">
        <div className="sa-dock-group">
          <button
            type="button"
            className="sa-dock-btn"
            onClick={() => setTutorOpen(true)}
            aria-label="KI-Tutor"
            title="KI-Tutor"
          >
            <Icon name="sparkle" size={20} />
            <span className="sa-dock-label">Tutor</span>
          </button>
          <button
            type="button"
            className={`sa-dock-btn ${engineOn ? 'is-active' : ''}`}
            onClick={() => setEngineOn((v) => !v)}
            aria-label="Stockfish ein- oder ausschalten"
            title="Stockfish 19"
          >
            <Icon name="chart" size={20} />
            <span className="sa-dock-label">Engine</span>
          </button>
          <button
            type="button"
            className="sa-dock-btn"
            onClick={() => setOrientation((o) => (o === 'white' ? 'black' : 'white'))}
            aria-label="Brett drehen"
            title="Brett drehen"
          >
            <Icon name="flip" size={20} />
            <span className="sa-dock-label">Drehen</span>
          </button>
        </div>
        <div className="sa-dock-group">
          <button type="button" className="sa-dock-btn is-ghost" disabled={!canBack} onClick={() => go('first')} aria-label="Zum Anfang" title={backTitle('Zum Anfang')}>
            <Icon name="first" size={20} />
          </button>
          <button type="button" className="sa-dock-btn is-ghost" disabled={!canBack} onClick={() => go('prev')} aria-label="Zug zurück" title={backTitle('Zug zurück')}>
            <Icon name="left" size={20} />
          </button>
          <button type="button" className="sa-dock-btn is-ghost" disabled={!canForward} onClick={() => go('next')} aria-label="Zug vor">
            <Icon name="right" size={20} />
          </button>
          <button type="button" className="sa-dock-btn is-ghost" disabled={!canForward} onClick={() => go('last')} aria-label="Zum Ende">
            <Icon name="last" size={20} />
          </button>
        </div>
      </div>

      {/* Freie Analyse (Handy/Tablet): Partien wählen und Eröffnungsbuch */}
      <Dialog open={librarySheetOpen} onClose={() => setLibrarySheetOpen(false)} title="Partien & Eröffnungsbuch">
        <div className="col gap-12">
          <Seg
            block
            label="Inhalt"
            value={railTab === 'book' ? 'book' : 'games'}
            onChange={(v) => setRailTab(v)}
            options={[
              { value: 'games', label: 'Partien' },
              { value: 'book', label: 'Buch' },
            ]}
          />
          {railTab === 'book' ? (
            <BookPanel
              fen={fen}
              sansFromStart={isFenStart ? null : pathTo(cur).map((n) => n.san)}
              notation={notation}
              onPlay={(san) => {
                playBookSan(san);
                setLibrarySheetOpen(false);
              }}
              onHover={() => {}}
              theory={isFenStart || pathTo(cur).length < 2 ? null : theory}
              side={orientation}
              onJump={(p) => {
                setCur(p > 0 ? (pathTo(cur)[p - 1] ?? cur) : root);
                setLibrarySheetOpen(false);
              }}
            />
          ) : (
            renderGames()
          )}
        </div>
      </Dialog>

      {/* Zusatzfenster für Werkzeuge (Handy/Tablet) */}
      <Dialog open={toolsSheetOpen} onClose={() => setToolsSheetOpen(false)} title="Werkzeuge">
        {toolsButtons(true)}
      </Dialog>

      <Dialog
        open={importOpen}
        onClose={() => setImportOpen(false)}
        title="Partie laden"
        width={560}
        actions={
          <>
            <Button onClick={() => setImportOpen(false)}>Abbrechen</Button>
            <Button variant="primary" disabled={importing || !importText.trim()} onClick={() => void doImport()}>
              {importing ? 'Lädt …' : 'Laden'}
            </Button>
          </>
        }
      >
        <p className="small muted sa-mb-12">
          Füge einen Lichess- oder Chess.com-Link (Partie, Studie, Analyse- oder Editor-Link), eine Partie (PGN) oder eine Stellung (FEN) ein.
          Partie-Links laden die ganze Partie und springen ans Ende (oder zum Zug aus dem Link).
        </p>
        <textarea
          className="input"
          rows={8}
          value={importText}
          onChange={(e) => setImportText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
              e.preventDefault();
              void doImport();
            }
          }}
          placeholder={'https://lichess.org/abcd1234  ·  1. e4 e5 2. Nf3 Nc6 …  ·  rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1'}
          autoFocus
        />
      </Dialog>
      <TutorDrawer
        mode="drawer"
        open={tutorOpen}
        onClose={() => setTutorOpen(false)}
        fen={fen}
        lines={tutorLines}
        opening={opening || undefined}
        sessionKey="analysis"
        hasMove={canBack}
        positionLabel={positionLabel}
        pgn={tutorPgn}
        onImportGame={handleTutorImport}
        onPreviewLine={(uci, label) => {
          setTutorOpen(false);
          startPreview(uci, label || 'Tutor-Variante');
        }}
        onExecuteActions={handleTutorActions}
      />
    </div>
  );
}
