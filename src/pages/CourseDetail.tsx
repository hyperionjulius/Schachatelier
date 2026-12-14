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

const MASTERY_COLORS = ['var(--text-3)', 'var(--blue)', 'var(--gold)', 'var(--accent)'];

export default function CourseDetail({ id }: { id: string }) {
  const lines = useStore((s) => s.lines);
  const notation = useStore((s) => s.settings.notation);
  useStore((s) => s.customCourses);
  const [expanded, setExpanded] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const c = findCourse(id);
  const [trainSide, setTrainSide] = useState<'white' | 'black'>(() => c?.side ?? 'white');
  if (!c) return <div className="page empty">Kurs nicht gefunden.</div>;
  const intro = c.custom ? c.description : c.description.split(/(?<=\.)\s+/)[0];
  const p = courseProgress(c, lines);
  const nextNew = c.lines.find((l) => !lines[lineKey(c.id, l.id)]?.learned);

  const train = (mode: 'learn' | 'review', line?: string) =>
    navigate(`/openings-train?course=${c.id}&mode=${mode}${line ? `&line=${line}` : ''}&side=${trainSide}`);

  return (
    <div className="page course-detail">
      <header className="stack-md">
        <div className="spread">
          <button className="btn btn-ghost btn-sm opening-back" onClick={() => navigate('/openings')}>
            <Icon name="left" /> Alle Eröffnungen
          </button>
          <Seg
            value={trainSide}
            options={[{ v: 'white', l: '♔ Weiß' }, { v: 'black', l: '♚ Schwarz' }]}
            onChange={setTrainSide}
          />
        </div>
        <div>
          <div className="row wrap">
            <h1>{c.name}</h1>
            <span className="small muted">{c.custom ? 'Eigenes Repertoire' : `ECO ${c.eco} · ${LEVELS[c.level].name}`}</span>
          </div>
          <p className="muted">
            {expanded ? c.description : intro}
            {intro !== c.description && (
              <button className="course-more" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
                {expanded ? 'Weniger' : 'Mehr lesen'}
              </button>
            )}
          </p>
        </div>
        <div className="home-actions">
          {nextNew && (
            <button className="btn btn-primary" onClick={() => train('learn', nextNew.id)}>
              <Icon name="cap" /> {p.learned ? 'Nächste Linie lernen' : 'Kurs starten'}
            </button>
          )}
          {p.learned > 0 && (
            <button className={nextNew ? 'btn' : 'btn btn-primary'} onClick={() => train('review')}>
              <Icon name="repeat" /> {p.due ? `${p.due} wiederholen` : 'Abruf'}
            </button>
          )}
          <button className="btn btn-ghost" onClick={() => navigate(`/play/coach?course=${c.id}&color=${trainSide}`)}>
            <Icon name="bot" /> Gegen Bot testen
          </button>
          {c.puzzleTag && (
            <button className="btn btn-ghost" onClick={() => navigate(`/puzzles/train?mode=opening&opening=${encodeURIComponent(c.puzzleTag!)}&name=${encodeURIComponent(c.name)}`)}>
              <Icon name="puzzle" /> Aufgaben
            </button>
          )}
          {c.custom && (
            <button className="btn btn-ghost" onClick={() => navigate(`/repertoire/${c.id}`)}>
              <Icon name="edit" /> Bearbeiten
            </button>
          )}
        </div>
      </header>

      <div className="course-layout">
        <aside className="stack-md course-overview">
          <MiniBoard fen={courseFen(c)} orientation={trainSide} />
          <div className="stat-row">
            <div className="stat"><span className="l">Gelernt</span><span className="v">{p.learned}/{p.total}</span></div>
            <div className="stat"><span className="l">Fällig</span><span className={p.due ? 'v opening-due' : 'v'}>{p.due}</span></div>
            <div className="stat"><span className="l">Gemeistert</span><span className="v">{p.mastered}</span></div>
          </div>
          {c.ideas.length > 0 && (
            <section className="block course-ideas">
              <div className="block-head"><h2>Schlüsselideen</h2></div>
              <ul className="hair-list small muted">
                {c.ideas.map((idea) => <li key={idea} className="hair-row">{idea}</li>)}
              </ul>
            </section>
          )}
        </aside>

        <section className="block course-variants">
          <div className="block-head">
            <h2>Varianten</h2>
            <span className="small muted">{p.total - p.learned} neu · {p.total} insgesamt</span>
          </div>
          {c.lines.map((l) => {
            const prog = lines[lineKey(c.id, l.id)];
            const mastery = masteryLabel(prog?.card);
            const { moves } = parseCoursePgn(l.pgn);
            const preview = moves.slice(0, 10)
              .map((mv, k) => (k % 2 === 0 ? `${k / 2 + 1}.${formatSan(mv.san, notation)}` : formatSan(mv.san, notation)))
              .join(' ');
            return (
              <div key={l.id} className="hair-row variant-row">
                <button className="opening-link grow" onClick={() => train(prog?.learned ? 'review' : 'learn', l.id)}>
                  <span className="grow">
                    <span className="title">{l.name}</span>
                    <span className="sub">{preview}{moves.length > 10 && ' …'}</span>
                  </span>
                  <span className="variant-state tiny muted">
                    <span><i className="signal" style={{ background: MASTERY_COLORS[mastery.level] }} />{mastery.label}</span>
                    {prog?.card && <span className={isDue(prog.card) ? 'opening-due' : undefined}>{dueIn(prog.card)}</span>}
                  </span>
                  {!prog?.learned && <Icon name="right" className="chev" />}
                </button>
                {prog?.learned && (
                  <button className="btn btn-ghost btn-icon btn-sm" title="Mit Erklärungen lernen" aria-label={`${l.name} mit Erklärungen lernen`} onClick={() => train('learn', l.id)}>
                    <Icon name="cap" />
                  </button>
                )}
              </div>
            );
          })}
          {c.custom && (
            <div className="block-body">
              <button className="btn btn-ghost btn-sm btn-danger" onClick={() => setConfirmDelete(true)}>
                <Icon name="trash" /> Repertoire löschen
              </button>
            </div>
          )}
        </section>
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
