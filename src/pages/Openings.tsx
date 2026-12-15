import { useMemo, useState } from 'react';
import { Button, Icon, IconButton, Page, PageHeader, Seg, navigate } from '../design/react/index.ts';
import { LEVELS } from '../data/courses';
import {
  allCourses, coursePrefix, ecoTrainPath, formatMovePreview, searchCourses, searchOpenings,
  useOpeningData, variationsForCourse, type OpeningEntry,
} from '../lib/openings';
import { lineKey, useStore } from '../lib/store';
import { isDue } from '../lib/srs';
import type { Course } from '../lib/types';
import MiniBoard from '../components/MiniBoard';
import { fenAfterSans } from '../lib/chess';
import { lineSans } from '../lib/coursePgn';

export function courseProgress(c: Course, lines: ReturnType<typeof useStore.getState>['lines']) {
  let learned = 0;
  let due = 0;
  let mastered = 0;
  for (const l of c.lines) {
    const p = lines[lineKey(c.id, l.id)];
    if (p?.learned) learned++;
    if (p?.card && isDue(p.card)) due++;
    if (p?.card && p.card.interval >= 14) mastered++;
  }
  return { learned, due, mastered, total: c.lines.length };
}

export function recommendedLevel(rating: number): number {
  if (rating < 1150) return 1;
  if (rating < 1550) return 2;
  if (rating < 1950) return 3;
  return 4;
}

const fenCache = new Map<string, string>();

/** Stellung, die einen Kurs repräsentiert: gemeinsamer Anfang aller Linien */
export function courseFen(c: Course): string {
  const key = `${c.id}|${c.lines.length}|${c.lines[0]?.pgn.length ?? 0}`;
  let fen = fenCache.get(key);
  if (!fen) {
    fen = computeCourseFen(c);
    fenCache.set(key, fen);
  }
  return fen;
}

function computeCourseFen(c: Course): string {
  if (!c.lines.length) return fenAfterSans([]);
  const common = coursePrefix(c);
  return fenAfterSans(common.length >= 2 ? common.slice(0, 6) : lineSans(c.lines[0].pgn).slice(0, 4));
}

const LEVEL_BADGE: Record<string, string> = {
  green: 'is-success',
  blue: 'is-accent',
  gold: 'is-warning',
  red: 'is-danger',
  purple: '',
};

function CourseRow({ c, recommended }: { c: Course; recommended?: boolean }) {
  const lines = useStore((s) => s.lines);
  const p = courseProgress(c, lines);
  const pct = (p.learned / Math.max(1, p.total)) * 100;
  const hasUnlearned = p.learned < p.total;
  const hasLearned = p.learned > 0;

  return (
    <div
      role="button"
      tabIndex={0}
      className="list-row sa-course-row"
      onClick={() => navigate(`/openings/${c.id}`)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          navigate(`/openings/${c.id}`);
        }
      }}
    >
      <div className="sa-course-thumb">
        <MiniBoard fen={courseFen(c)} orientation={c.side} />
      </div>

      <div className="list-body sa-course-body">
        <div className="sa-course-title-row">
          <span className="sa-semibold sa-ellipsis">{c.name}</span>
          <span className="sa-side-chip" title={c.side === 'white' ? 'Weiß' : 'Schwarz'}>
            {c.side === 'white' ? '♔' : '♚'}
          </span>
          {c.eco ? <span className="text-xs muted num sa-course-eco">{c.eco}</span> : null}
          {!c.custom ? <span className={`badge sa-course-desk-only ${LEVEL_BADGE[LEVELS[c.level].color] ?? ''}`}>{LEVELS[c.level].name}</span> : null}
          {c.custom ? <span className="badge is-warning sa-course-desk-only">Eigenes</span> : null}
          {recommended ? <span className="badge is-accent sa-course-desk-only">Empfohlen</span> : null}
        </div>
        <div className="list-meta sa-course-tagline">{c.tagline}</div>
        <div className="sa-course-progress">
          <div className="progress sa-course-bar">
            <span style={{ width: `${pct}%`, background: c.color }} />
          </div>
          <span className="text-xs muted num sa-shrink-0">
            {p.learned}/{p.total}
          </span>
          {p.due > 0 ? <span className="badge is-warning sa-shrink-0">{p.due} fällig</span> : null}
        </div>
      </div>

      <div className="btn-row sa-course-actions" onClick={(e) => e.stopPropagation()}>
        <Button
          size="sm"
          variant={hasUnlearned && !p.due ? 'primary' : 'secondary'}
          disabled={!hasUnlearned}
          className={p.due > 0 ? 'sa-course-desk-only' : ''}
          onClick={() => navigate(`/openings-train?course=${c.id}&mode=learn`)}
        >
          Lernen
        </Button>
        <Button
          size="sm"
          variant={p.due > 0 ? 'primary' : 'secondary'}
          disabled={!hasLearned}
          className={p.due > 0 || !hasUnlearned ? '' : 'sa-course-desk-only'}
          onClick={() => navigate(`/openings-train?course=${c.id}&mode=review`)}
        >
          Abruf
        </Button>
        <Button variant="ghost" size="sm" className="sa-course-desk-only" onClick={() => navigate(`/openings/${c.id}`)}>
          Details
        </Button>
      </div>
    </div>
  );
}

