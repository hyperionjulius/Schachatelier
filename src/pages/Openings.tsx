import { useState } from 'react';
import Icon from '../components/Icon';
import { Seg } from '../components/ui';
import { LEVELS } from '../data/courses';
import { allCourses } from '../lib/openings';
import { lineKey, useStore } from '../lib/store';
import { isDue } from '../lib/srs';
import type { Course } from '../lib/types';
import { navigate } from '../lib/router';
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

const fenCache = new WeakMap<Course, string>();

/** Stellung, die einen Kurs repräsentiert: gemeinsamer Anfang aller Linien */
export function courseFen(c: Course): string {
  let fen = fenCache.get(c);
  if (!fen) {
    fen = computeCourseFen(c);
    fenCache.set(c, fen);
  }
  return fen;
}

function computeCourseFen(c: Course): string {
  const all = c.lines.map((l) => lineSans(l.pgn));
  if (!all.length) return fenAfterSans([]);
  const common: string[] = [];
  for (let i = 0; i < all[0].length; i++) {
    if (all.every((s) => s[i] === all[0][i])) common.push(all[0][i]);
    else break;
  }
  const n = common.length >= 2 ? Math.min(common.length, 6) : 0;
  return fenAfterSans(n ? common.slice(0, n) : all[0].slice(0, 4));
}

function CourseRow({ course, progress }: { course: Course; progress: ReturnType<typeof courseProgress> }) {
  const { learned, total, due } = progress;
  const train = (mode: 'learn' | 'review') => navigate(`/openings-train?course=${course.id}&mode=${mode}`);

  return (
    <div className="hair-row course-row">
      <button className="opening-link course-link" onClick={() => navigate(`/openings/${course.id}`)}>
        <MiniBoard fen={courseFen(course)} orientation={course.side} />
        <span className="grow">
          <span className="title">{course.name}</span>
          <span className="sub">
            {!course.custom && course.eco && `${course.eco} · `}
            {course.side === 'white' ? 'Weiß' : 'Schwarz'}
            {course.tagline && <span className="course-tagline"> · {course.tagline}</span>}
          </span>
        </span>
      </button>
      <div className="course-meter">
        <div className="spread tiny muted">
          <span>{learned}/{total} gelernt</span>
          {due > 0 && <span className="opening-due">{due} fällig</span>}
        </div>
        <div className="progress"><div style={{ width: `${100 * learned / Math.max(1, total)}%` }} /></div>
      </div>
      <div className="home-actions" role="group" aria-label={course.name}>
        <button className="btn btn-sm" disabled={learned === total} onClick={() => train('learn')}>Lernen</button>
        <button className="btn btn-sm btn-ghost" disabled={!learned} onClick={() => train('review')}>Abruf</button>
      </div>
    </div>
  );
}

export default function Openings() {
  const rating = useStore((s) => s.puzzleRating.r);
  const lines = useStore((s) => s.lines);
  useStore((s) => s.customCourses);
  const [side, setSide] = useState<'all' | 'white' | 'black'>('all');
  const [search, setSearch] = useState('');

  const rec = recommendedLevel(rating);
  const courses = allCourses().map((course) => ({ course, progress: courseProgress(course, lines) }));
  const totalDue = courses.reduce((n, c) => n + c.progress.due, 0);
  const totalLearned = courses.reduce((n, c) => n + c.progress.learned, 0);
  const query = search.trim().toLowerCase();
  const visible = courses.filter(({ course: c }) =>
    (side === 'all' || c.side === side) &&
    (!query || [c.name, c.eco, ...c.lines.map((l) => l.name)].some((s) => s.toLowerCase().includes(query))),
  );
  const unfinished = visible.filter(({ progress: p }) => p.learned < p.total);
  const next = unfinished.find(({ progress }) => progress.learned)
    ?? unfinished.find(({ course }) => !course.custom && course.level === rec)
    ?? unfinished[0];
  const groups = [1, 2, 3, 4, 0].map((level) => ({
    level,
    rows: visible.filter(({ course }) => (course.custom ? 0 : course.level) === level),
  }));

  return (
    <div className="page opening-library">
      <header className="home-head">
        <div>
          <h1>Eröffnungen</h1>
          <p className="status">
            {totalLearned} {totalLearned === 1 ? 'Linie' : 'Linien'} gelernt · {totalDue ? `${totalDue} fällig` : 'Alles aktuell'}
          </p>
        </div>
        <button
          className="btn btn-primary"
          disabled={!totalDue && !next}
          title={!totalDue ? next?.course.name : undefined}
          onClick={() => navigate(totalDue ? '/openings-train?course=all&mode=review' : `/openings-train?course=${next.course.id}&mode=learn`)}
        >
          <Icon name={totalDue ? 'repeat' : 'cap'} /> {totalDue ? 'Fällige wiederholen' : 'Nächste lernen'}
        </button>
      </header>

      <div className="opening-tools">
        <label className="opening-search">
          <Icon name="search" size={16} />
          <input type="search" className="input" placeholder="Eröffnung suchen…" aria-label="Eröffnung suchen" value={search} onChange={(e) => setSearch(e.target.value)} />
        </label>
        <Seg
          value={side}
          options={[{ v: 'all', l: 'Alle' }, { v: 'white', l: 'Weiß' }, { v: 'black', l: 'Schwarz' }]}
          onChange={setSide}
        />
        <div className="toolbar">
          <button className="btn btn-ghost btn-sm" onClick={() => navigate('/explorer')}>
            <Icon name="tree" /> Eröffnungsbaum
          </button>
          <button className="btn btn-ghost btn-sm" onClick={() => navigate('/repertoire/new')}>
            <Icon name="plus" /> Eigenes Repertoire
          </button>
        </div>
      </div>

      <div className="stack-lg">
        {!visible.length && (
          <div className="row wrap small muted" role="status">
            Keine passenden Kurse.
            <button className="btn btn-sm" onClick={() => { setSearch(''); setSide('all'); }}>Filter zurücksetzen</button>
          </div>
        )}
        {groups.map(({ level, rows }) => {
          if (!rows.length && (level || query || side !== 'all')) return null;
          return (
            <section key={level} className="block">
              <div className="block-head">
                <h2>{level ? LEVELS[level].name : 'Eigene Repertoires'}</h2>
                {level > 0 && <span className="tiny muted">{level === rec && <span className="up">Empfohlen · </span>}{LEVELS[level].range}</span>}
              </div>
              {rows.map((entry) => <CourseRow key={entry.course.id} {...entry} />)}
              {!rows.length && (
                <div className="row wrap block-body small muted">
                  Spiele eigene Linien ein und ergänze Erklärungen zu einzelnen Zügen.
                  <button className="btn btn-sm" onClick={() => navigate('/repertoire/new')}>Repertoire erstellen</button>
                </div>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}
