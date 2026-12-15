import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Chess, type Move } from 'chess.js';
import type { Key } from '@lichess-org/chessground/types';
import Board, { type DrawShape } from '../components/Board';
import TutorDrawer from '../components/TutorDrawer';
import { EvalBar } from '../components/ui';
import { Button, Dialog, Icon, IconButton, Spinner, Switch, back, navigate, toast, useRoute } from '../design/react/index.ts';
import { formatEval, getEngine, type EngineLine } from '../lib/engine';
import { identifyOpening } from '../lib/openings';
import { useStore } from '../lib/store';
import { buildPgn, formatSan, moveToUci, parseUci, playUci, START_FEN, turnColor, uciLineToSan, type Color } from '../lib/chess';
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
  const [movesSheetOpen, setMovesSheetOpen] = useState(false);
  const [toolsSheetOpen, setToolsSheetOpen] = useState(false);
  const [hoverUci, setHoverUci] = useState<string | null>(null);
  const [preview, setPreview] = useState<PreviewState | null>(null);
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
      toast({ icon: 'alert', tone: 'danger', title: 'Konnte nicht gelesen werden', text: 'Bitte gültiges PGN oder FEN einfügen.' });
    }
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

  const moveSpan = (n: Node, showNum: boolean, closeSheet = false): ReactNode => (
    <span
      key={n.id}
      className={`mv-inline ${!preview && n === cur ? 'active' : ''}`}
      onClick={() => {
        setPreview(null);
        setCur(n);
        if (closeSheet) setMovesSheetOpen(false);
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

  const renderLine = (start: Node, first: boolean, closeSheet = false): ReactNode[] => {
    const out: ReactNode[] = [];
    let p = start;
    let needNum = first;
    while (p.children.length) {
      const main = p.children[0];
      out.push(moveSpan(main, needNum, closeSheet));
      needNum = false;
      if (p.children.length > 1) {
        for (const alt of p.children.slice(1)) {
          out.push(
            <div key={`v${alt.id}`} className="variation">
              {moveSpan(alt, true, closeSheet)}
              {renderLine(alt, false, closeSheet)}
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

  const renderEngineLines = (closeSheet = false) =>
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
            {lines.map((l) => (
              <div
                key={l.multipv}
                className="engine-line"
                tabIndex={0}
                onClick={() => {
                  if (l.pv[0]) play(l.pv[0]);
                  if (closeSheet) setMovesSheetOpen(false);
                }}
                onMouseEnter={() => setHoverUci(l.pv[0] ?? null)}
                onMouseLeave={() => setHoverUci((curHover) => (curHover === l.pv[0] ? null : curHover))}
                onFocus={() => setHoverUci(l.pv[0] ?? null)}
                onBlur={() => setHoverUci((curHover) => (curHover === l.pv[0] ? null : curHover))}
                onKeyDown={(e) => {
                  if ((e.key === 'Enter' || e.key === ' ') && l.pv[0]) {
                    e.preventDefault();
                    play(l.pv[0]);
                    if (closeSheet) setMovesSheetOpen(false);
                  }
                }}
              >
                <span className={`score sa-tnum ${(l.mate ?? l.cp ?? 0) >= 0 ? 'sa-text-main' : 'muted'}`}>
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
      )
    ) : null;

  const toolsButtons = (closeAfter = false) => (
    <div className="grid grid-2 gap-8" onClick={closeAfter ? () => setToolsSheetOpen(false) : undefined}>
      <Button onClick={() => setOrientation((o) => (o === 'white' ? 'black' : 'white'))}>
        <Icon name="flip" /> Drehen
      </Button>
      <Button onClick={() => setImportOpen(true)}>
        <Icon name="upload" /> PGN / FEN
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
          setRoot(r);
          setCur(r);
        }}
      >
        <Icon name="refresh" /> Neues Brett
      </Button>
    </div>
  );

  const bestPreviewSan = useMemo(() => {
    if (!best?.pv.length) return '';
    return uciLineToSan(fen, best.pv, 5)
      .map((s, i) => {
        const ply = cur.ply + i + 1;
        return (ply % 2 === 1 || i === 0 ? `${Math.ceil(ply / 2)}${ply % 2 === 1 ? '.' : '…'}` : '') + formatSan(s, notation);
      })
      .join(' ');
  }, [best, fen, cur.ply, notation]);

  return (
    <div className="page-studio">
      {/* Kompakte einzeilige Kopfzeile für Handy & Hochformat-iPad (< 1024 px) */}
      <header className="sa-mobile-topbar">
        <IconButton icon="left" size="sm" label="Zurück" onClick={() => back('/mehr')} />
        <div className="sa-mobile-top-main">
          <span className="sa-mobile-top-title">Analyse</span>
          {engineOn && best && <span className="badge sa-tnum">{formatEval(best)}</span>}
          {opening && <span className="tiny muted sa-ellipsis">· {opening}</span>}
        </div>
        <div className="sa-mobile-top-actions">
          <IconButton icon="list" size="sm" label="Züge und Varianten" onClick={() => setMovesSheetOpen(true)} />
          <IconButton icon="settings" size="sm" label="Werkzeuge" onClick={() => setToolsSheetOpen(true)} />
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
            hasMove={cur.ply > 0}
            positionLabel={positionLabel}
            onPreviewLine={(uci, label) => startPreview(uci, label || 'Tutor-Variante')}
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
                className="only-mobile sa-inline-bar"
                onClick={() => (best?.pv[0] ? play(best.pv[0]) : setMovesSheetOpen(true))}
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

            {panelCollapsed && (
              <div className="sa-stage-quickbar">
                <IconButton icon="first" size="sm" label="Zum Anfang" onClick={() => go('first')} />
                <IconButton icon="left" size="sm" label="Zug zurück" onClick={() => go('prev')} />
                <IconButton icon="right" size="sm" label="Zug vor" onClick={() => go('next')} />
                <IconButton icon="last" size="sm" label="Zum Ende" onClick={() => go('last')} />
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

          {engineOn && <div className="sa-desk-section">{renderEngineLines(false)}</div>}

          <div className="fill sa-moves-wrap">
            <div className="moves tall sa-moves-inline">
              {root.children.length ? renderLine(root, true) : <span className="small dim">Ziehe auf dem Brett, um eine Analyse zu beginnen. Varianten werden automatisch angelegt.</span>}
            </div>
          </div>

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
            <Button onClick={() => go('first')} aria-label="Zum Anfang"><Icon name="first" /></Button>
            <Button onClick={() => go('prev')} aria-label="Zug zurück"><Icon name="left" /></Button>
            <Button onClick={() => go('next')} aria-label="Zug vor"><Icon name="right" /></Button>
            <Button onClick={() => go('last')} aria-label="Zum Ende"><Icon name="last" /></Button>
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
          <button type="button" className="sa-dock-btn is-ghost" onClick={() => go('first')} aria-label="Zum Anfang">
            <Icon name="first" size={20} />
          </button>
          <button type="button" className="sa-dock-btn is-ghost" onClick={() => go('prev')} aria-label="Zug zurück">
            <Icon name="left" size={20} />
          </button>
          <button type="button" className="sa-dock-btn is-ghost" onClick={() => go('next')} aria-label="Zug vor">
            <Icon name="right" size={20} />
          </button>
          <button type="button" className="sa-dock-btn is-ghost" onClick={() => go('last')} aria-label="Zum Ende">
            <Icon name="last" size={20} />
          </button>
        </div>
      </div>

      {/* Zusatzfenster für Züge & Engine-Varianten (Handy/Tablet) */}
      <Dialog open={movesSheetOpen} onClose={() => setMovesSheetOpen(false)} title="Züge & Stockfish">
        <div className="col gap-12">
          <div className="spread">
            <span className="small muted">Stockfish 19</span>
            <Switch checked={engineOn} onChange={setEngineOn} label="Stockfish 19" />
          </div>
          {engineOn && <div>{renderEngineLines(true)}</div>}
          <div className="moves sa-moves-inline">
            {root.children.length ? renderLine(root, true, true) : <span className="small dim">Noch keine Züge.</span>}
          </div>
        </div>
      </Dialog>

      {/* Zusatzfenster für Werkzeuge (Handy/Tablet) */}
      <Dialog open={toolsSheetOpen} onClose={() => setToolsSheetOpen(false)} title="Werkzeuge">
        {toolsButtons(true)}
      </Dialog>

      <Dialog
        open={importOpen}
        onClose={() => setImportOpen(false)}
        title="PGN oder FEN laden"
        width={560}
        actions={
          <>
            <Button onClick={() => setImportOpen(false)}>Abbrechen</Button>
            <Button variant="primary" onClick={doImport}>
              Laden
            </Button>
          </>
        }
      >
        <p className="small muted sa-mb-12">
          Füge eine Partie (PGN) oder eine Stellung (FEN) ein – zum Beispiel aus Lichess oder chess.com.
        </p>
        <textarea
          className="input"
          rows={8}
          value={importText}
          onChange={(e) => setImportText(e.target.value)}
          placeholder="1. e4 e5 2. Nf3 Nc6 …  oder  rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1"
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
