import { useEffect, useMemo, useState } from 'react';
import { Chess } from 'chess.js';
import { Button, Dialog, Icon, IconButton, Page, PageHeader, Seg, back, navigate, toast } from '../design/react/index.ts';
import Board from '../components/Board';
import { findCourse, identifyOpening } from '../lib/openings';
import { parseCoursePgn } from '../lib/coursePgn';
import { useStore } from '../lib/store';
import { useBoardLayout } from '../lib/useBoardLayout';
import { formatSan, START_FEN } from '../lib/chess';
import { moveSound } from '../lib/sound';
import type { Course, CourseLine } from '../lib/types';

interface DraftMove {
  san: string;
  comment: string;
}

function toPgn(moves: DraftMove[]): string {
  return moves.map((m) => (m.comment.trim() ? `${m.san} {${m.comment.replace(/[{}]/g, '').trim()}}` : m.san)).join(' ');
}

function fromPgn(pgn: string): DraftMove[] {
  return parseCoursePgn(pgn).moves.map((m) => ({ san: m.san, comment: m.comment ?? '' }));
}

const COLORS = ['#81c35a', '#4ea1f3', '#f4b740', '#ef5b57', '#a984f5', '#26c2a3', '#f2973c'];
const EMOJIS = ['📘', '⚡', '🛡️', '🔥', '🎯', '🌟', '🐉', '🏰'];

