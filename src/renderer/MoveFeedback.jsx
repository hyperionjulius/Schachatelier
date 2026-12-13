import React from 'react';
import { Activity, AlertCircle, AlertTriangle, Check, ChevronDown, Minus } from 'lucide-react';
import { candidateIdea, consequence } from '../training/session.mjs';
import { scoreText } from './ui.jsx';
import { german } from '../chess/model.mjs';

function rating(review) {
  if (review.pending) return ['pending', Activity, 'Stockfish prüft …'];
  if (!review.analysis) return ['unavailable', Minus, 'Bewertung gerade nicht verfügbar'];
  const { loss } = review.analysis;
  if (loss >= 170) return ['error', AlertCircle, 'Klarer Fehler'];
  if (loss >= 90) return ['error', AlertCircle, 'Fehler'];
  if (loss >= 35) return ['warning', AlertTriangle, 'Ungenau'];
  return ['good', Check, 'Guter Zug'];
}

export default function MoveFeedback({ askWhy, review, notation, onTrain, onLine, limited }) {
  const [tone, Icon, label] = rating(review);
  const format = notation === 'de' ? german : value => value;
  const best = review.analysis?.best;
  const reason = React.useMemo(()=> {
    if(!review.analysis || limited) return '';
    try { return consequence(review.input,review.analysis.playedUci,notation); } catch { return ''; }
  },[review,notation,limited]);
  const idea=React.useMemo(()=>{
    if (limited || !review.analysis || review.analysis.loss<35) return '';
    try {return candidateIdea(review.input,review.analysis.bestUci?.[0],notation);}catch{return '';}
  },[review,notation,limited]);
  const details = review.analysis;
  const cp = details?.before?.type==='cp' && details?.score?.type==='cp';
  const comparison = !limited && (tone === 'warning' || tone === 'error') && best?.[0];
  return <section className="panel move-feedback" data-tone={tone} aria-label="Zugfeedback">
    <div className="move-feedback-status" role="status">
      <span className="move-feedback-icon" aria-hidden="true"><Icon size={18} /></span>
      <div className="move-feedback-title">
        <h2>Dein letzter Zug</h2>
        <p>{label}</p>
        {comparison && cp && <small className="rating-delta">{format(best[0])} liegt laut Stockfish um {(details.loss/100).toFixed(2).replace('.',',')} vorn.</small>}
        {reason && (comparison || review.node.san.endsWith('#')) && (!idea || !reason.startsWith('Was würdest')) && <small>{reason}</small>}
        {comparison && idea && <small>{idea}</small>}
      </div>
      <span className="move-feedback-san">{format(review.node.san)}</span>
    </div>
    {comparison && <details className="move-feedback-lines">
      <summary>
        <span>Stärkere Alternative</span><strong>{format(best[0])}</strong>
        <ChevronDown size={14} aria-hidden="true" />
      </summary>
      <div className="comparison-head">Kurzanalyse vor deinem Zug · Werte für Weiß</div>
      <dl>
        <dt>Dein Zug</dt><dd><span>{review.analysis.played.slice(0, 5).map(format).join(' ')}</span> <b>{scoreText(details.score)}</b></dd>
        <dt>Alternative</dt><dd>{best.slice(0, 5).map(format).join(' ')} <b>{scoreText(details.before)}</b></dd>
      </dl>
      <div className="compare-buttons">
        <button className="tool" onClick={() => onLine(review.analysis.playedUci)}>Deine Folge</button>
        <button className="tool" onClick={() => onLine(review.analysis.bestUci)}>Bessere Folge</button>
      </div>
    </details>}
    {comparison && <div className="feedback-actions"><button className="retry-move" onClick={onTrain}>Stellung selbst lösen</button>
      {askWhy && <button className="text-button" onClick={askWhy}>Warum?</button>}</div>}
  </section>;
}
