import React, { useState } from 'react';
import { Activity, ArrowRight, BookOpen, ChevronRight, Gauge, Layers3, List, Maximize2, Minimize2, Play, Target } from 'lucide-react';
import { overview } from '../training/position.mjs';
import { hasMate, summarize } from '../training/session.mjs';
import { german, pathTo } from '../chess/model.mjs';
import { OPENINGS } from '../training/library.mjs';
import { IconButton, SelectField, message, scoreText } from './ui.jsx';

const SOURCE = { masters: 'Meisterpartien', lichess: 'Gewertete Lichess-Partien' };
const SPEEDS = [['rapid','Rapid'], ['blitz','Blitz'], ['classical','Klassisch'], ['bullet','Bullet'], ['','Alle']];
const RATINGS = ['', '1000', '1200', '1400', '1600', '1800', '2000', '2200', '2500'];
const countGames = row => row.white + row.draws + row.black;
const formatCount = value => value.toLocaleString('de-DE');

function averageText(summary) {
  return summary.average == null ? 'Mattvarianten' : 'Ø ' + summary.average + ' cp Verlust';
}

function lossText(row) {
  if (hasMate(row)) return row.loss >= 90 ? 'Mattfehler' : 'Mattlinie';
  return '−' + (row.loss/100).toFixed(2).replace('.',',');
}

function EvaluationChart({ annotations, onNavigate, onPractice, run, reviewSide, notation }) {
  const values = annotations.map(row => row.position.lines[0]?.score).map(score => !score ? 0
    : score.type === 'mate' ? Math.sign(score.value) * 500 : Math.max(-500, Math.min(500, score.value)));
  if (!values.length) return null;
  const own = annotations.filter(row => row.side === reviewSide || reviewSide === 'both');
  const result = summarize(own);
  const coordinates = values.map((value, index) => [10 + 260 * index / Math.max(1, values.length - 1),36 - value / 19]);
  const points = coordinates.join(' ');
  return <div className="eval-chart">
    <p className="summary-text">{result.count} Züge · {result.errors} Fehler · {result.count ? averageText(result) : '–'}</p>
    <svg viewBox="0 0 280 72" aria-label="Verlauf der Stellungsbewertung">
      <line x1="0" x2="280" y1="36" y2="36" stroke="#43515e" strokeDasharray="3 4" />
      <polyline points={'10,36 ' + points + ' 270,36'} fill="#74d2b826" />
      <polyline points={points} fill="none" stroke="#74d2b8" strokeWidth="1.8" />
      {annotations.map((row,i) => row.loss >= 90 && (row.side === reviewSide || reviewSide === 'both') &&
        <circle key={row.id} cx={coordinates[i][0]} cy={coordinates[i][1]} r="3" fill="#edb278" />)}
    </svg>
    <div className="mistake-list">{own.filter(row => row.loss >= 90).sort((a,b) => b.loss - a.loss).map(row =>
      <div key={row.id}><button className="text-button" onClick={() => onNavigate(row.parent)} title="Stellung vor dem Fehler ansehen">
        {notation(run.tree.nodes[row.id]?.san)} · {lossText(row)}
      </button><button className="tool" onClick={() => onPractice(row)}>Selbst lösen</button></div>)}</div>
  </div>;
}

function LiveChart({ run, onNavigate, notation }) {
  const path = [0,...pathTo(run.tree,run.tip)];
  const data = path.flatMap((id,index) => {
    const score = run.evaluations?.[id];
    if (!score) return [];
    const amount = score.type === 'mate' ? Math.sign(score.value) : Math.tanh(score.value/300);
    return [{ id, score, x: 5+290*index/Math.max(1,path.length-1), y: 29-24*amount }];
  });
  if (data.length < 2) return null;
  const points = data.map(d => d.x+','+d.y).join(' ');
  return <div className="live-chart">
    <svg role="img" aria-label="Bewertungsverlauf aus Sicht von Weiß" viewBox="0 0 300 58">
      <path d="M0 29H300" stroke="#616c70" strokeDasharray="3,4"/>
      <polygon points={data[0].x+',29 '+points+' '+data.at(-1).x+',29'} fill="#b4e3bf19"/>
      <polyline points={points} fill="none" stroke="var(--accent)" strokeLinejoin="round" strokeWidth="1.7" />
      {data.map(({id,x,y,score}) => <g key={id} onClick={() => onNavigate(id)}>
        <title>{(id ? notation(run.tree.nodes[id].san) : 'Start')+' · '+scoreText(score)}</title>
        <circle cx={x} cy={y} r={id===run.cursor ? 3.8 : 2} fill={run.scores?.[id]?.loss>=90 ? '#ff9385' : 'var(--accent)'}/>
        <circle cx={x} cy={y} r={Math.min(11,145/data.length)} fill="transparent"/>
      </g>)}
    </svg>
  </div>;
}

