import { useEffect, useMemo, useState } from 'react';
import { Chess } from 'chess.js';
import Board from '../components/Board';
import Icon from '../components/Icon';
import { Seg, toast } from '../components/ui';
import { findCourse, identifyOpening } from '../lib/openings';
import { parseCoursePgn } from '../lib/coursePgn';
import { useStore } from '../lib/store';
import { navigate } from '../lib/router';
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
      toast({ icon: '⚠️', title: 'Züge nicht erkannt', text: 'Beispiel: 1. e4 e5 2. Nf3 Nc6' });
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
      toast({ icon: '✍️', title: 'Fast fertig', text: 'Gib einen Namen ein und füge mindestens eine Linie hinzu.' });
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
    toast({ icon: '✅', title: 'Repertoire gespeichert' });
    navigate(`/openings/${course.id}`);
  };

  const last = moves[moves.length - 1];

  return (
    <div className="page page-wide">
      <div className="board-layout">
        <div className="board-col">
          <div className="board-size no-eval">
            <Board fen={fen} orientation={side} movable={editing !== null ? 'both' : null} lastMove={lastMove} onMove={onMove} />
          </div>
        </div>
        <div className="side-panel">
          <div className="card col">
            <div className="spread">
              <h2>{existing ? 'Repertoire bearbeiten' : 'Neues Repertoire'}</h2>
              <button className="btn btn-ghost btn-sm" onClick={() => navigate(existing ? `/openings/${existing.id}` : '/openings')}>
                <Icon name="x" />
              </button>
            </div>
            <div className="row">
              <select className="input" style={{ width: 70, fontSize: 18, padding: '6px' }} value={emoji} onChange={(e) => setEmoji(e.target.value)}>
                {EMOJIS.map((e) => (
                  <option key={e}>{e}</option>
                ))}
              </select>
              <input className="input" placeholder="Name, z. B. „Mein Sizilianisch“" value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <div className="spread">
              <span className="small muted">Ich spiele</span>
              <Seg value={side} options={[{ v: 'white', l: '♔ Weiß' }, { v: 'black', l: '♚ Schwarz' }]} onChange={setSide} />
            </div>
            <textarea className="input" style={{ fontFamily: 'inherit', minHeight: 54 }} placeholder="Beschreibung (optional)" value={desc} onChange={(e) => setDesc(e.target.value)} />
          </div>

          {editing === null ? (
            <div className="card">
              <div className="spread" style={{ marginBottom: 8 }}>
                <h3>Linien ({lines.length})</h3>
                <button className="btn btn-sm" onClick={() => startLine(-1)}>
                  <Icon name="plus" /> Linie
                </button>
              </div>
              <div className="col" style={{ gap: 6 }}>
                {lines.map((l, i) => (
                  <div key={l.id} className="line-item" style={{ padding: '8px 10px' }} onClick={() => startLine(i)}>
                    <div className="grow">
                      <div className="small" style={{ fontWeight: 650 }}>
                        {l.name}
                      </div>
                      <div className="tiny dim">{parseCoursePgn(l.pgn).moves.length} Halbzüge</div>
                    </div>
                    <button
                      className="btn btn-ghost btn-sm btn-icon"
                      onClick={(e) => {
                        e.stopPropagation();
                        setLines((ls) => ls.filter((_, k) => k !== i));
                      }}
                    >
                      <Icon name="trash" />
                    </button>
                  </div>
                ))}
                {!lines.length && <div className="small dim">Noch keine Linien. Füge die erste hinzu.</div>}
              </div>
            </div>
          ) : (
            <div className="card col">
              <div className="spread">
                <h3>{editing >= 0 ? 'Linie bearbeiten' : 'Neue Linie'}</h3>
                {opening && <span className="tiny dim">📖 {opening}</span>}
              </div>
              <input className="input" placeholder={opening || 'Name der Linie'} value={lineName} onChange={(e) => setLineName(e.target.value)} />
              <div className="small muted">Spiele die Züge beider Seiten auf dem Brett.</div>
              <div className="moves" style={{ padding: 8, maxHeight: 160 }}>
                <div className="row wrap" style={{ gap: 2 }}>
                  {moves.map((m, i) => (
                    <span key={i} className="mv-inline" title={m.comment}>
                      {i % 2 === 0 && <span className="dim">{i / 2 + 1}.</span>}
                      {formatSan(m.san, notation)}
                      {m.comment && '💬'}
                    </span>
                  ))}
                  {!moves.length && <span className="small dim">–</span>}
                </div>
              </div>
              {last && (
                <textarea
                  className="input"
                  style={{ fontFamily: 'inherit', minHeight: 54 }}
                  placeholder={`Erklärung zu ${formatSan(last.san, notation)} (optional)`}
                  value={last.comment}
                  onChange={(e) => setMoves((ms) => ms.map((m, i) => (i === ms.length - 1 ? { ...m, comment: e.target.value } : m)))}
                />
              )}
              {!moves.length && (
                <div className="row">
                  <input className="input" placeholder="…oder Züge einfügen: 1. e4 c5 2. Nf3" value={pgnText} onChange={(e) => setPgnText(e.target.value)} />
                  <button className="btn btn-sm" onClick={importPgn}>
                    OK
                  </button>
                </div>
              )}
              <div className="row">
                <button className="btn btn-sm" onClick={() => setMoves((ms) => ms.slice(0, -1))} disabled={!moves.length}>
                  <Icon name="undo" /> Zurück
                </button>
                <button className="btn btn-sm" onClick={() => setEditing(null)}>
                  Abbrechen
                </button>
                <button className="btn btn-sm btn-primary grow" onClick={saveLine} disabled={!moves.length}>
                  <Icon name="check" /> Linie übernehmen
                </button>
              </div>
            </div>
          )}

          <button className="btn btn-primary btn-lg" onClick={saveCourse} disabled={editing !== null}>
            <Icon name="check" /> Repertoire speichern
          </button>
        </div>
      </div>
    </div>
  );
}
