import React, { useState } from 'react';
import { ArrowRight, BarChart3, BookOpen, Brain, CheckCircle2, ChevronRight, Clock3, Database, Download, FileUp, FolderOpen, Layers3, Link2, Puzzle, RotateCcw, Target } from 'lucide-react';
import { lineOptions, practiceSet } from '../training/session.mjs';
import { OPENINGS } from '../training/library.mjs';
import { Modal, NumberField, SelectField, message } from './ui.jsx';

const DATE = new Intl.DateTimeFormat('de-DE', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const MOTIFS = { '': 'Alle Motive', fork: 'Gabel', pin: 'Fesselung', mate: 'Matt', discoveredAttack: 'Abzugsangriff', endgame: 'Endspiel', sacrifice: 'Opfer' };
const OPENING_TAGS = { '': 'Alle Eröffnungen', Italian_Game: 'Italienische Partie', French_Defense: 'Französisch', Sicilian_Defense: 'Sizilianisch', Ruy_Lopez: 'Spanisch', Queens_Gambit_Declined: 'Damengambit' };
const KINDS = { partiefehler: 'Eigene Partie', abruf: 'Repertoireabruf', transfer: 'Stellungsverständnis', taktik: 'Taktik', visualisierung: 'Visualisierung' };

export function PuzzleDialog({ loading, stats, filter, setFilter, load, onImport, onClose, busy }) {
  return <Modal title="Taktikaufgaben" onClose={onClose}>
    <div className="fields modal-scroll">
      <p className="muted">{stats.puzzleCount == null ? 'Lokaler Bestand wird gezählt …' : stats.puzzleCount.toLocaleString('de')+' Aufgaben im lokalen Bestand'}</p>
      <div className="field-pair">
        <NumberField label="Rating ab" min={0} max={3500} value={filter.min} onChange={min => setFilter({ min })} />
        <NumberField label="Rating bis" min={0} max={3500} value={filter.max} onChange={max => setFilter({ max })} />
      </div>
      <SelectField label="Motiv" value={filter.theme} onChange={theme => setFilter({ theme })}>
        {Object.entries(MOTIFS).map(([id,label]) => <option key={id} value={id}>{label}</option>)}
      </SelectField>
      <SelectField label="Eröffnung" value={filter.opening} onChange={opening => setFilter({ opening })}>
        {Object.entries(OPENING_TAGS).map(([id,label]) => <option key={id} value={id}>{label}</option>)}
      </SelectField>
      <button className="tool" onClick={onImport} disabled={Boolean(busy)}><Download size={15} /> Lichess-CSV oder CSV.ZST importieren</button>
      {busy && <p className="muted">{busy}</p>}
    </div>
    <div className="modal-footer"><span>Aufgaben werden offline gelöst.</span><button className="primary" disabled={loading || filter.min > filter.max} onClick={load}><Puzzle size={15} /> {loading ? 'Suche läuft …' : filter.min > filter.max ? 'Ratingbereich prüfen' : 'Aufgabe laden'}</button></div>
  </Modal>;
}

function Blank({ icon: Icon, children }) {
  return <div className="blank"><Icon size={28} strokeWidth={1.35} /><p>{children}</p></div>;
}

export function LibraryView({ stats, games, account, importFile, paste, open, onSync, showSettings, start, settings, loadOpening, savedGames, busy }) {
  const [query, setQuery] = useState('');
  const [openingId, setOpeningId] = useState(settings.opening);
  const [results,setResults] = useState(null);
  const local = games.filter(game => [game.source,...Object.values(game.headers || {})].join(' ').toLowerCase().includes(query.trim().toLowerCase()));
  const visible = results?.query === query ? results.games : local;
  React.useEffect(() => {
    setResults(null);
    if (!query.trim() || stats.gameCount <= games.length) return;
    let active = true;
    const timer = setTimeout(() => window.atelier.searchGames(query).then(rows => {
      if (active) setResults({query,games:rows});
    }).catch(() => { if (active) setResults({ query,games:local,error:true }); }),160);
    return () => {active = false; clearTimeout(timer);};
  },[query,games,stats.gameCount]);
  return <main className="page library-view">
    <div className="page-heading"><div><h1>Bibliothek</h1><p>Deine Partien und Eröffnungen an einem Ort.</p></div>
      <div className="inline-buttons"><button className="tool" onClick={paste}><FolderOpen size={16}/> PGN oder FEN</button>
        <button className="primary" onClick={importFile}><FileUp size={17}/> PGN-Datei importieren</button></div></div>
    <section className="panel data-coverage" aria-label="Lichess-Datenbestand">
      <header><h2>Lichess-Daten</h2><span>{account ? 'Konto verbunden' : 'Meisterexplorer frei verfügbar'}</span></header>
      <dl>
        <div><dt>Taktikaufgaben offline</dt><dd>{stats.puzzleCount?.toLocaleString('de-DE') ?? 'Wird gezählt …'}</dd>
          {stats.puzzleCatalog?.snapshot && <small>Export vom {new Date(stats.puzzleCatalog.snapshot + 'T12:00:00').toLocaleDateString('de-DE')}</small>}</div>
        <div><dt>Eigene Lichess-Partien</dt><dd>{(stats.lichessGames ?? 0).toLocaleString('de-DE')}</dd>
          <small>{stats.lichessSync ? 'Abruf am ' + new Date(stats.lichessSync).toLocaleDateString('de-DE') : 'Konto für Import verbinden'}</small></div>
        <div><dt>Explorer-Abfragen im Cache</dt><dd>{(stats.explorerPositions ?? 0).toLocaleString('de-DE')}</dd>
          <small>Neue Stellungen werden online abgefragt</small></div>
      </dl>
    </section>
    <div className="library-grid">
      <section className="panel library-panel">
        <div className="panel-title"><span className="module-icon"><Database size={18}/></span><div><h2>Deine Partien</h2><p>{(stats.gameCount ?? games.length).toLocaleString('de-DE')} lokal gespeichert{stats.gameCount > games.length ? query.trim() ? ' · bis zu 200 Treffer' : ' · neueste ' + games.length : ''}</p></div>
          <div className="spacer"/><button className="tool" disabled={Boolean(busy)} onClick={account ? onSync : showSettings}><Link2 size={15}/>{account ? 'Lichess abrufen' : 'Lichess verbinden'}</button>
        </div>
        {busy && <p className="small-note">{busy}</p>}
        {!!games.length && <input className="game-search" type="search" aria-label="Partien durchsuchen" placeholder="Spieler, Eröffnung oder Datum" value={query} onChange={event => setQuery(event.target.value)} />}
        {results?.error && <p className="small-note">Die Suche ist gerade auf die neuesten Partien begrenzt.</p>}
        {visible.length ? <div className="game-list">{visible.map(game => <button key={game.id} className="game-row" onClick={() => open(game.id)}>
          <div><strong>{game.headers.White || 'Weiß'} – {game.headers.Black || 'Schwarz'}</strong>
            <small>{[game.headers.Date, game.headers.Opening || game.headers.Event, game.source].filter(Boolean).join(' · ')}</small></div>
          <span>{game.analyzed && 'Analysiert · '}{game.headers.Result || '—'}</span><ChevronRight size={16}/>
        </button>)}</div> : <Blank icon={FolderOpen}>{games.length ? 'Keine Partie passt zu dieser Suche.' : 'Importiere eine abgeschlossene Partie, um sie am Brett zu analysieren.'}</Blank>}
      </section>
      <section className="panel library-panel">
        <div className="panel-title"><span className="module-icon"><BookOpen size={18}/></span><div><h2>Eröffnungsrepertoire</h2><p>Vorlagen und gespeicherte Varianten</p></div></div>
        <div className="repertoire-browser">
          <SelectField label="Eröffnung gezielt üben" value={openingId} onChange={setOpeningId}>
            {Object.entries(OPENINGS).map(([id,o]) => <option key={id} value={id}>{o.name}</option>)}
          </SelectField>
          {OPENINGS[openingId].lines.map(line => {
            const row = stats.breakdown.find(entry => entry.kind === 'abruf' && entry.topic === line.name);
            return <button key={line.name} className="game-row" onClick={() => start('train', {options: { ...lineOptions(openingId,line.name), help:true }})}>
              <div><strong>{line.name}</strong><small>{line.moves.split(' ').length} Halbzüge{row ? ' · ' + row.independent + ' von ' + row.attempts + ' ohne Hilfe' : ''}</small></div>
              <span>Abruf</span><ArrowRight size={16}/>
            </button>;
          })}
        </div>
        <h3 className="list-heading">Gemischte Varianten</h3>
        <div className="game-list">{Object.entries(OPENINGS).map(([id, opening]) => <button className="game-row" key={id} onClick={() => {
          start('train', { opening: id, weights: id === settings.opening ? settings.weights : {} });
        }}>
          <div><strong>{opening.name}</strong><small>{opening.notation}</small></div>
          <span>{opening.lines.length} Varianten</span><ArrowRight size={16}/>
        </button>)}</div>
        <div className="game-list repertory-list">{savedGames.map(item =>
          <button key={item.id} className="game-row" onClick={() => loadOpening(item.id)}><div><strong>{item.name}</strong><small>Eigenes Repertoire</small></div><ChevronRight size={16}/></button>)}</div>
      </section>
    </div>
  </main>;
}

function RatingChart({ ratings }) {
  const relevant = ratings.filter(series => ['Blitz', 'Rapid', 'Classical', 'Bullet'].includes(series.name) && series.points?.length > 1);
  if (!relevant.length) return <Blank icon={BarChart3}>Der Ratingverlauf erscheint nach der Lichess-Synchronisierung.</Blank>;
  return <div className="rating-lines">
    {relevant.map(series => {
      const points = series.points.slice(-80);
      const scores = points.map(row => row[3]);
      const low = Math.min(...scores), high = Math.max(...scores);
      const shape = scores.map((score, i) => (8 + 284 * i / (scores.length - 1)) + ',' + (55 - 48 * (score - low) / Math.max(1, high - low))).join(' ');
      return <div key={series.name}><span>{series.name} <strong>{scores.at(-1)}</strong></span>
        <svg viewBox="0 0 300 62" aria-label={'Ratingverlauf ' + series.name}><polyline points={shape} stroke="#7ad5ba" strokeWidth="2" fill="none" /></svg>
      </div>;
    })}
  </div>;
}

function PracticeChart({daily=[]}) {
  const [span,setSpan]=useState(7);
  const [date,setDate]=useState('');
  const days = Array.from({length:span},(_,i)=>{
    const d=new Date(); d.setHours(12,0,0,0);d.setDate(d.getDate()+i-span+1);
    const key=[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
    const info=daily.find(row=>row.day===key) || {attempts:0,independent:0,assisted:0};
    return {...info,key,short:d.toLocaleDateString('de-DE',{weekday:'short'}),long:d.toLocaleDateString('de-DE',{day:'numeric',month:'short'})};
  });
  const selected=days.find(d=>d.key===date)||days.at(-1);
  const high=Math.max(1,...days.map(d=>d.attempts));
  return <section className="training-chart panel" aria-label="Trainingsverlauf">
    <div className="chart-head"><h2>Training pro Tag</h2><div>{[7,30].map(n=><button key={n} aria-pressed={span===n} onClick={()=>{setDate('');setSpan(n)}}>{n} Tage</button>)}</div></div>
    <div className="chart-days">{days.map((d,i)=><button type="button" className="chart-day" key={d.key} aria-pressed={d.key===selected.key}
      aria-label={d.long+' · '+d.attempts+' Versuche'} onClick={()=>setDate(d.key)} onFocus={()=>setDate(d.key)}>
      <span className="chart-track">
        <i style={{height:100*d.independent/high+'%'}}/>
        <i style={{height:100*d.assisted/high+'%'}}/>
        <i style={{height:100*(d.attempts-d.assisted-d.independent)/high+'%'}}/>
      </span>
      <small>{span===7 ? d.short : i%5===0 || i===29 ? Number(d.key.slice(-2)) : ''}</small>
    </button>)}</div>
    <div className="chart-values" aria-live="polite">
      <b>{selected.long} · {selected.attempts} {selected.attempts===1?'Versuch':'Versuche'}</b>
      <span>{selected.independent} ohne Hilfe</span><span>{selected.assisted} mit Hilfe</span><span>{selected.attempts-selected.assisted-selected.independent} verfehlt</span>
    </div>
  </section>;
}

export function ProgressView({ stats, reviews, review, games, mixed }) {
  const total = stats.breakdown.reduce((sum,row) => sum + row.attempts, 0);
  const own = stats.breakdown.reduce((sum,row) => sum + row.independent, 0);
  const [next,...further] = practiceSet(reviews);
  const cards = [
    { icon: Target, name: 'Versuche', value: total },
    { icon: CheckCircle2, name: 'Ohne Hilfe', value: total ? Math.round(100 * own / total) + '%' : '—' },
    { icon: Clock3, name: 'Jetzt fällig', value: stats.due },
    { icon: Layers3, name: 'Partien', value: stats.gameCount ?? games.length },
  ];
  return <main className="page progress-view">
    <div className="page-heading"><div><h1>Fortschritt</h1><p>Was du abrufen kannst und was in neuen Stellungen funktioniert.</p></div>
      <button className="primary" onClick={next ? () => review(next, false, further) : mixed}>
        <RotateCcw size={16}/> {further.length ? (further.length + 1) + ' Stellungen üben' : stats.due ? 'Fällige Stellung üben' : next ? 'Schwachstelle üben' : 'Training starten'}</button></div>
    {next && <button className="next-review" onClick={() => review(next)}>
      <RotateCcw size={19}/><span><small>{next.due <= Date.now() ? 'Jetzt fällig' : 'Noch unsicher'} · {KINDS[next.payload.kind]}</small>
      <strong>{MOTIFS[next.payload.topic] || next.payload.topic}</strong></span><ArrowRight size={18}/></button>}
    <div className="stat-grid">{cards.map(({icon: Icon,name,value}) => <div key={name} className="panel stat"><Icon size={18}/><span>{name}</span><strong>{value}</strong></div>)}</div>
    <PracticeChart daily={stats.daily}/>
    <div className="library-grid">
      <section className="panel library-panel"><div className="panel-title"><span className="module-icon"><Brain size={18}/></span><div><h2>Kompetenzbereiche</h2><p>Nach Aufgabentyp und Thema</p></div></div>
        {stats.breakdown.length ? stats.breakdown.map((row,id) => <div className="skill-row" key={id}>
          <div><strong>{MOTIFS[row.topic] || row.topic}</strong><small>{KINDS[row.kind] || row.kind} · {row.independent}/{row.attempts} ohne Hilfe{row.attempts < 5 ? ' · vorläufig' : ''}</small></div>
          <div className="meter" aria-label={row.independent + ' Versuche ohne Hilfe'}><i style={{width: 100 * row.independent / row.attempts + '%'}}/></div></div>)
          : <Blank icon={Target}>Trainiere eine Variante oder löse eine Taktikaufgabe, um hier deinen Verlauf zu sehen.</Blank>}
      </section>
      <section className="panel library-panel"><div className="panel-title"><span className="module-icon"><Clock3 size={18}/></span><div><h2>Wiederholungen</h2><p>Nach nächstem Termin</p></div></div>
        {reviews.some(item => item.payload.input || item.payload.puzzle) ?
          <div className="game-list">{reviews.filter(item => item.payload.input || item.payload.puzzle).map(item =>
            <button key={item.id} className="game-row" onClick={() => review(item)}>
              <div><strong>{MOTIFS[item.payload.topic] || item.payload.topic}</strong><small>{KINDS[item.payload.kind] || item.payload.kind} · Stufe {item.box}{item.payload.input?.moves?.length ? ' · nach ' + item.payload.input.moves.length + (item.payload.input.moves.length === 1 ? ' Halbzug' : ' Halbzügen') : ''}</small></div>
              <span>{item.due <= Date.now() ? 'Fällig' : DATE.format(item.due)}</span><ChevronRight size={16}/>
            </button>)}</div> : <Blank icon={Clock3}>Gespeicherte Fehlerstellungen und Übungen tauchen hier auf.</Blank>}
      </section>
      {!!stats.ratings?.length && <section className="panel library-panel"><div className="panel-title"><span className="module-icon"><BarChart3 size={18}/></span><div><h2>Lichess-Rating</h2><p>Nach Spieltempo</p></div></div>
        <RatingChart ratings={stats.ratings} />
      </section>}
    </div>
  </main>;
}
