import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Chess } from 'chess.js';
import type { Key } from '@lichess-org/chessground/types';
import Board, { type DrawShape } from '../components/Board';
import Icon from '../components/Icon';
import Drawer from '../components/Drawer';
import TutorDrawer from '../components/TutorDrawer';
import { drawer } from '../lib/drawer';
import { EvalBar, Modal, Seg, Toggle, toast } from '../components/ui';
import { formatEval, getEngine, type EngineLine } from '../lib/engine';
import { identifyOpening } from '../lib/openings';
import { useStore } from '../lib/store';
import { navigate, useRoute } from '../lib/router';
import { buildPgn, formatSan, moveToUci, playUci, START_FEN, turnColor, uciLineToSan, type Color } from '../lib/chess';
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

interface Node {
  id: number;
  san: string;
  uci: string;
  fen: string;
  ply: number;
  children: Node[];
  parent: Node | null;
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
    setCur(n);
    setVersion((v) => v + 1);
  }, []);

  const onMove = (from: string, to: string, promotion?: string) => play(from + to + (promotion ?? ''));

  const go = useCallback((dir: 'prev' | 'next' | 'first' | 'last') => {
    const c = curRef.current;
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

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).tagName === 'TEXTAREA' || (e.target as HTMLElement).tagName === 'INPUT') return;
      if (e.key === 'ArrowLeft') go('prev');
      else if (e.key === 'ArrowRight') go('next');
      else if (e.key === 'ArrowUp') go('first');
      else if (e.key === 'ArrowDown') go('last');
      else if (e.key === 'f') setOrientation((o) => (o === 'white' ? 'black' : 'white'));
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [go]);

  const deleteFrom = (n: Node) => {
    if (!n.parent) return;
    n.parent.children = n.parent.children.filter((c) => c !== n);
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
      setImportOpen(false);
      setImportText('');
    } catch {
      toast({ icon: '⚠️', title: 'Konnte nicht gelesen werden', text: 'Bitte gültiges PGN oder FEN einfügen.' });
    }
  };

  const copy = (text: string, what: string) => {
    void navigator.clipboard?.writeText(text);
    toast({ icon: '📋', title: `${what} kopiert` });
  };

  const best = lines[0];
  const shapes: DrawShape[] = lines.slice(0, 2).flatMap((l, i) =>
    l.pv[0] ? [{ orig: l.pv[0].slice(0, 2) as Key, dest: l.pv[0].slice(2, 4) as Key, brush: i === 0 ? 'paleBlue' : 'paleGrey' }] : [],
  );
  const lastMove = cur.uci ? [cur.uci.slice(0, 2), cur.uci.slice(2, 4)] : null;
  const fmt = (s: string) => formatSan(s, notation);
  const endText = chess.isCheckmate() ? 'Schachmatt' : chess.isStalemate() ? 'Patt' : chess.isDraw() ? 'Remis' : '';

  const moveSpan = (n: Node, showNum: boolean): ReactNode => (
    <span key={n.id} className={`mv-inline ${n === cur ? 'active' : ''}`} onClick={() => setCur(n)} onContextMenu={(e) => { e.preventDefault(); deleteFrom(n); }} title="Rechtsklick: Zug löschen">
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
            onPreviewLine={(uci) => uci[0] && play(uci[0])}
          />
        </div>

        <div className="desk-stage">
          <div className="desk-stage-inner">
            <div className="desk-stage-bar">
              <div className="row" style={{ gap: 8, minWidth: 0 }}>
                <span className="tiny muted" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {opening || 'Analysebrett'}
                </span>
              </div>
              <Seg<DeskFocus>
                value={deskFocus}
                options={[
                  { v: 'balanced', l: 'Ausgewogen' },
                  { v: 'chat', l: 'Tutor' },
                  { v: 'moves', l: 'Züge' },
                ]}
                onChange={setFocus}
              />
            </div>

            <div className="board-row">
              {engineOn && <EvalBar line={best ?? (chess.isCheckmate() ? { mate: 0 } : undefined)} orientation={orientation} />}
              <div className={`board-size ${engineOn ? '' : 'no-eval'}`}>
                <Board onNavigate={(d) => go(d)} fen={fen} orientation={orientation} movable="both" lastMove={lastMove} check={chess.inCheck()} onMove={onMove} shapes={engineOn ? shapes : []} />
              </div>
            </div>
          </div>
        </div>

        <div className="desk-moves">
          <div className="card">
            <div className="spread">
              <h3>Analysebrett</h3>
              <div className="row" style={{ gap: 8 }}>
                <span className="small muted">Stockfish 19</span>
                <Toggle on={engineOn} onChange={setEngineOn} />
              </div>
            </div>
            {opening && <div className="tiny dim" style={{ marginTop: 6 }}>📖 {opening}</div>}
            {engineOn && (
              <div style={{ marginTop: 10 }}>
                {endText ? (
                  <div className="small muted">{endText}</div>
                ) : (
                  <>
                    <div className="spread tiny dim" style={{ marginBottom: 4 }}>
                      <span>Tiefe {best?.depth ?? 0}</span>
                      {!lines.length && <span className="spinner" style={{ width: 12, height: 12 }} />}
                    </div>
                    <div className="engine-lines">
                      {lines.map((l) => (
                        <div key={l.multipv} className="engine-line" onClick={() => l.pv[0] && play(l.pv[0])}>
                          <span className="score" style={{ color: (l.mate ?? l.cp ?? 0) >= 0 ? 'var(--text)' : 'var(--text-2)' }}>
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
          </div>

          <div className="card fill" style={{ padding: 8 }}>
            <div className="moves tall" style={{ padding: 8, lineHeight: 1.9 }}>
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
        onPreviewLine={(uci) => uci[0] && play(uci[0])}
      />
    </div>
  );
}