function MoveList({ run, notation, onNavigate }) {
  const main = pathTo(run.tree, run.tip);
  const mainIds = new Set(main);
  const [, color, , , , full] = run.tree.origin.split(' ');
  const start = (Number(full) - 1) * 2 + Number(color === 'b');
  const lines = [];
  main.forEach((id, index) => {
    const ply = start + index;
    const turn = Math.floor(ply / 2);
    if (lines.at(-1)?.turn !== turn) lines.push({ turn });
    lines.at(-1)[ply % 2 ? 'black' : 'white'] = id;
  });
  const marker = id => {
    const analysis = run.scores?.[id] || run.annotations?.find(row => row.id === id);
    const loss = analysis?.loss;
    if (loss == null) return null;
    return <i aria-hidden="true" className={'move-rating ' + (loss >= 90 ? 'bad' : loss >= 35 ? 'weak' : 'fine')}
      title={hasMate(analysis) ? lossText(analysis) : Math.round(loss) + ' Centipawns Verlust'}>{loss >= 170 ? '??' : loss >= 90 ? '?' : loss >= 35 ? '?!' : '✓'}</i>;
  };
  const button = (id, alternate = false) => id ? <button type="button" className={run.cursor === id ? 'current' : ''}
    aria-current={run.cursor === id ? 'step' : undefined} onClick={() => onNavigate(id)}
    title={alternate ? 'Nebenvariante ansehen' : undefined}>{notation(run.tree.nodes[id].san)}{marker(id)}</button> : <span aria-hidden="true">—</span>;
  const branches = run.tree.nodes.flatMap((node, id) => id && !mainIds.has(id) ? [id] : []);

  return <div className="moves-list">
    <table aria-label="Zugliste">
      <thead><tr><th scope="col" aria-label="Zugnummer">#</th><th scope="col">Weiß</th><th scope="col">Schwarz</th></tr></thead>
      <tbody>
        {lines.map(row => <tr className="move-row" key={row.turn}><th scope="row">{row.turn + 1}.</th>
          <td>{button(row.white)}</td><td>{button(row.black)}</td></tr>)}
      </tbody>
    </table>
    {!lines.length && <p className="small-note">Deine Züge erscheinen hier.</p>}
    {!!branches.length && <div className="branches"><small>Nebenvarianten</small>
      {branches.map(id => <React.Fragment key={id}>{button(id, true)}</React.Fragment>)}
    </div>}
  </div>;
}

function EnginePanel({ analysis, pending, hiddenHints, notation, wdl, onPv, turn, deepen, onHover, analysisError, botTurn }) {
  const best = analysis?.lines?.[0];
  const turnLabel = turn==='w' ? 'Weiß' : 'Schwarz';
  const position = overview(best?.score);
  const evalWdl = analysis?.lines?.[0]?.wdl;
  return <section className="panel engine-panel">
    <div className="panel-title"><Gauge size={17} aria-hidden="true" /><div><h2>Stellungsanalyse</h2>
      <p>{hiddenHints ? 'Hinweise ausgeblendet' : pending ? 'Stockfish rechnet …' : analysis?.depth ? 'Stockfish 19 · Tiefe ' + analysis.depth : 'Stockfish 19'}</p></div>
    </div>
    {!hiddenHints && best && <div className="position-glance">
      <div><small>{turnLabel} am Zug</small><strong>{position}</strong></div>
      <button className="tool" title="Mindestens drei Sekunden rechnen" disabled={pending || botTurn} onClick={deepen}>Tiefer prüfen</button>
    </div>}
    {!hiddenHints && analysisError && <p className="engine-failure" role="alert">{analysisError} <button className="text-button" onClick={deepen}>Erneut prüfen</button></p>}
    {hiddenHints ? null : <div className="engine-lines" aria-label="Beste Züge">
      {analysis?.lines?.length ? analysis.lines.map((line, index) =>
        <button type="button" className="pv-row" key={line.rank} onMouseEnter={()=>onHover(line.uci[0])} onMouseLeave={()=>onHover(null)}
          onFocus={()=>onHover(line.uci[0])} onBlur={()=>onHover(null)} onClick={() => onPv(line.uci)} title="Variante am Brett ansehen">
          <strong className={index === 0 ? 'primary-score' : ''}>{scoreText(line.score)}</strong>
          <span><b>{notation(line.san[0])}</b> {line.san.slice(1, 6).map(notation).join(' ')}</span><ChevronRight size={13} />
        </button>
      ) : <p className="small-note engine-placeholder">{analysis?.terminal?.text || (botTurn ? 'Gegenzug abwarten …' : pending ? 'Berechne die besten Antworten …' : 'Bereit für eine neue Stellung.')}</p>}
      {best && <div className="engine-key"><span>+ Weiß &nbsp; − Schwarz</span><span>Zum Nachspielen anklicken</span></div>}
      {wdl && evalWdl && <div className="wdl" title="Stockfish-Schätzung aus Sicht von Weiß">W {evalWdl[0] / 10}% · R {evalWdl[1] / 10}% · V {evalWdl[2] / 10}%</div>}
    </div>}
  </section>;
}

