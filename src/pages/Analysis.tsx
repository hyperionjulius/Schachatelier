import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Chess, type Move } from 'chess.js';
import type { Key } from '@lichess-org/chessground/types';
import Board, { type DrawShape } from '../components/Board';
import Icon from '../components/Icon';
import Drawer from '../components/Drawer';
import TutorDrawer from '../components/TutorDrawer';
import { drawer } from '../lib/drawer';
import { EvalBar, Modal, Toggle, toast } from '../components/ui';
import { formatEval, getEngine, type EngineLine } from '../lib/engine';
import { identifyOpening } from '../lib/openings';
import { useStore } from '../lib/store';
import { navigate, useRoute } from '../lib/router';
import { buildPgn, formatSan, moveToUci, parseUci, playUci, START_FEN, turnColor, uciLineToSan, type Color } from '../lib/chess';
import { moveSound } from '../lib/sound';

type DeskFocus = 'balanced' | 'chat' | 'moves';

function readDeskFocus(): DeskFocus {
  try {
    const v = localStorage.getItem('atelier-desk-focus');
    if (v === 'balanced' || v === 'chat' || v === 'moves') return v;
  } catch {
    // ignore storage errors
  }
  return 'balanced';
}

function FocusSvg({ expanded, size = 14 }: { expanded: boolean; size?: number }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      {expanded ? (
        <>
          <path d="M4 14h6v6" />
          <path d="M20 10h-6V4" />
          <path d="M14 10 21 3" />
          <path d="M3 21l7-7" />
        </>
      ) : (
        <>
          <path d="M15 3h6v6" />
          <path d="M9 21H3v-6" />
          <path d="M21 3l-7 7" />
          <path d="M3 21l7-7" />
        </>
      )}
    </svg>
  );
}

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
function makeRoot(fen: string): Node {
  return { id: nextId++, san: '', uci: '', fen, ply: 0, children: [], parent: null };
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

export default function Analysis() {
  const { query } = useRoute();
  const notation = useStore((s) => s.settings.notation);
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
    const target = ply < 0 ? (query.get('moves') ? 1 : 0) : ply;
    while (n.children.length && n.ply < target) n = n.children[0];
    return n;
  });
  const [, setVersion] = useState(0);
  const [orientation, setOrientation] = useState<Color>(() => (query.get('moves') ? (turnColor(root.fen) === 'white' ? 'black' : 'white') : 'white'));
  const [engineOn, setEngineOn] = useState(true);
  const [lines, setLines] = useState<EngineLine[]>([]);
  const [opening, setOpening] = useState('');
  const [importOpen, setImportOpen] = useState(false);
  const [importText, setImportText] = useState('');
  const [tutorOpen, setTutorOpen] = useState(false);
  const [hoverUci, setHoverUci] = useState<string | null>(null);
  const [preview, setPreview] = useState<PreviewState | null>(null);
  const [deskFocus, setDeskFocus] = useState<DeskFocus>(readDeskFocus);
  const setFocus = (v: DeskFocus) => {
    setDeskFocus(v);
    try {
      localStorage.setItem('atelier-desk-focus', v);
    } catch {
      // ignore storage errors
    }
  };
  const curRef = useRef(cur);
  curRef.current = cur;

  const fen = cur.fen;
  const chess = useMemo(() => new Chess(fen), [fen]);

  useEffect(() => {
    setHoverUci(null);
    if (!engineOn) {
      setLines([]);
      return;
    }
    const eng = getEngine('analysis');
    eng.stop();
    setLines([]);
    if (chess.isGameOver()) return;
    let alive = true;
    void eng.search(fen, { depth: 24, multipv: 3, onInfo: (ls) => alive && setLines(ls) }).then((r) => alive && r.lines.length && setLines(r.lines));
    return () => {
      alive = false;
      eng.stop();
    };
  }, [fen, engineOn, chess]);

  useEffect(() => {
    void identifyOpening(pathTo(cur).map((n) => n.fen)).then((o) => setOpening(o ? `${o.eco} · ${o.name}` : ''));
  }, [cur]);

  const play = useCallback((uci: string) => {
    const n = addMove(curRef.current, uci);
    if (!n) return;
    moveSound(n.san);
    setPreview(null);
    setCur(n);
    setVersion((v) => v + 1);
  }, []);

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
  }, []);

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
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'TEXTAREA' || tag === 'INPUT') return;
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
      if (e.key === 'ArrowLeft') go('prev');
      else if (e.key === 'ArrowRight') go('next');
      else if (e.key === 'ArrowUp') go('first');
      else if (e.key === 'ArrowDown') go('last');
      else if (e.key === 'f') setOrientation((o) => (o === 'white' ? 'black' : 'white'));
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [go, preview]);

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

  const doImport = () => {
    const t = importText.trim();
    if (!t) return;
    try {
      if (/^([rnbqkpRNBQKP1-8]+\/){7}/.test(t)) {
        new Chess(t);
        const r = makeRoot(t);
        setRoot(r);
        setCur(r);
      } else {
        const c = new Chess();
        c.loadPgn(t);
        const hist = c.history({ verbose: true });
        const startFen = hist.length ? hist[0].before : c.fen();
        const r = makeRoot(startFen);
        let n = r;
        for (const m of hist) n = addMove(n, moveToUci(m)) ?? n;
        setRoot(r);
        setCur(r);
      }
      setPreview(null);
      setImportOpen(false);
      setImportText('');
    } catch {
      toast({ icon: '!', title: 'Konnte nicht gelesen werden', text: 'Bitte gültiges PGN oder FEN einfügen.' });
    }
  };

  const copy = (text: string, what: string) => {
    void navigator.clipboard?.writeText(text);
    toast({ icon: '✓', title: `${what} kopiert` });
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
  const shapes: DrawShape[] = preview ? [] : [...baseShapes, ...hoverShape];

  const boardFen = preview ? preview.fens[preview.idx] : fen;
  const boardChess = useMemo(() => (preview ? new Chess(boardFen) : chess), [preview, boardFen, chess]);
  const lastMove = preview
    ? preview.lastMoves[preview.idx]
    : cur.uci
      ? [cur.uci.slice(0, 2), cur.uci.slice(2, 4)]
      : null;

  const fmt = (s: string) => formatSan(s, notation);
  const endText = chess.isCheckmate() ? 'Schachmatt' : chess.isStalemate() ? 'Patt' : chess.isDraw() ? 'Remis' : '';
  const positionLabel = cur.san ? `Nach ${fmt(cur.san)}` : 'Startstellung';

  const moveSpan = (n: Node, showNum: boolean): ReactNode => (
    <span
      key={n.id}
      className={`mv-inline ${!preview && n === cur ? 'active' : ''}`}
      onClick={() => {
        setPreview(null);
        setCur(n);
      }}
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

  const tutorLines = useMemo(
    () =>
      lines.map((l) => ({
        uci: l.pv.slice(0, 8),
        san: uciLineToSan(fen, l.pv, 8),
        scoreText: formatEval(l),
        cp: l.cp,
        mate: l.mate,
      })),
    [lines, fen],
  );

  return (
    <div className="page-studio">
      <div className="desk" data-focus={deskFocus}>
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
            onToggleFocus={() => setFocus(deskFocus === 'chat' ? 'balanced' : 'chat')}
            hasMove={cur.ply > 0}
            positionLabel={positionLabel}
            onPreviewLine={(uci, label) => startPreview(uci, label || 'Tutor-Variante')}
          />
        </div>

        <div className="desk-stage">
          <div className="desk-stage-inner">
            {preview && (
              <div className="return-line">
                <div className="row" style={{ gap: 8, minWidth: 0 }}>
                  <span className="small" style={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    Variante am Brett: {preview.label}
                  </span>
                  <span className="tiny muted" style={{ fontVariantNumeric: 'tabular-nums', flexShrink: 0 }}>
                    {preview.idx}/{preview.fens.length - 1}
                    {preview.sans[preview.idx] ? ` · ${preview.sans[preview.idx]}` : ''}
                  </span>
                </div>
                <div className="row" style={{ gap: 4, flexShrink: 0 }}>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    disabled={preview.idx <= 0}
                    onClick={() => setPreview((p) => (p ? { ...p, idx: Math.max(0, p.idx - 1) } : null))}
                    aria-label="Vorheriger Variantenzug"
                  >
                    <Icon name="left" size={14} />
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    disabled={preview.idx >= preview.fens.length - 1}
                    onClick={() => setPreview((p) => (p ? { ...p, idx: Math.min(p.fens.length - 1, p.idx + 1) } : null))}
                    aria-label="Nächster Variantenzug"
                  >
                    <Icon name="right" size={14} />
                  </button>
                  <button type="button" className="btn btn-sm" onClick={() => setPreview(null)}>
                    Zurück zur Stellung (Esc)
                  </button>
                </div>
              </div>
            )}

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
        </div>

        <div className="desk-moves">
          <div className="side-heading">
            <div className="col" style={{ gap: 2, minWidth: 0 }}>
              <h3 style={{ fontSize: 15, margin: 0 }}>Analysebrett</h3>
              {opening && (
                <span className="tiny muted" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {opening}
                </span>
              )}
            </div>
            <div className="row" style={{ gap: 8, flexShrink: 0 }}>
              <span className="tiny muted">Stockfish 19</span>
              <Toggle on={engineOn} onChange={setEngineOn} />
              <button
                type="button"
                className={`btn btn-ghost btn-icon btn-sm ${deskFocus === 'moves' ? 'on' : ''}`}
                onClick={() => setFocus(deskFocus === 'moves' ? 'balanced' : 'moves')}
                title={deskFocus === 'moves' ? 'Standardansicht' : 'Analysebereich vergrößern'}
                aria-label={deskFocus === 'moves' ? 'Analysebereich verkleinern' : 'Analysebereich vergrößern'}
                aria-pressed={deskFocus === 'moves'}
              >
                <FocusSvg expanded={deskFocus === 'moves'} size={14} />
              </button>
            </div>
          </div>

          {engineOn && (
            <div style={{ padding: '8px 12px', borderBottom: '1px solid var(--line)' }}>
              {endText ? (
                <div className="small muted">{endText}</div>
              ) : (
                <>
                  <div className="spread tiny dim" style={{ marginBottom: 6 }}>
                    <span style={{ fontVariantNumeric: 'tabular-nums' }}>Tiefe {best?.depth ?? 0}</span>
                    {!lines.length && <span className="spinner" style={{ width: 12, height: 12 }} />}
                  </div>
                  <div className="engine-lines">
                    {lines.map((l) => (
                      <div
                        key={l.multipv}
                        className="engine-line"
                        tabIndex={0}
                        onClick={() => l.pv[0] && play(l.pv[0])}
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
                        <span className="score" style={{ color: (l.mate ?? l.cp ?? 0) >= 0 ? 'var(--text)' : 'var(--text-2)', fontVariantNumeric: 'tabular-nums' }}>
                          {formatEval(l)}
                        </span>
                        <span className="pv">
                          {uciLineToSan(fen, l.pv, 10)
                            .map((s, i) => {
                              const ply = cur.ply + i + 1;
                              return (ply % 2 === 1 || i === 0 ? `${Math.ceil(ply / 2)}${ply % 2 === 1 ? '.' : '…'}` : '') + fmt(s);
                            })
                            .join(' ')}
                        </span>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}

          <div className="fill" style={{ padding: 8, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
            <div className="moves tall" style={{ padding: 8, lineHeight: 1.9, flex: 1, minHeight: 0 }}>
              {root.children.length ? renderLine(root, true) : <span className="small dim">Ziehe auf dem Brett, um eine Analyse zu beginnen. Varianten werden automatisch angelegt.</span>}
            </div>
          </div>

          <Drawer title="Werkzeuge">
            <div className="grid grid-2" style={{ gap: 8 }} onClick={drawer.close}>
              <button className="btn" onClick={() => setOrientation((o) => (o === 'white' ? 'black' : 'white'))}>
                <Icon name="flip" /> Drehen
              </button>
              <button className="btn" onClick={() => setImportOpen(true)}>
                <Icon name="upload" /> PGN / FEN
              </button>
              <button className="btn" onClick={() => copy(buildPgn(mainlineSans(root), {}, root.fen), 'PGN')}>
                <Icon name="copy" /> PGN kopieren
              </button>
              <button className="btn" onClick={() => copy(fen, 'FEN')}>
                <Icon name="copy" /> FEN kopieren
              </button>
              <button className="btn" disabled={chess.isGameOver()} onClick={() => navigate(`/play/coach?fen=${encodeURIComponent(fen)}&color=${turnColor(fen)}&assist=1&tc=none`)}>
                <Icon name="bot" /> Gegen Bot ausspielen
              </button>
              <button
                className="btn"
                onClick={() => {
                  const r = makeRoot(START_FEN);
                  setPreview(null);
                  setRoot(r);
                  setCur(r);
                }}
              >
                <Icon name="refresh" /> Neues Brett
              </button>
            </div>
            <div className="tiny dim only-desktop">
              Tastatur: <span className="kbd">←</span> <span className="kbd">→</span> navigieren, <span className="kbd">F</span> Brett drehen. Rechtsklick auf einen Zug löscht ihn.
            </div>
          </Drawer>

          <div className="board-controls">
            <button className="btn only-narrow" onClick={() => setTutorOpen(true)}>
              <Icon name="bulb" /> KI-Tutor
            </button>
            <button className="btn" onClick={() => go('first')} aria-label="Zum Anfang"><Icon name="first" /></button>
            <button className="btn" onClick={() => go('prev')} aria-label="Zug zurück"><Icon name="left" /></button>
            <button className="btn" onClick={() => go('next')} aria-label="Zug vor"><Icon name="right" /></button>
            <button className="btn" onClick={() => go('last')} aria-label="Zum Ende"><Icon name="last" /></button>
          </div>
        </div>
      </div>

      {importOpen && (
        <Modal onClose={() => setImportOpen(false)} width={560}>
          <h2>PGN oder FEN laden</h2>
          <p className="small muted" style={{ margin: '6px 0 12px' }}>
            Füge eine Partie (PGN) oder eine Stellung (FEN) ein – zum Beispiel aus Lichess oder chess.com.
          </p>
          <textarea className="input" rows={8} value={importText} onChange={(e) => setImportText(e.target.value)} placeholder="1. e4 e5 2. Nf3 Nc6 …  oder  rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1" autoFocus />
          <div className="row" style={{ justifyContent: 'flex-end', marginTop: 12 }}>
            <button className="btn" onClick={() => setImportOpen(false)}>
              Abbrechen
            </button>
            <button className="btn btn-primary" onClick={doImport}>
              Laden
            </button>
          </div>
        </Modal>
      )}
      <TutorDrawer
        mode="drawer"
        open={tutorOpen}
        onClose={() => setTutorOpen(false)}
        fen={fen}
        lines={tutorLines}
        opening={opening || undefined}
        sessionKey="analysis"
        hasMove={cur.ply > 0}
        positionLabel={positionLabel}
        onPreviewLine={(uci, label) => {
          setTutorOpen(false);
          startPreview(uci, label || 'Tutor-Variante');
        }}
      />
    </div>
  );
}