function OpeningSearch({ value, onChange, label, placeholder }: {
  value: string; onChange: (value: string) => void; label: string; placeholder: string;
}) {
  return (
    <div className="search-field" style={{ flex: '1 1 300px', minWidth: 0 }}>
      <Icon name="search" size={20} />
      <input type="search" className="input" placeholder={placeholder} aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} />
      {value && <IconButton icon="x" size="sm" label="Suche leeren" onClick={() => onChange('')} />}
    </div>
  );
}

function EcoRows({ entries, side, inCourse }: { entries: OpeningEntry[]; side: Course['side']; inCourse: boolean }) {
  const notation = useStore((s) => s.settings.notation);
  const batch = inCourse ? 25 : 40;
  const [limit, setLimit] = useState(batch);
  if (!entries.length) return null;
  return (
    <>
      <div className="list is-boxed">
        {entries.slice(0, limit).map(({ eco, sans, name, en, epd }) => (
          <div className="list-row eco-row row wrap" key={epd + name + sans.join()}>
            <span className="badge num">{eco}</span>
            <div className="list-body" style={{ flex: '1 1 195px', overflowWrap: 'anywhere' }}>
              <span className="sa-semibold">{name}</span>
              {!inCourse && en !== name && <div className="text-xs muted" lang="en">{en}</div>}
              <div className="text-sm muted num">{formatMovePreview(sans, notation)}</div>
            </div>
            <div className="btn-row" role="group" aria-label={name}>
              <Button size="sm" variant="ghost" icon="tree" onClick={() => navigate(`/explorer?moves=${encodeURIComponent(sans.join(' '))}`)}>Im Baum</Button>
              <Button size="sm" variant="ghost" icon="cap" title="Variante Zug für Zug im Linientrainer üben" onClick={() => navigate(ecoTrainPath(sans, name, side, eco))}>Üben</Button>
              <Button size="sm" icon="bot" onClick={() => navigate(`/play/coach?fen=${encodeURIComponent(fenAfterSans(sans))}&color=${side}`)}>
                {inCourse ? 'Gegen Bot' : 'Spielen'}
              </Button>
            </div>
          </div>
        ))}
      </div>
      {entries.length > batch && (
        <div className="btn-row sa-mt-12">
          {limit + batch < entries.length && <Button size="sm" onClick={() => setLimit(limit + batch)}>Weitere anzeigen</Button>}
          <Button size="sm" variant="ghost" onClick={() => setLimit(limit < entries.length ? entries.length : batch)}>
            {limit < entries.length ? 'Alle anzeigen' : 'Weniger anzeigen'}
          </Button>
        </div>
      )}
    </>
  );
}