function OpeningExplorer({ account, connect, explore, input, notation, onPv, hiddenHints }) {
  const [source, setSource] = useState(account ? 'lichess' : 'masters');
  const [speed, setSpeed] = useState('rapid');
  const [rating, setRating] = useState('');
  const [response, setResponse] = useState(null);
  const [pendingKey, setPendingKey] = useState(null);
  const needsAccount = source === 'lichess' && !account;
  const key = JSON.stringify([input, source, source === 'lichess' ? [speed, rating] : null]);
  const result = response?.key === key ? response.result : null;
  const error = response?.key === key ? response.error : null;

  async function search() {
    setPendingKey(key);
    setResponse(null);
    try {
      const result = await explore({ source, speed, rating });
      setResponse({ key, result });
    } catch (reason) { setResponse({ key, error: message(reason) }); }
    finally { setPendingKey(null); }
  }

  return <div className="tab-content opening-explorer">
    <SelectField label="Datenquelle" value={source} onChange={setSource}>{Object.entries(SOURCE).map(([id,label]) => <option value={id} key={id}>{label}</option>)}</SelectField>
    {source === 'lichess' && <div className="field-pair">
      <SelectField label="Tempo" value={speed} onChange={setSpeed}>{SPEEDS.map(([id,label]) => <option key={id} value={id}>{label}</option>)}</SelectField>
      <SelectField label="Rating" value={rating} onChange={setRating}>{RATINGS.map(value => <option key={value} value={value}>{value || 'Alle'}</option>)}</SelectField>
    </div>}
    {hiddenHints ? <p className="small-note">Aktiviere Analysehilfen, um Fortsetzungen zu sehen.</p> : needsAccount
      ? <button type="button" className="tool" onClick={connect}>Lichess verbinden</button>
      : <button type="button" className="tool" disabled={pendingKey !== null} onClick={search}>
          {pendingKey !== null ? 'Suche läuft …' : 'Stellung im Explorer suchen'}
        </button>}
    {error && <p className="small-note" role="status">{error}</p>}
    {!hiddenHints && !needsAccount && result && <div className="explorer-results">
      <p>{formatCount(countGames(result))} Partien in dieser Stellung{result.cached ? ' · Cache' : ''}</p>
      {result.moves?.map(row => <button type="button" key={row.uci} className="pv-row" onClick={() => onPv([row.uci])}>
        <strong>{notation(row.san)}</strong><span>{formatCount(countGames(row))} Partien
          {!!countGames(row) && <i className="outcomes" title={[row.white,row.draws,row.black].join(' / ') + ' · Weiß / Remis / Schwarz'}>
            {[row.white,row.draws,row.black].map((n,i) => <i key={i} style={{width:100*n/countGames(row)+'%'}} />)}
          </i>}</span><ChevronRight size={13} />
      </button>)}
    </div>}
  </div>;
}