export default function RepertoireEditor({ id }: { id: string }) {
  const existing = id !== 'new' ? findCourse(id) : undefined;
  const notation = useStore((s) => s.settings.notation);
  const { panelCollapsed, togglePanel } = useBoardLayout();
  const [name, setName] = useState(existing?.name ?? '');
  const [side, setSide] = useState<'white' | 'black'>(existing?.side ?? 'white');
  const [desc, setDesc] = useState(existing?.description ?? '');
  const [emoji, setEmoji] = useState(existing?.emoji ?? EMOJIS[0]);
  const [lines, setLines] = useState<CourseLine[]>(existing?.lines ?? []);
  const [editing, setEditing] = useState<number | null>(existing ? null : -1);
  const [lineName, setLineName] = useState('');
  const [moves, setMoves] = useState<DraftMove[]>([]);
  const [opening, setOpening] = useState('');
  const [pgnText, setPgnText] = useState('');
  const [sheetOpen, setSheetOpen] = useState(false);

  const fens = useMemo(() => {
    const c = new Chess();
    return [START_FEN, ...moves.map((m) => (c.move(m.san), c.fen()))];
  }, [moves]);
  const fen = fens[fens.length - 1];
  const lastMove = useMemo(() => {
    if (!moves.length) return null;
    const c = new Chess(fens[fens.length - 2]);
    const m = c.move(moves[moves.length - 1].san);
    return [m.from, m.to];
  }, [moves, fens]);

  useEffect(() => {
    void identifyOpening(fens).then((o) => setOpening(o?.name ?? ''));
  }, [fens]);

  const startLine = (idx: number) => {
    setEditing(idx);
    if (idx >= 0) {
      setLineName(lines[idx].name);
      setMoves(fromPgn(lines[idx].pgn));
    } else {
      setLineName('');
      setMoves([]);
    }
    setSheetOpen(false);
  };

  const onMove = (from: string, to: string, promotion?: string) => {
    const c = new Chess(fen);
    try {
      const m = c.move({ from, to, promotion });
      moveSound(m.san);
      setMoves((ms) => [...ms, { san: m.san, comment: '' }]);
    } catch {
      /* illegal */
    }
  };

  const importPgn = () => {
    try {
      const c = new Chess();
      c.loadPgn(pgnText);
      setMoves(c.history().map((san) => ({ san, comment: '' })));
      setPgnText('');
    } catch {
      toast({ icon: 'alert', tone: 'danger', title: 'Züge nicht erkannt', text: 'Beispiel: 1. e4 e5 2. Nf3 Nc6' });
    }
  };

  const saveLine = () => {
    if (!moves.length) return;
    const line: CourseLine = { id: editing !== null && editing >= 0 ? lines[editing].id : `l${Date.now()}`, name: lineName.trim() || opening || `Linie ${lines.length + 1}`, pgn: toPgn(moves) };
    setLines((ls) => (editing !== null && editing >= 0 ? ls.map((l, i) => (i === editing ? line : l)) : [...ls, line]));
    setEditing(null);
    setMoves([]);
  };

  const saveCourse = () => {
    if (!name.trim() || !lines.length) {
      toast({ icon: 'info', title: 'Fast fertig', text: 'Gib einen Namen ein und füge mindestens eine Linie hinzu.' });
      setSheetOpen(true);
      return;
    }
    const course: Course = {
      id: existing?.id ?? `custom-${Date.now()}`,
      name: name.trim(),
      side,
      level: 2,
      eco: '–',
      emoji,
      color: existing?.color ?? COLORS[Math.floor(Math.random() * COLORS.length)],
      tagline: desc.trim().slice(0, 90) || `Eigenes Repertoire mit ${lines.length} Linien`,
      description: desc.trim() || 'Mein eigenes Repertoire.',
      ideas: [],
      lines,
      custom: true,
    };
    useStore.getState().saveCourse(course);
    toast({ icon: 'checkCircle', title: 'Repertoire gespeichert' });
    navigate(`/openings/${course.id}`);
  };

  const last = moves[moves.length - 1];
  const backPath = existing ? `/openings/${existing.id}` : '/openings';

  const editorForm = (
    <div className="col gap-12">
      <div className="card stack">
        <div className="cluster">
          <select className="select sa-emoji-select" value={emoji} onChange={(e) => setEmoji(e.target.value)} aria-label="Symbol">
            {EMOJIS.map((e) => (
              <option key={e}>{e}</option>
            ))}
          </select>
          <input className="input grow" placeholder="Name, z. B. „Mein Sizilianisch“" value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="spread">
          <span className="text-sm muted">Ich spiele</span>
          <Seg label="Farbe" value={side} options={[{ value: 'white', label: '♔ Weiß' }, { value: 'black', label: '♚ Schwarz' }]} onChange={setSide} />
        </div>
        <textarea className="textarea" rows={2} placeholder="Beschreibung (optional)" value={desc} onChange={(e) => setDesc(e.target.value)} />
      </div>

      {editing === null ? (
        <div className="card stack">
          <div className="card-head">
            <span className="card-title">Linien ({lines.length})</span>
            <Button size="sm" icon="plus" onClick={() => startLine(-1)}>
              Linie
            </Button>
          </div>
          <div className="list is-boxed">
            {lines.map((l, idx) => (
              <div key={l.id} className="list-row sa-clickable" onClick={() => startLine(idx)}>
                <span className="list-body">
                  <span className="list-title">{l.name}</span>
                  <span className="list-meta">{parseCoursePgn(l.pgn).moves.length} Halbzüge</span>
                </span>
                <span className="list-trail">
                  <IconButton
                    icon="trash"
                    size="sm"
                    label="Linie entfernen"
                    onClick={(e) => {
                      e.stopPropagation();
                      setLines((ls) => ls.filter((_, k) => k !== idx));
                    }}
                  />
                </span>
              </div>
            ))}
            {!lines.length && <div className="text-sm muted sa-setting-pad">Noch keine Linien. Füge die erste hinzu.</div>}
          </div>
        </div>
      ) : (
        <div className="card stack">
          <div className="spread">
            <h3>{editing >= 0 ? 'Linie bearbeiten' : 'Neue Linie'}</h3>
            {opening ? <span className="text-xs muted">{opening}</span> : null}
          </div>
          <input className="input" placeholder={opening || 'Name der Linie'} value={lineName} onChange={(e) => setLineName(e.target.value)} />
          <div className="text-sm muted">Spiele die Züge beider Seiten auf dem Brett.</div>
          <div className="moves sa-editor-moves">
            <div className="cluster">
              {moves.map((m, idx) => (
                <span key={idx} className="mv-inline" title={m.comment}>
                  {idx % 2 === 0 && <span className="muted">{idx / 2 + 1}.</span>}
                  {formatSan(m.san, notation)}
                </span>
              ))}
              {!moves.length && <span className="text-sm muted">–</span>}
            </div>
          </div>
          {last && (
            <textarea
              className="textarea"
              rows={2}
              placeholder={`Erklärung zu ${formatSan(last.san, notation)} (optional)`}
              value={last.comment}
              onChange={(e) => setMoves((ms) => ms.map((m, idx) => (idx === ms.length - 1 ? { ...m, comment: e.target.value } : m)))}
            />
          )}
          {!moves.length && (
            <div className="cluster">
              <input className="input grow" placeholder="…oder Züge einfügen: 1. e4 c5 2. Nf3" value={pgnText} onChange={(e) => setPgnText(e.target.value)} />
              <Button size="sm" onClick={importPgn}>
                Übernehmen
              </Button>
            </div>
          )}
          <div className="btn-row">
            <Button size="sm" icon="undo" onClick={() => setMoves((ms) => ms.slice(0, -1))} disabled={!moves.length}>
              Zurück
            </Button>
            <Button variant="ghost" size="sm" onClick={() => { setEditing(null); setMoves([]); }}>
              Abbrechen
            </Button>
            <Button variant="primary" size="sm" icon="check" className="grow" onClick={saveLine} disabled={!moves.length}>
              Linie übernehmen
            </Button>
          </div>
        </div>
      )}

      <Button variant="primary" size="lg" block icon="check" onClick={saveCourse} disabled={editing !== null}>
        Repertoire speichern
      </Button>
    </div>
  );

  return (
    <Page width="wide" className="sa-board-page">
      <header className="sa-mobile-topbar">
        <IconButton icon="left" size="sm" label="Zurück" onClick={() => back(backPath)} />
        <div className="sa-mobile-top-main">
          <span className="sa-mobile-top-title">{name || (existing ? 'Repertoire' : 'Neues Repertoire')}</span>
          <span className="badge sa-tnum">{lines.length}</span>
        </div>
        <div className="sa-mobile-top-actions">
          <IconButton icon="edit" size="sm" label="Linien und Details" onClick={() => setSheetOpen(true)} />
        </div>
      </header>

      <PageHeader
        title={existing ? 'Repertoire bearbeiten' : 'Neues Repertoire'}
        back={backPath}
        actions={
          <IconButton
            icon="panelRight"
            size="sm"
            label={panelCollapsed ? 'Editor-Leiste einblenden' : 'Editor-Leiste einklappen'}
            active={!panelCollapsed}
            onClick={togglePanel}
          />
        }
      />

      <div className="board-layout" data-panel-collapsed={panelCollapsed ? '' : undefined}>
        <div className="board-col">
          {opening && (
            <div className="only-mobile sa-inline-bar">
              <span className="sa-ellipsis muted">{opening}</span>
              <span className="tiny sa-tnum">{moves.length} Züge</span>
            </div>
          )}

          <div className="sa-board-fit">
            <div className="board-row">
              <div className="board-size no-eval">
                <Board fen={fen} orientation={side} movable={editing !== null ? 'both' : null} lastMove={lastMove} onMove={onMove} />
              </div>
            </div>
          </div>
        </div>

        <div className="side-panel">{editorForm}</div>
      </div>

      <div className="sa-mobile-dock" role="toolbar" aria-label="Repertoire-Editor-Steuerung">
        <div className="sa-dock-group">
          {editing !== null && (
            <button type="button" className="sa-dock-btn" onClick={() => setMoves((ms) => ms.slice(0, -1))} disabled={!moves.length} aria-label="Zug zurück">
              <Icon name="undo" size={20} />
              <span className="sa-dock-label">Zurück</span>
            </button>
          )}
          <button type="button" className="sa-dock-btn" onClick={() => setSheetOpen(true)} aria-label="Details und Linien">
            <Icon name="list" size={20} />
            <span className="sa-dock-label">Linien</span>
          </button>
        </div>
        {editing !== null ? (
          <button type="button" className="sa-dock-btn is-primary" onClick={saveLine} disabled={!moves.length} aria-label="Linie übernehmen">
            <Icon name="check" size={18} />
            <span>Übernehmen</span>
          </button>
        ) : (
          <button type="button" className="sa-dock-btn is-primary" onClick={saveCourse} aria-label="Repertoire speichern">
            <Icon name="check" size={18} />
            <span>Speichern</span>
          </button>
        )}
      </div>

      <Dialog open={sheetOpen} onClose={() => setSheetOpen(false)} title="Repertoire & Linien">
        {editorForm}
      </Dialog>
    </Page>
  );
}
