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

export function CourseCard({ c }: { c: Course }) {
  const lines = useStore((s) => s.lines);
  const p = courseProgress(c, lines);
  return (
    <div className="tile" onClick={() => navigate(`/openings/${c.id}`)} style={{ padding: 0, overflow: 'hidden' }}>
      <div style={{ display: 'flex', gap: 12, padding: 14 }}>
        <div style={{ width: 92, flex: 'none' }}>
          <MiniBoard fen={courseFen(c)} orientation={c.side} />
        </div>
        <div className="col grow" style={{ gap: 6 }}>
          <div className="row" style={{ gap: 6 }}>
            <h3 style={{ fontSize: 15.5 }}>{c.name}</h3>
          </div>
          <div className="row wrap" style={{ gap: 5 }}>
            <span className={`badge ${c.side === 'white' ? 'gray' : 'purple'}`}>{c.side === 'white' ? '♔ Weiß' : '♚ Schwarz'}</span>
            {!c.custom && <span className={`badge ${LEVELS[c.level].color}`}>{LEVELS[c.level].name}</span>}
            {c.custom && <span className="badge gold">Eigenes</span>}
          </div>
          <p className="tiny muted" style={{ lineHeight: 1.35 }}>
            {c.tagline}
          </p>
        </div>
      </div>
      <div style={{ padding: '0 14px 12px' }}>
        <div className="spread tiny" style={{ marginBottom: 5 }}>
          <span className="muted">
            {p.learned}/{p.total} Linien gelernt
          </span>
          {p.due > 0 && <span style={{ color: 'var(--gold)', fontWeight: 700 }}>{p.due} fällig</span>}
        </div>
        <div className="progress">
          <div style={{ width: `${(p.learned / Math.max(1, p.total)) * 100}%`, background: c.color }} />
        </div>
      </div>
    </div>
  );
}

export default function Openings() {
  const rating = useStore((s) => s.puzzleRating.r);
  const lines = useStore((s) => s.lines);
  useStore((s) => s.customCourses);
  const [side, setSide] = useState<'all' | 'white' | 'black'>('all');
  const courses = allCourses();
  const rec = recommendedLevel(rating);
  const builtin = courses.filter((c) => !c.custom && (side === 'all' || c.side === side));
  const custom = courses.filter((c) => c.custom);
  const recommended = courses.filter((c) => !c.custom && (c.level === rec || c.level === rec + 1) && courseProgress(c, lines).learned < c.lines.length).slice(0, 3);
  const totalDue = courses.reduce((n, c) => n + courseProgress(c, lines).due, 0);
  const totalLearned = courses.reduce((n, c) => n + courseProgress(c, lines).learned, 0);

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1>Eröffnungen</h1>
          <p>Lerne Repertoires mit Erklärungen, festige sie durch verteilte Wiederholung und teste sie gegen Bots.</p>
        </div>
        <div className="row">
          <button className="btn" onClick={() => navigate('/explorer')}>
            <Icon name="tree" /> Eröffnungsbaum
          </button>
          <button className="btn" onClick={() => navigate('/repertoire/new')}>
            <Icon name="plus" /> Eigenes Repertoire
          </button>
        </div>
      </div>

      <div className="grid grid-3">
        <div className="hero span-2" style={{ gridColumn: 'span 2', display: 'flex', gap: 22, alignItems: 'center', flexWrap: 'wrap' }}>
          <div className="grow" style={{ minWidth: 240 }}>
            <div className="small muted">Wiederholung heute</div>
            <h2 style={{ fontSize: 26, margin: '4px 0 6px' }}>{totalDue ? `${totalDue} Linien sind fällig` : 'Alles auf aktuellem Stand'}</h2>
            <p className="small muted">
              Verteilte Wiederholung sorgt dafür, dass du Varianten genau dann übst, kurz bevor du sie vergessen würdest. Wenige Minuten am Tag reichen.
            </p>
          </div>
          <button className="btn btn-primary btn-lg" disabled={!totalDue} onClick={() => navigate('/openings-train?course=all&mode=review')}>
            <Icon name="repeat" /> Jetzt wiederholen
          </button>
        </div>
        <div className="card">
          <div className="stat">
            <span className="v">{totalLearned}</span>
            <span className="l">Linien gelernt</span>
          </div>
          <div className="divider" />
          <div className="small muted">
            Empfohlenes Niveau: <b style={{ color: 'var(--text)' }}>{LEVELS[rec].name}</b> <span className="dim">({LEVELS[rec].range})</span>
          </div>
        </div>
      </div>

      {recommended.length > 0 && (
        <div className="section">
          <div className="section-title">
            <h2>Empfohlen für dein Niveau</h2>
          </div>
          <div className="grid grid-3">
            {recommended.map((c) => (
              <CourseCard key={c.id} c={c} />
            ))}
          </div>
        </div>
      )}

      <div className="section">
        <div className="section-title">
          <h2>Alle Kurse</h2>
          <Seg
            value={side}
            options={[
              { v: 'all', l: 'Alle' },
              { v: 'white', l: 'Mit Weiß' },
              { v: 'black', l: 'Mit Schwarz' },
            ]}
            onChange={setSide}
          />
        </div>
        {[1, 2, 3, 4].map((lvl) => {
          const list = builtin.filter((c) => c.level === lvl);
          if (!list.length) return null;
          return (
            <div key={lvl} style={{ marginBottom: 22 }}>
              <div className="row" style={{ marginBottom: 10 }}>
                <span className={`badge ${LEVELS[lvl].color}`}>{LEVELS[lvl].name}</span>
                <span className="tiny dim">{LEVELS[lvl].range}</span>
              </div>
              <div className="grid grid-3">
                {list.map((c) => (
                  <CourseCard key={c.id} c={c} />
                ))}
              </div>
            </div>
          );
        })}
      </div>

      <div className="section">
        <div className="section-title">
          <h2>Eigene Repertoires</h2>
          <button className="btn btn-sm" onClick={() => navigate('/repertoire/new')}>
            <Icon name="plus" /> Neu
          </button>
        </div>
        {custom.length ? (
          <div className="grid grid-3">
            {custom.map((c) => (
              <CourseCard key={c.id} c={c} />
            ))}
          </div>
        ) : (
          <div className="card empty">
            <div className="big" style={{ color: 'var(--text-3)' }}>
              <Icon name="book" size={32} />
            </div>
            <p>Baue dir dein eigenes Repertoire: Züge auf dem Brett spielen, Kommentare ergänzen – und dann genauso trainieren wie die fertigen Kurse.</p>
          </div>
        )}
      </div>
    </div>
  );
}