export default function Side({ quickLine, opening, turn, botTurn, deepen, onHover, analysisError, round, reviewSide, setReviewSide, reviewing, onPractice, summary, rows, newGame, run, settings, analysis, pending, feedback, hiddenHints, focused, onFocus,
  onNavigate, onPv, showSettings, newTraining, mixed, account, connect, input, explore, cancel, busy, onReview }) {
  const [tab, setTab] = useState('moves');
  React.useEffect(() => { setTab('moves'); }, [run.started]);
  const notation = value => settings.notation === 'de' ? german(value) : value;
  const engine = <EnginePanel {...{turn,botTurn,deepen,onHover,analysisError}} analysis={analysis} pending={pending} hiddenHints={hiddenHints} notation={notation} wdl={settings.wdl} onPv={onPv} />;

  return <aside className="side" aria-label="Partie und Analyse">
    {round}
    {feedback}
    <section className="panel side-tabs">
      <div className="side-heading"><h2>Partie</h2><span className="spacer"/>{!!summary.count && !hiddenHints && <small>{summary.count} bewertet · {summary.errors} Fehler</small>}
        <IconButton icon={focused ? Minimize2 : Maximize2} active={focused} label={focused ? 'Zugliste verkleinern' : 'Zugliste vergrößern'} onClick={onFocus} />
      </div>
      <div className="panel-tabs">{[['moves', List, 'Züge'], ['analysis', Activity, 'Auswertung'], ['opening', BookOpen, 'Eröffnung'], ['training', Target, 'Training']].map(([id, Icon, text]) =>
        <button type="button" aria-pressed={tab === id} className={tab === id ? 'is-active' : ''} key={id} onClick={() => setTab(id)}><Icon size={15} />{text}</button>)}</div>
      {tab === 'moves' && <MoveList run={run} notation={notation} onNavigate={onNavigate} />}
      {tab==='moves' && !run.tip && run.mode==='train' && !hiddenHints && !run.bookTree &&
        <div className="quick-lines"><strong>Eine Linie üben</strong>
        {OPENINGS[opening].lines.slice(0,3).map(line=><button key={line.name} onClick={()=>quickLine(line.name)}>
          <BookOpen size={15}/><span>{line.name}</span><small>{line.moves.split(' ').length} Halbzüge</small><ChevronRight size={14}/></button>)}</div>}
      {tab === 'analysis' && <div className="tab-content analysis-tab">
        {hiddenHints ? <p className="muted">Hinweise ausgeblendet</p> : <>
        {run.gameId && <SelectField label="Züge auswerten für" value={reviewSide} onChange={setReviewSide}>
          <option value="w">Weiß</option><option value="b">Schwarz</option><option value="both">Beide Seiten</option>
        </SelectField>}
        {run.gameId && <div className="inline-buttons">
          <button type="button" className="tool" disabled={Boolean(busy)} onClick={() => onReview(false)}><Activity size={14} /> Eröffnung prüfen</button>
          <button type="button" className="tool" disabled={Boolean(busy)} onClick={() => onReview(true)}>Ganze Partie</button>
          {reviewing && <button type="button" className="text-button" onClick={cancel}>Abbrechen</button>}
        </div>}
        {busy && <p className="muted">{busy}</p>}
        {run.annotations?.length > 0 ? <EvaluationChart {...{ run, notation, reviewSide, onPractice, onNavigate }} annotations={run.annotations}/> :
          rows.length ? <><p className="summary-text">{summary.count} Züge · {averageText(summary)}</p>
          <div className="mistake-list">{rows.map(row => <div key={row.id}>
            <button className="text-button" onClick={() => onNavigate(row.id)}>{notation(run.tree.nodes[row.id].san)}</button>
            <span>{row.loss >= 90 ? 'Fehler' : row.loss >= 35 ? 'Ungenau' : 'Guter Zug'} · {lossText(row)}</span>
          </div>)}</div></> : <p className="muted">{run.gameId ? 'Wähle die Eröffnung oder die gesamte Partie.' : 'Sobald Stockfish einen Zug bewertet hat, erscheint er hier.'}</p>}
        </>}
      </div>}
      {tab === 'training' && <div className="tab-content">
        <div className="opening-summary"><strong>{OPENINGS[opening].name}</strong>{!hiddenHints && <span>{OPENINGS[opening].notation}</span>}</div>
        <div className="session-actions"><button className="tool" onClick={newGame}>Partie einrichten</button><button type="button" className="primary" onClick={newTraining}><Play size={16}/> Eröffnung üben</button>
          <button type="button" className="tool" onClick={mixed}><Layers3 size={15} /> Gemischte Session</button>
          <button type="button" className="text-button" onClick={showSettings}>Trainingseinstellungen <ArrowRight size={14} /></button></div>
      </div>}
      {tab === 'opening' && <OpeningExplorer {...{ account, connect, explore, input, notation, onPv, hiddenHints }} />}
    </section>
    {tab === 'moves' && !hiddenHints && <LiveChart {...{ run, notation, onNavigate }} />}
    {(tab === 'moves' || tab === 'analysis') && engine}
  </aside>;
}