export function EcoSection({ course, query = '', side }: { course?: Course; query?: string; side: Course['side'] }) {
  const { data, failed } = useOpeningData();
  const [filter, setFilter] = useState('');
  const variation = course && !course.custom ? course.name.split(': ')[1] : undefined;
  const search = course ? filter.trim() : query;
  const list = useMemo(() => data && course ? variationsForCourse(data.list, course) : data?.list, [data, course]);
  const hits = useMemo(() => list ? searchOpenings(list, search) : [], [list, search]);
  return (
    <section className="section">
      <div className="section-head row wrap">
        <h2>{course ? `Alle ECO-Variationen (${list?.length ?? (failed ? '–' : '…')})` : 'Eröffnungsdatenbank (Lichess ECO)'}</h2>
        <span className="text-xs muted" role="status">
          {failed ? 'Eröffnungsdatenbank nicht verfügbar.' : !list ? 'Lade Varianten …'
            : course ? `${hits.length} Treffer` : `${hits.length} von ${list.length.toLocaleString('de-DE')} Varianten`}
        </span>
      </div>
      {course && (
        <div className="cluster sa-mb-12">
          <OpeningSearch value={filter} onChange={setFilter} label="Variante oder Zugfolge filtern" placeholder="Variante, ECO oder Zugfolge filtern" />
          {variation && (
            <Button size="sm" aria-pressed={search === variation} onClick={() => setFilter(search === variation ? '' : variation)}>
              {search === variation ? 'Alle Varianten' : `Nur ${variation}`}
            </Button>
          )}
        </div>
      )}
      <EcoRows key={search} entries={hits} side={side} inCourse={!!course} />
    </section>
  );
}

