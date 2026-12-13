import { useState } from 'react';
import Icon from '../components/Icon';
import MiniBoard from '../components/MiniBoard';
import { Modal, Seg } from '../components/ui';
import { LEVELS } from '../data/courses';
import { findCourse } from '../lib/openings';
import { lineKey, useStore } from '../lib/store';
import { dueIn, isDue, masteryLabel } from '../lib/srs';
import { navigate } from '../lib/router';
import { parseCoursePgn } from '../lib/coursePgn';
import { formatSan } from '../lib/chess';
import { courseFen, courseProgress } from './Openings';

const MASTERY_COLORS = ['var(--panel-3)', 'var(--blue)', 'var(--gold)', 'var(--accent)'];

export default function CourseDetail({ id }: { id: string }) {
  const lines = useStore((s) => s.lines);
  const notation = useStore((s) => s.settings.notation);
  useStore((s) => s.customCourses);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const c = findCourse(id);
  const [trainSide, setTrainSide] = useState<'white' | 'black'>(() => c?.side ?? 'white');
  if (!c) return <div className="page empty">Kurs nicht gefunden.</div>;
  const p = courseProgress(c, lines);
  const nextNew = c.lines.find((l) => !lines[lineKey(c.id, l.id)]?.learned);

  return (
    <div className="page">
      <button className="btn btn-ghost btn-sm" onClick={() => navigate('/openings')} style={{ marginBottom: 12 }}>
        <Icon name="left" /> Alle Eröffnungen
      </button>
      <div className="split split-side">
        <div className="col" style={{ gap: 14 }}>
          <MiniBoard fen={courseFen(c)} orientation={trainSide} />
          <div className="card">
            <div className="spread small" style={{ marginBottom: 6 }}>
              <span className="muted">Fortschritt</span>
              <b>
                {p.learned}/{p.total}
              </b>
            </div>
            <div className="progress">
              <div style={{ width: `${(p.learned / Math.max(1, p.total)) * 100}%`, background: c.color }} />
            </div>
            <div className="row" style={{ justifyContent: 'space-between', marginTop: 14 }}>
              <div className="stat">
                <span className="v" style={{ fontSize: 20 }}>{p.due}</span>
                <span className="l">fällig</span>
              </div>
              <div className="stat">
                <span className="v" style={{ fontSize: 20 }}>{p.mastered}</span>
                <span className="l">gemeistert</span>
              </div>
              <div className="stat">
                <span className="v" style={{ fontSize: 20 }}>{p.total - p.learned}</span>
                <span className="l">neu</span>
              </div>
            </div>
          </div>
        </div>

        <div className="col" style={{ gap: 16 }}>
          <div>
            <div className="row wrap" style={{ gap: 8, marginBottom: 8, alignItems: 'center' }}>
              <Seg
                value={trainSide}
                options={[
                  { v: 'white' as const, l: '♔ Weiß' },
                  { v: 'black' as const, l: '♚ Schwarz' },
                ]}
                onChange={setTrainSide}
              />
              {!c.custom && <span className={`badge ${LEVELS[c.level].color}`}>{LEVELS[c.level].name}</span>}
              <span className="badge gray">ECO {c.eco}</span>
            </div>
            <h1>{c.name}</h1>
            <p className="muted" style={{ marginTop: 8, maxWidth: 720 }}>
              {c.description}
            </p>
          </div>

          <div className="row wrap">
            {nextNew && (
              <button className="btn btn-primary btn-lg" onClick={() => navigate(`/openings-train?course=${c.id}&mode=learn&line=${nextNew.id}&side=${trainSide}`)}>
                <Icon name="cap" /> {p.learned ? 'Nächste Linie lernen' : 'Kurs starten'}
              </button>
            )}
            <button className={`btn btn-lg ${!nextNew ? 'btn-primary' : ''}`} disabled={!p.learned} onClick={() => navigate(`/openings-train?course=${c.id}&mode=review&side=${trainSide}`)}>
              <Icon name="repeat" /> {p.due ? `${p.due} wiederholen` : 'Üben'}
            </button>
            <button className="btn btn-lg" onClick={() => navigate(`/play/coach?course=${c.id}&color=${trainSide}`)}>
              <Icon name="bot" /> Gegen Bot testen
            </button>
            {c.puzzleTag && (
              <button className="btn btn-lg" onClick={() => navigate(`/puzzles/train?mode=opening&opening=${encodeURIComponent(c.puzzleTag!)}&name=${encodeURIComponent(c.name)}`)}>
                <Icon name="puzzle" /> Aufgaben aus dieser Eröffnung
              </button>
            )}
          </div>

          {c.ideas.length > 0 && (
            <div className="card">
              <h3 style={{ marginBottom: 10 }}>Die wichtigsten Ideen</h3>
              <ul style={{ margin: 0, paddingLeft: 20, display: 'flex', flexDirection: 'column', gap: 6 }} className="small">
                {c.ideas.map((i) => (
                  <li key={i}>{i}</li>
                ))}
              </ul>
            </div>
          )}

          <div>
            <h2 style={{ marginBottom: 10 }}>Linien</h2>
            <div className="col" style={{ gap: 8 }}>
              {c.lines.map((l, i) => {
                const prog = lines[lineKey(c.id, l.id)];
                const m = masteryLabel(prog?.card);
                const due = prog?.card && isDue(prog.card);
                const parsed = parseCoursePgn(l.pgn);
                const preview = parsed.moves
                  .slice(0, 10)
                  .map((mv, k) => (k % 2 === 0 ? `${k / 2 + 1}.${formatSan(mv.san, notation)}` : formatSan(mv.san, notation)))
                  .join(' ');
                return (
                  <div key={l.id} className="line-item" onClick={() => navigate(`/openings-train?course=${c.id}&mode=${prog?.learned ? 'review' : 'learn'}&line=${l.id}&side=${trainSide}`)}>
                    <div className="status" style={{ background: prog?.learned ? MASTERY_COLORS[m.level] : 'var(--panel-3)', color: prog?.learned ? '#111' : 'var(--text-2)' }}>
                      {prog?.learned ? (m.level === 3 ? '★' : '✓') : i + 1}
                    </div>
                    <div className="grow">
                      <div style={{ fontWeight: 650 }}>{l.name}</div>
                      <div className="tiny dim" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {preview}
                        {parsed.moves.length > 10 ? ' …' : ''}
                      </div>
                    </div>
                    <div style={{ textAlign: 'right' }}>
                      <div className="tiny" style={{ fontWeight: 700, color: due ? 'var(--gold)' : 'var(--text-2)' }}>{prog?.learned ? (due ? 'Fällig' : m.label) : 'Neu'}</div>
                      {prog?.card && !due && <div className="tiny dim">{dueIn(prog.card)}</div>}
                    </div>
                    <button
                      className="btn btn-ghost btn-icon btn-sm"
                      title="Linie lernen (mit Erklärungen)"
                      onClick={(e) => {
                        e.stopPropagation();
                        navigate(`/openings-train?course=${c.id}&mode=learn&line=${l.id}`);
                      }}
                    >
                      <Icon name="cap" />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          {c.custom && (
            <div className="row">
              <button className="btn" onClick={() => navigate(`/repertoire/${c.id}`)}>
                <Icon name="edit" /> Bearbeiten
              </button>
              <button className="btn btn-danger" onClick={() => setConfirmDelete(true)}>
                <Icon name="trash" /> Löschen
              </button>
            </div>
          )}
        </div>
      </div>
      {confirmDelete && (
        <Modal onClose={() => setConfirmDelete(false)}>
          <h2>Repertoire löschen?</h2>
          <p className="muted" style={{ margin: '10px 0 18px' }}>
            „{c.name}“ wird mit allen Linien entfernt. Das kann nicht rückgängig gemacht werden.
          </p>
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <button className="btn" onClick={() => setConfirmDelete(false)}>
              Abbrechen
            </button>
            <button
              className="btn btn-danger"
              onClick={() => {
                useStore.getState().deleteCourse(c.id);
                navigate('/openings');
              }}
            >
              Löschen
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
