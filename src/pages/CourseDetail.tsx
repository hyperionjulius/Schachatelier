import { useState } from 'react';
import { Button, Dialog, EmptyState, Icon, IconButton, Page, PageHeader, Seg, navigate } from '../design/react/index.ts';
import MiniBoard from '../components/MiniBoard';
import LichessStudyExport from '../components/LichessStudyExport';
import { LEVELS } from '../data/courses';
import { findCourse } from '../lib/openings';
import { lineKey, useStore } from '../lib/store';
import { dueIn, isDue, masteryLabel } from '../lib/srs';
import { parseCoursePgn } from '../lib/coursePgn';
import { formatSan } from '../lib/chess';
import { courseFen, courseProgress, EcoSection } from './Openings';

const MASTERY_COLORS = ['var(--surface-3)', 'var(--info)', 'var(--warning)', 'var(--accent)'];

export default function CourseDetail({ id }: { id: string }) {
  const lines = useStore((s) => s.lines);
  const notation = useStore((s) => s.settings.notation);
  useStore((s) => s.customCourses);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const c = findCourse(id);
  const [trainSide, setTrainSide] = useState<'white' | 'black'>(() => c?.side ?? 'white');
  if (!c) {
    return (
      <Page width="narrow">
        <PageHeader title="Eröffnungskurs" back="/openings" />
        <EmptyState icon="book" title="Kurs nicht gefunden" text="Dieser Eröffnungskurs existiert nicht." />
      </Page>
    );
  }
  const p = courseProgress(c, lines);
  const nextNew = c.lines.find((l) => !lines[lineKey(c.id, l.id)]?.learned);

  return (
    <Page>
      <PageHeader title={c.name} subtitle={`ECO ${c.eco}${!c.custom ? ` · ${LEVELS[c.level].name}` : ' · Eigenes Repertoire'}`} back="/openings" />
      <div className="split split-side">
        <div className="stack">
          <MiniBoard fen={courseFen(c)} orientation={trainSide} />
          <div className="card">
            <div className="spread text-sm sa-mb-8">
              <span className="muted">Fortschritt</span>
              <strong className="num">
                {p.learned}/{p.total}
              </strong>
            </div>
            <div className="progress">
              <span style={{ width: `${(p.learned / Math.max(1, p.total)) * 100}%`, background: c.color }} />
            </div>
            <div className="spread sa-mt-12">
              <div className="stat">
                <span className="v">{p.due}</span>
                <span className="l">fällig</span>
              </div>
              <div className="stat">
                <span className="v">{p.mastered}</span>
                <span className="l">gemeistert</span>
              </div>
              <div className="stat">
                <span className="v">{p.total - p.learned}</span>
                <span className="l">neu</span>
              </div>
            </div>
          </div>
        </div>

        <div className="stack">
          <div className="stack">
            <div className="cluster">
              <Seg
                label="Trainingsseite"
                value={trainSide}
                options={[
                  { value: 'white' as const, label: '♔ Weiß' },
                  { value: 'black' as const, label: '♚ Schwarz' },
                ]}
                onChange={setTrainSide}
              />
              {!c.custom && <span className="badge">{LEVELS[c.level].name}</span>}
              <span className="badge">ECO {c.eco}</span>
            </div>
            <p className="muted">{c.description}</p>
          </div>

          <div className="btn-row">
            {nextNew && (
              <Button variant="primary" size="lg" icon="cap" onClick={() => navigate(`/openings-train?course=${c.id}&mode=learn&line=${nextNew.id}&side=${trainSide}`)}>
                {p.learned ? 'Nächste Linie lernen' : 'Kurs starten'}
              </Button>
            )}
            <Button variant={!nextNew ? 'primary' : 'secondary'} size="lg" icon="repeat" disabled={!p.learned} onClick={() => navigate(`/openings-train?course=${c.id}&mode=review&side=${trainSide}`)}>
              {p.due ? `${p.due} wiederholen` : 'Üben'}
            </Button>
            <Button size="lg" icon="bot" onClick={() => navigate(`/play/coach?course=${c.id}&color=${trainSide}`)}>
              Gegen Bot testen
            </Button>
            {c.puzzleTag && (
              <Button size="lg" icon="puzzle" onClick={() => navigate(`/puzzles/train?mode=opening&opening=${encodeURIComponent(c.puzzleTag!)}&name=${encodeURIComponent(c.name)}`)}>
                Aufgaben aus dieser Eröffnung
              </Button>
            )}
            <LichessStudyExport course={c} />
          </div>

          {c.ideas.length > 0 && (
            <div className="card">
              <div className="card-head">
                <span className="card-title">Die wichtigsten Ideen</span>
              </div>
              <ul className="sa-idea-list text-sm">
                {c.ideas.map((i) => (
                  <li key={i}>{i}</li>
                ))}
              </ul>
            </div>
          )}

          <section>
            <div className="section-head">
              <h2>Linien</h2>
            </div>
            <div className="list is-boxed">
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
                  <div key={l.id} className="list-row sa-clickable" onClick={() => navigate(`/openings-train?course=${c.id}&mode=${prog?.learned ? 'review' : 'learn'}&line=${l.id}&side=${trainSide}`)}>
                    <span
                      className="list-lead"
                      style={prog?.learned ? { background: MASTERY_COLORS[m.level], color: 'var(--accent-ink)' } : undefined}
                    >
                      {prog?.learned ? <Icon name={m.level === 3 ? 'star' : 'check'} size={18} /> : i + 1}
                    </span>
                    <span className="list-body">
                      <span className="list-title">{l.name}</span>
                      <span className="list-meta">
                        {preview}
                        {parsed.moves.length > 10 ? ' …' : ''}
                      </span>
                    </span>
                    <span className="list-trail">
                      <span className="sa-line-status">
                        <span className={`text-xs sa-semibold ${due ? 'text-warning' : 'muted'}`}>{prog?.learned ? (due ? 'Fällig' : m.label) : 'Neu'}</span>
                        {prog?.card && !due ? <span className="text-xs muted">{dueIn(prog.card)}</span> : null}
                      </span>
                      <IconButton
                        icon="cap"
                        size="sm"
                        label="Linie lernen (mit Erklärungen)"
                        onClick={(e) => {
                          e.stopPropagation();
                          navigate(`/openings-train?course=${c.id}&mode=learn&line=${l.id}`);
                        }}
                      />
                    </span>
                  </div>
                );
              })}
            </div>
          </section>

          {c.custom && (
            <div className="btn-row">
              <Button icon="edit" onClick={() => navigate(`/repertoire/${c.id}`)}>
                Bearbeiten
              </Button>
              <Button variant="danger" icon="trash" onClick={() => setConfirmDelete(true)}>
                Löschen
              </Button>
            </div>
          )}
        </div>
      </div>

      <EcoSection key={id} course={c} side={trainSide} />

      <Dialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        title="Repertoire löschen?"
        actions={
          <>
            <Button variant="ghost" onClick={() => setConfirmDelete(false)}>
              Abbrechen
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                useStore.getState().deleteCourse(c.id);
                navigate('/openings');
              }}
            >
              Löschen
            </Button>
          </>
        }
      >
        <p className="muted">„{c.name}“ wird mit allen Linien entfernt. Das kann nicht rückgängig gemacht werden.</p>
      </Dialog>
    </Page>
  );
}