export default function Openings() {
  const rating = useStore((s) => s.puzzleRating.r);
  const lines = useStore((s) => s.lines);
  const learningCourseIds = useStore((s) => s.learningCourseIds);
  const dismissedLearningCourseIds = useStore((s) => s.dismissedLearningCourseIds);
  useStore((s) => s.customCourses);
  const [side, setSide] = useState<'all' | 'white' | 'black'>('all');

  const [search, setSearch] = useState('');
  const query = search.trim();
  const courses = allCourses();
  const matches = query ? searchCourses(courses.filter((c) => side === 'all' || c.side === side), query) : [];
  const rec = recommendedLevel(rating);
  const builtin = courses.filter((c) => !c.custom && (side === 'all' || c.side === side));
  const custom = courses.filter((c) => c.custom && (side === 'all' || c.side === side));
  const activeLearning = courses
    .map((c) => ({ c, p: courseProgress(c, lines) }))
    .filter(
      ({ c, p }) =>
        p.total > 0 &&
        p.learned < p.total &&
        (p.learned > 0 || learningCourseIds.includes(c.id)) &&
        !dismissedLearningCourseIds.includes(c.id),
    );
  const recommendedIds = new Set(
    courses
      .filter((c) => !c.custom && (c.level === rec || c.level === rec + 1) && courseProgress(c, lines).learned < c.lines.length)
      .slice(0, 3)
      .map((c) => c.id),
  );
  const totalDue = courses.reduce((n, c) => n + courseProgress(c, lines).due, 0);
  const totalLearned = courses.reduce((n, c) => n + courseProgress(c, lines).learned, 0);

  return (
    <Page>
      <PageHeader
        title="Eröffnungen"
        subtitle={`${totalLearned} Linien gelernt · ${totalDue ? `${totalDue} fällig` : 'Alles aktuell'} · Empfohlen: ${LEVELS[rec].name}`}
        actions={
          <Button
            variant={totalDue > 0 ? 'primary' : 'secondary'}
            size="sm"
            icon="repeat"
            disabled={!totalDue}
            onClick={() => navigate('/openings-train?course=all&mode=review')}
          >
            Wiederholen{totalDue > 0 ? ` (${totalDue})` : ''}
          </Button>
        }
      />

      <div className="cluster sa-mb-16">
        <OpeningSearch value={search} onChange={setSearch} label="Eröffnung suchen" placeholder="Eröffnung, Variante, ECO oder Züge (z. B. e4 c5)" />
      </div>

      {!query && activeLearning.length > 0 && (
        <section className="sa-mb-16" aria-label="Aktuell im Training">
          <div className="section-head sa-mb-6">
            <span className="eyebrow">Aktuell im Training</span>
            <span className="text-xs muted">{activeLearning.length} aktiv</span>
          </div>
          <div className="list is-boxed sa-learning-list">
            {activeLearning.map(({ c, p }) => {
              const pct = (p.learned / Math.max(1, p.total)) * 100;
              return (
                <div
                  key={c.id}
                  role="button"
                  tabIndex={0}
                  className="list-row sa-learning-row"
                  onClick={() => navigate(`/openings-train?course=${c.id}&mode=learn`)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      navigate(`/openings-train?course=${c.id}&mode=learn`);
                    }
                  }}
                >
                  <span className="sa-learning-dot" style={{ background: c.color }} aria-hidden="true" />
                  <div className="grow sa-min-0">
                    <div className="sa-learning-head">
                      <span className="sa-semibold sa-ellipsis">{c.name}</span>
                      <span className="text-xs muted num sa-shrink-0">
                        {p.learned}/{p.total}
                      </span>
                    </div>
                    <div className="progress sa-learning-bar">
                      <span style={{ width: `${pct}%`, background: c.color }} />
                    </div>
                  </div>
                  <div className="row gap-4 sa-shrink-0" onClick={(e) => e.stopPropagation()}>
                    <Button
                      size="sm"
                      variant="primary"
                      onClick={() => navigate(`/openings-train?course=${c.id}&mode=learn`)}
                    >
                      Weiter
                    </Button>
                    <IconButton
                      icon="x"
                      size="sm"
                      label={`${c.name} aus Schnellzugriff entfernen`}
                      onClick={() => useStore.getState().dismissLearningCourse(c.id)}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      <div className="cluster sa-mb-16">
        <Seg
          label="Farbe filtern"
          value={side}
          options={[
            { value: 'all', label: 'Alle' },
            { value: 'white', label: 'Weiß' },
            { value: 'black', label: 'Schwarz' },
          ]}
          onChange={setSide}
        />
        <Button size="sm" icon="plus" onClick={() => navigate('/repertoire/new')}>
          Repertoire-Editor
        </Button>
        <Button size="sm" icon="tree" onClick={() => navigate('/explorer')}>
          Eröffnungsbaum
        </Button>
      </div>

      {query ? (
        <div className="stack">
          <section className="section">
            <div className="section-head">
              <h2>Kurse und Repertoires ({matches.length})</h2>
            </div>
            {matches.length ? (
              <div className="list is-boxed">
                {matches.map((c) => <CourseRow key={c.id} c={c} recommended={recommendedIds.has(c.id)} />)}
              </div>
            ) : <p className="text-sm muted" role="status">Keine passenden Kurse.</p>}
          </section>
          {query.length >= 2 ? <EcoSection query={query} side={side === 'black' ? 'black' : 'white'} />
            : <p className="text-sm muted">Für die ECO-Suche mindestens zwei Zeichen eingeben.</p>}
        </div>
      ) : (
        /* Kurse nach Niveau */
        <div className="stack">
          {[1, 2, 3, 4].map((lvl) => {
            const list = builtin.filter((c) => c.level === lvl);
            if (!list.length) return null;
            return (
              <section key={lvl} className="section">
                <div className="section-head">
                  <h2>{LEVELS[lvl].name}</h2>
                  <span className="text-xs muted">{LEVELS[lvl].range}</span>
                </div>
                <div className="list is-boxed">
                  {list.map((c) => (
                    <CourseRow key={c.id} c={c} recommended={recommendedIds.has(c.id)} />
                  ))}
                </div>
              </section>
            );
          })}

          {/* Eigene Repertoires */}
          <section className="section">
            <div className="section-head">
              <h2>Eigene Repertoires</h2>
              <Button variant="ghost" size="sm" icon="plus" onClick={() => navigate('/repertoire/new')}>
                Neu
              </Button>
            </div>
            {custom.length > 0 ? (
              <div className="list is-boxed">
                {custom.map((c) => (
                  <CourseRow key={c.id} c={c} />
                ))}
              </div>
            ) : (
              <div className="card spread wrap">
                <div className="cluster">
                  <Icon name="book" size={20} className="muted" />
                  <span className="text-sm muted">
                    Noch keine eigenen Repertoires angelegt. Erstelle Linien mit Kommentaren und trainiere sie im selben Ablauf.
                  </span>
                </div>
                <Button size="sm" icon="plus" onClick={() => navigate('/repertoire/new')}>
                  Repertoire-Editor öffnen
                </Button>
              </div>
            )}
          </section>
        </div>
      )}
    </Page>
  );
}
