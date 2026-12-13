import React from 'react';
import { ArrowRight, BookOpen, Check, ChevronDown, RotateCcw } from 'lucide-react';
import { OPENINGS } from '../training/library.mjs';
import { LABELS } from './ui.jsx';

export function RoundBar({ run, settings, ply, trainingComplete, lineName, openGameSetup, startLine, stats }) {
  const opening = run.mode === 'train';
  const lines = OPENINGS[settings.opening].lines;
  const total = opening ? settings.plies : run.mode === 'puzzle' ? Math.ceil(run.puzzle.solution.length / 2) : 0;
  const current = opening ? ply : Math.ceil((run.puzzleStep || 0) / 2);
  const title = opening ? trainingComplete ? 'Runde beendet' : settings.line ? 'Aus dem Gedächtnis' : 'Eröffnungstraining'
    : run.mode === 'review' ? run.review.payload.topic : LABELS[run.mode];
  return <section className="round" aria-label="Trainingsziel">
    <header><span>{title}</span>{!!total && <small>{current} / {total} {opening ? 'Halbzüge' : 'Züge'}</small>}</header>
    {!!total && <div className="round-track" role="progressbar" aria-label="Trainingsstand" aria-valuenow={Math.min(current,total)} aria-valuemax={total}>
      {Array.from({ length: total }, (_,i) => <i key={i} className={i < current ? 'played' : ''}/>)}
    </div>}
    {opening && !run.bookTree && <label className="line-picker"><BookOpen size={16}/>
      <select aria-label="Variante direkt üben" value={settings.line || ''} onChange={event => {
        if (event.target.value === 'mixed') openGameSetup('train');
        else if (event.target.value) startLine(event.target.value);
      }}>
        <option value="" disabled>{lineName || 'Variante auswählen'}</option>
        {lines.map(row => {
          const history = stats.breakdown.find(entry => entry.kind === 'abruf' && entry.topic === row.name);
          return <option key={row.name} value={row.name}>{row.name}{history ? '  ·  ' + history.independent + '/' + history.attempts : ''}</option>;
        })}
        <option value="mixed">Training konfigurieren …</option>
      </select><ChevronDown size={15}/></label>}
  </section>;
}

export function RecallBar({ run, summary, restart, play }) {
  return <div className="recall-summary">
    <span><Check size={16}/> {run.options?.line ? (run.successful || 0) + ' ohne Hilfe · ' + run.mistakes + (run.mistakes === 1 ? ' Abweichung' : ' Abweichungen')
      : summary.count ? summary.count + ' bewertet · ' + summary.errors + ' Fehler' : 'Runde abgeschlossen'}</span>
    <button className="tool" onClick={restart}><RotateCcw size={14}/> Wiederholen</button>
    <button className="primary" onClick={play}>Weiterspielen <ArrowRight size={14}/></button>
  </div>;
}
