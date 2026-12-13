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

function CourseRow({ c, isLast, recommended }: { c: Course; isLast: boolean; recommended?: boolean }) {
  const lines = useStore((s) => s.lines);
  const p = courseProgress(c, lines);
  const pct = (p.learned / Math.max(1, p.total)) * 100;
  const hasUnlearned = p.learned < p.total;
  const hasLearned = p.learned > 0;

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => navigate(`/openings/${c.id}`)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          navigate(`/openings/${c.id}`);
        }
      }}
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 14,
        padding: '11px 16px',
        borderBottom: isLast ? 'none' : '1px solid var(--line)',
        cursor: 'pointer',
        flexWrap: 'wrap',
      }}
    >
      <div style={{ width: 56, height: 56, flex: 'none', borderRadius: 4, overflow: 'hidden', border: '1px solid var(--line)' }}>
        <MiniBoard fen={courseFen(c)} orientation={c.side} />
      </div>

      <div style={{ flex: '1 1 240px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 3 }}>
        <div className="row wrap" style={{ gap: 6, alignItems: 'center' }}>
          <span style={{ fontWeight: 650, fontSize: 14.5, color: 'var(--text)' }}>{c.name}</span>
          {c.eco && (
            <span className="tiny dim" style={{ fontVariantNumeric: 'tabular-nums', fontWeight: 600 }}>
              {c.eco}
            </span>
          )}
          <span className={`badge ${c.side === 'white' ? 'gray' : 'purple'}`}>{c.side === 'white' ? 'Weiß' : 'Schwarz'}</span>
          {!c.custom && <span className={`badge ${LEVELS[c.level].color}`}>{LEVELS[c.level].name}</span>}
          {c.custom && <span className="badge gold">Eigenes</span>}
          {recommended && <span className="badge blue">Empfohlen</span>}
        </div>
        <div
          className="tiny muted"
          style={{
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
        >
          {c.tagline}
        </div>
      </div>

      <div style={{ width: 150, flex: '0 0 150px', display: 'flex', flexDirection: 'column', gap: 5 }}>
        <div className="spread tiny" style={{ gap: 6 }}>
          <span className="muted" style={{ fontVariantNumeric: 'tabular-nums' }}>
            {p.learned}/{p.total}
          </span>
          {p.due > 0 && <span className="badge gold">{p.due} fällig</span>}
        </div>
        <div className="progress" style={{ height: 5 }}>
          <div style={{ width: `${pct}%`, background: c.color }} />
        </div>
      </div>

      <div
        className="row"
        style={{ gap: 6, flexShrink: 0 }}
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          className={`btn btn-sm ${hasUnlearned && !p.due ? 'btn-primary' : ''}`}
          disabled={!hasUnlearned}
          onClick={() => navigate(`/openings-train?course=${c.id}&mode=learn`)}
        >
          Lernen
        </button>
        <button
          type="button"
          className={`btn btn-sm ${p.due > 0 ? 'btn-primary' : ''}`}
          disabled={!hasLearned}
          onClick={() => navigate(`/openings-train?course=${c.id}&mode=review`)}
        >
          Abruf
        </button>
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={() => navigate(`/openings/${c.id}`)}
        >
          Details
        </button>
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
  const custom = courses.filter((c) => c.custom && (side === 'all' || c.side === side));
  const recommendedIds = new Set(
    courses
      .filter((c) => !c.custom && (c.level === rec || c.level === rec + 1) && courseProgress(c, lines).learned < c.lines.length)
      .slice(0, 3)
      .map((c) => c.id),
  );
  const totalDue = courses.reduce((n, c) => n + courseProgress(c, lines).due, 0);
  const totalLearned = courses.reduce((n, c) => n + courseProgress(c, lines).learned, 0);

  return (
    <div className="page">
      {/* Studio Bar */}
      <div
        className="spread wrap"
        style={{
          gap: 12,
          paddingBottom: 16,
          marginBottom: 18,
          borderBottom: '1px solid var(--line)',
          alignItems: 'center',
        }}
      >
        <div className="col" style={{ gap: 2 }}>
          <h1 style={{ margin: 0, fontSize: 22 }}>Eröffnungen</h1>
          <div className="tiny muted">
            {totalLearned} Linien gelernt · {totalDue ? `${totalDue} fällig` : 'Alles aktuell'} · Empfohlen: {LEVELS[rec].name} ({LEVELS[rec].range})
          </div>
        </div>

        <div className="row wrap" style={{ gap: 8, alignItems: 'center' }}>
          <Seg
            value={side}
            options={[
              { v: 'all', l: 'Alle' },
              { v: 'white', l: 'Weiß' },
              { v: 'black', l: 'Schwarz' },
            ]}
            onChange={setSide}
          />
          <button type="button" className="btn btn-sm" onClick={() => navigate('/repertoire/new')}>
            <Icon name="plus" size={14} /> Repertoire-Editor
          </button>
          <button type="button" className="btn btn-sm" onClick={() => navigate('/explorer')}>
            <Icon name="tree" size={14} /> Eröffnungsbaum
          </button>
          <button
            type="button"
            className={`btn btn-sm ${totalDue > 0 ? 'btn-primary' : ''}`}
            disabled={!totalDue}
            onClick={() => navigate('/openings-train?course=all&mode=review')}
          >
            <Icon name="repeat" size={14} /> Alle fälligen wiederholen{totalDue > 0 ? ` (${totalDue})` : ''}
          </button>
        </div>
      </div>

      {/* Kurse nach Niveau */}
      <div className="col" style={{ gap: 20 }}>
        {[1, 2, 3, 4].map((lvl) => {
          const list = builtin.filter((c) => c.level === lvl);
          if (!list.length) return null;
          return (
            <div key={lvl} className="col" style={{ gap: 8 }}>
              <div className="row" style={{ gap: 8, alignItems: 'center' }}>
                <span className="small" style={{ fontWeight: 650, color: 'var(--text-2)' }}>
                  {LEVELS[lvl].name}
                </span>
                <span className="tiny dim">{LEVELS[lvl].range}</span>
              </div>
              <div
                style={{
                  background: 'var(--panel)',
                  border: '1px solid var(--line)',
                  borderRadius: 10,
                  overflow: 'hidden',
                }}
              >
                {list.map((c, idx) => (
                  <CourseRow
                    key={c.id}
                    c={c}
                    isLast={idx === list.length - 1}
                    recommended={recommendedIds.has(c.id)}
                  />
                ))}
              </div>
            </div>
          );
        })}

        {/* Eigene Repertoires */}
        <div className="col" style={{ gap: 8 }}>
          <div className="spread">
            <span className="small" style={{ fontWeight: 650, color: 'var(--text-2)' }}>
              Eigene Repertoires
            </span>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => navigate('/repertoire/new')}>
              <Icon name="plus" size={14} /> Neu
            </button>
          </div>
          {custom.length > 0 ? (
            <div
              style={{
                background: 'var(--panel)',
                border: '1px solid var(--line)',
                borderRadius: 10,
                overflow: 'hidden',
              }}
            >
              {custom.map((c, idx) => (
                <CourseRow key={c.id} c={c} isLast={idx === custom.length - 1} />
              ))}
            </div>
          ) : (
            <div
              style={{
                background: 'var(--panel)',
                border: '1px solid var(--line)',
                borderRadius: 10,
                padding: '18px 20px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 14,
                flexWrap: 'wrap',
              }}
            >
              <div className="row" style={{ gap: 10 }}>
                <Icon name="book" size={18} style={{ color: 'var(--text-3)' }} />
                <span className="small muted">
                  Noch keine eigenen Repertoires angelegt. Erstelle Linien mit Kommentaren und trainiere sie im selben Ablauf.
                </span>
              </div>
              <button type="button" className="btn btn-sm" onClick={() => navigate('/repertoire/new')}>
                <Icon name="plus" size={14} /> Repertoire-Editor öffnen
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
