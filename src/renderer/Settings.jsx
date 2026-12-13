import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Bookmark, Check, ChevronDown, ChevronRight, Crosshair, Database, Download, Gauge, Link2, MessageSquare, Monitor, Search, Target } from 'lucide-react';
import { DEFAULT_SETTINGS, OPENINGS } from '../training/library.mjs';
import { message } from './ui.jsx';
import { TutorConnection } from './Tutor.jsx';
import './settings.css';

const SECTIONS = [
  { id: 'training', title: 'Training', icon: Target, description: 'Eröffnungen, Spielstärke und Hilfen für deine Übungen.', fields: ['Eröffnung', 'Deine Farbe', 'Spielstärke', 'Gegnerische Antworten', 'Varianten gewichten', 'Eröffnungstiefe', 'Dauer', 'Analysehilfen im Training', 'Brett in der Übung ausblenden', 'Züge vorlesen'] },
  { id: 'templates', title: 'Vorlagen', icon: Bookmark, description: 'Gespeicherte Einstellungen für deine nächste Session.', fields: [] },
  { id: 'tutor', title: 'Tutor', icon: MessageSquare, description: 'Wähle, wer deine Fragen zur Stellung beantwortet.', fields: ['ChatGPT', 'Stockfish-Hinweise', 'Antwortlänge', 'Voice-Tutor'] },
  { id: 'engine', title: 'Stockfish', icon: Gauge, description: 'Bestimme, wie viel Zeit und Rechenleistung die Analyse bekommt.', fields: ['Suchtiefe', 'Rechenzeit', 'Threads', 'Hash', 'Kandidatenzüge'] },
  { id: 'appearance', title: 'Darstellung', icon: Monitor, description: 'Passe Brett und Ansichten an dein Training an.', fields: ['Tutor links', 'Varianten rechts', 'Arbeitsfläche', 'Bewertungsleiste', 'Zugnotation', 'Lautstärke der Zugtöne', 'Controller-Vibration'] },
  { id: 'data', title: 'Daten & Konten', icon: Database, description: 'Lichess verbinden und deine Trainingsdaten sichern.', fields: ['Lichess-Account', 'Sicherung erstellen'] },
];

const COLORS = [
  ['sage', 'Salbeigrün', '#e4e6d3', '#75927f'],
  ['blue', 'Schieferblau', '#d8e2e8', '#657f98'],
  ['wood', 'Warmes Holz', '#ead7ba', '#ae8264'],
];
const SEED_ELO = [800, 1000, 1200, 1400, 1600, 1800, 2100, 2400, 2700, 3000];

function Group({ title, children }) {
  return <section className="settings-group"><h3>{title}</h3><div className="settings-group-body">{children}</div></section>;
}

function Row({ label, description, children }) {
  return <div className="settings-row" data-setting={label}>
    <div><strong>{label}</strong>{description && <p>{description}</p>}</div>
    <div className="settings-control">{children}</div>
  </div>;
}

function Picker({ label, description, value, options, onChange }) {
  return <Row label={label} description={description}><div className="settings-select select-wrap">
    <select aria-label={label} value={value} onChange={event => onChange(event.target.value)}>
      {options.map(([id,text]) => <option value={id} key={id}>{text}</option>)}
    </select><ChevronDown size={14} /></div></Row>;
}

function Choice({ label, description, value, options, onChange }) {
  return <Row label={label} description={description}><div className="settings-segment" role="group" aria-label={label}>
    {options.map(([id, text]) => <button key={id} type="button" aria-pressed={id === value} onClick={() => onChange(id)}>{text}</button>)}
  </div></Row>;
}

function Switch({ label, description, checked, onChange }) {
  return <Row label={label} description={description}>
    <label className="toggle settings-toggle">
      <input aria-label={label} role="switch" type="checkbox" checked={Boolean(checked)} onChange={event => onChange(event.target.checked)} />
      <span className="switch" aria-hidden="true" />
    </label>
  </Row>;
}

function Slider({ label, description, value, min, max, step = 1, unit = '', onChange }) {
  return <Row label={label} description={description}>
    <div className="settings-slider">
      <input type="range" aria-label={label} aria-valuetext={String(value) + (unit ? ' ' + unit : '')} value={value}
        min={min} max={max} step={step} onChange={event => onChange(Number(event.target.value))} />
      <output>{value}{unit ? ' ' + unit : ''}</output>
    </div>
  </Row>;
}

function TrainingSettings({ settings, set }) {
  const opening = OPENINGS[settings.opening];
  return <>
    <Group title="Eröffnung und Gegner">
      <Picker label="Eröffnung" value={settings.opening} options={Object.entries(OPENINGS).map(([id, entry]) => [id, entry.name])}
        onChange={opening => set({ opening, weights: {} })} />
      <Choice label="Deine Farbe" value={settings.side} options={ [['w','Weiß'],['b','Schwarz']] } onChange={side => set({ side })} />
      <Picker label="Spielstärke" description="Richtwert für Stockfish im freien Spiel." value={settings.elo}
        options={[...new Set([...SEED_ELO, settings.elo])].sort((a,b) => a-b).map(elo => [elo, elo + ' Elo'])}
        onChange={value => set({ elo: Number(value) })} />
      <Picker label="Gegnerische Antworten" value={settings.answerMix}
        options={ [['book','Gewichtete Eröffnungszüge'],['engine','Freie Stockfish-Suche'],['explorer','Explorer-Häufigkeiten']] }
        onChange={answerMix => set({ answerMix })} />
      {settings.answerMix === 'book' && <details className="settings-weights" data-setting="Varianten gewichten">
        <summary>Varianten gewichten <span>{opening.lines.filter(line => (settings.weights?.[line.name] ?? line.weight) > 0).length} von {opening.lines.length} aktiv</span></summary>
        {opening.lines.map(line =>
        <Slider key={line.name} label={line.name} value={settings.weights?.[line.name] ?? line.weight}
          min={0} max={100} onChange={weight => set({ weights: { ...settings.weights, [line.name]: weight } })} />)}
      </details>}
    </Group>
    <Group title="Ablauf">
      <Slider label="Eröffnungstiefe" value={settings.plies} min={2} max={30} unit="Halbzüge" onChange={plies => set({ plies })} />
      <Slider label="Dauer" description="Bei 0 Minuten läuft die Session ohne Timer." value={settings.minutes}
        min={0} max={120} unit="min" onChange={minutes => set({ minutes })} />
      <Picker label="Wiederholungsfrequenz" value={settings.reviewFrequency}
        options={ [['intensive','Intensiv'],['normal','Normal'],['relaxed','Gelassen']] }
        onChange={reviewFrequency => set({ reviewFrequency })} />
      <Switch label="Analysehilfen im Training" checked={settings.help} onChange={help => set({ help })} />
      <Switch label="Tutor in der Session" checked={settings.tutor} onChange={tutor => set({ tutor })} />
    </Group>
    <Group title="Gemischte Session">
      {Object.entries({ theory: 'Theorie', tactics: 'Taktik', practice: 'Praxis' }).map(([id,label]) =>
        <Slider key={id} label={label} value={settings.mix?.[id] ?? DEFAULT_SETTINGS.mix[id]} min={0} max={100}
          onChange={value => set({ mix: { ...settings.mix, [id]: value } })} />)}
    </Group>
    <Group title="Blindtraining">
      <Switch label="Brett in der Übung ausblenden" checked={settings.blind} onChange={blind => set({ blind })} />
      <Slider label="Halbzüge bis zur Blind-Abfrage" value={settings.blindPlies} min={2} max={30}
        onChange={blindPlies => set({ blindPlies })} />
      <Switch label="Züge vorlesen" checked={settings.speak} onChange={speak => set({ speak })} />
    </Group>
  </>;
}

function TemplatesSettings({ settings, set, onTraining }) {
  const [name, setName] = useState('');
  const [saved, setSaved] = useState('');
  const templates = settings.templates || [];
  const save = event => {
    event.preventDefault();
    const label = name.trim().slice(0, 60);
    if (!label) return;
    const { templates: ignored, ...preferences } = settings;
    set({ templates: [...templates.filter(item => item.name !== label), { name: label, preferences }].slice(-12) });
    setSaved(label); setName('');
  };
  return <>
    <Group title="Gespeicherte Vorlagen">
      {templates.length ? templates.map(item => <Row key={item.name} label={item.name}
        description={OPENINGS[item.preferences.opening]?.name} >
        <button type="button" className="tool" aria-label={item.name + ' laden'} onClick={() => {
          set(item.preferences); onTraining();
        }}>Laden <ChevronRight size={14} /></button>
      </Row>) : <div className="settings-empty">Speichere deine aktuelle Konfiguration, um sie später mit einem Klick zu laden.</div>}
    </Group>
    <Group title="Aktuelle Einstellungen speichern">
      <form className="settings-form" onSubmit={save}>
        <label className="field"><span>Vorlagenname</span><input value={name} onChange={event => setName(event.target.value)} maxLength={60} placeholder="Zum Beispiel Italienisch am Abend" /></label>
        <button className="primary" disabled={!name.trim()}><Bookmark size={15} /> Vorlage speichern</button>
        {saved && <p className="settings-success" role="status"><Check size={14} /> {saved} gespeichert</p>}
      </form>
    </Group>
  </>;
}

function TutorSettings({ settings, set, tutor }) {
  const options = [
    { id: 'chatgpt', title: 'GPT‑6.2 Sol · Medium', details: 'Schachtutor über deinen ChatGPT-Tarif', icon: MessageSquare },
    { id: 'stockfish', title: 'Stockfish-Hinweise · lokal', details: 'Hinweise aus berechneten Varianten', icon: Crosshair },
  ];
  return <>
    <Group title="Tutor-Modus">
      <div className="settings-choice-grid" role="group" aria-label="Tutor-Modus">
        {options.map(({ id, title, details, icon: Icon }) => <button type="button" className="settings-choice" key={id}
          aria-label={title} aria-pressed={settings.tutorProvider === id} onClick={() => set({ tutorProvider: id })}>
          <div className="settings-choice-head"><Icon size={18}/><span className="settings-choice-check"><Check size={12}/></span></div>
          <strong>{title}</strong><small>{details}</small>
        </button>)}
      </div>
    </Group>
    <Group title="Antworten und Sprache">
      <Choice label="Antwortlänge" value={settings.tutorDetail}
        options={ [['brief','Kurz'],['detailed','Ausführlich']] } onChange={tutorDetail => set({ tutorDetail })} />
      <Choice label="Voice-Tutor" value={settings.voiceProvider}
        description="Die deutsche Spracherkennung und die Stimme laufen unter Windows lokal."
        options={ [['stockfish','Schnell · Stockfish'],['tutor','Gewählter Tutor']] } onChange={voiceProvider => set({ voiceProvider })} />
    </Group>
    {settings.tutorProvider === 'chatgpt' && <Group title="ChatGPT-Verbindung">
      <div className="settings-auth"><TutorConnection {...tutor} /></div>
    </Group>}
  </>;
}

function EngineSettings({ settings, set }) {
  return <>
    <Group title="Suchbudget">
      <Choice label="Suchlimit" options={ [['time','Zeit'],['depth','Tiefe']] } value={settings.limit} onChange={limit => set({ limit })} />
      {settings.limit === 'depth' ? <Slider label="Suchtiefe" value={settings.depth} min={6} max={24} unit="Halbzüge" onChange={depth => set({ depth })} />
        : <Slider label="Rechenzeit" value={settings.engineTime} min={100} max={8000} step={50} unit="ms" onChange={engineTime => set({ engineTime })} />}
    </Group>
    <Group title="Analyse und Ressourcen">
      <Slider label="Kandidatenzüge" description="Wie viele Varianten Stockfish gleichzeitig untersucht." value={settings.multiPv}
        min={1} max={5} onChange={multiPv => set({ multiPv })} />
      <Slider label="Threads" value={settings.threads} min={1} max={8} onChange={threads => set({ threads })} />
      <Slider label="Hash" description="Speicher für bereits berechnete Stellungen." value={settings.hash} min={16} max={512}
        step={16} unit="MB" onChange={hash => set({ hash })} />
      <Switch label="Gewinn, Remis und Verlust anzeigen" checked={settings.wdl} onChange={wdl => set({ wdl })} />
    </Group>
  </>;
}

function AppearanceSettings({ settings, set }) {
  return <>
    <Group title="Brettfarben">
      <div className="settings-choice-grid settings-palettes" role="group" aria-label="Brettfarben">
        {COLORS.map(([id,label,light,dark]) => <button type="button" className="settings-choice" key={id}
          aria-label={label} aria-pressed={settings.boardTheme === id} onClick={() => set({ boardTheme: id })}>
          <div className="settings-board-preview" style={{ '--preview-light': light, '--preview-dark': dark }} aria-hidden="true">
            {Array.from({ length: 10 }, (_, index) => <i key={index} className={index % 2 ? 'preview-dark' : ''} />)}
            <img src="./pieces/wN.png" alt=""/>
          </div>
          <div className="settings-choice-label"><strong>{label}</strong><span className="settings-choice-check"><Check size={12}/></span></div>
        </button>)}
      </div>
    </Group>
    <Group title="Zugfeedback">
      <Slider label="Lautstärke der Zugtöne" value={settings.moveVolume} min={0} max={100} unit="%" onChange={moveVolume => set({ moveVolume })} />
      <Switch label="Controller-Vibration" description="Aktiviere einen kompatiblen Controller mit einem Tastendruck."
        checked={settings.moveHaptics} onChange={moveHaptics => set({ moveHaptics })} />
    </Group>
    <Group title="Brett und Seitenleisten">
      <Choice label="Zugnotation" options={ [['de','Deutsch · Sf3'],['en','International · Nf3']] }
        value={settings.notation} onChange={notation => set({ notation })} />
      <Switch label="Bewertungsleiste" checked={settings.showEval} onChange={showEval => set({ showEval })} />
      <Switch label="Zugpfeile" checked={settings.showArrows} onChange={showArrows => set({ showArrows })} />
      <Choice label="Arbeitsfläche" value={settings.workspaceFocus}
        options={ [['balanced','Ausgewogen'],['chat','Tutor breit'],['moves','Züge breit']] }
        onChange={workspaceFocus => set({ workspaceFocus })} />
      <Switch label="Tutor links" checked={settings.showTutor} onChange={showTutor => set({ showTutor })} />
      <Switch label="Varianten rechts" checked={settings.showMoves} onChange={showMoves => set({ showMoves })} />
    </Group>
  </>;
}

function DataSettings({ account, connect, disconnect, backup, tokenPage }) {
  const [token, setToken] = useState('');
  const [info, setInfo] = useState('');
  const [busy, setBusy] = useState(false);
  return <>
    <Group title="Lichess-Account">
      {account ? <Row label={account.username} description="Verbundener Lichess-Account.">
        <button type="button" className="tool" onClick={disconnect}>Verbindung trennen</button>
      </Row> : <form className="settings-form" onSubmit={async event => {
        event.preventDefault(); setBusy(true); setInfo('');
        try { await connect(token.trim()); setToken(''); setInfo('Account verbunden.'); }
        catch (error) { setInfo(message(error)); }
        finally { setBusy(false); }
      }}>
        <p>Persönliche Partien und Community-Statistiken brauchen einen Lichess-Token. Für den Import reichen die Standardberechtigungen.</p>
        <button type="button" className="text-button" onClick={tokenPage}>Token bei Lichess erstellen <ChevronRight size={14} /></button>
        <label className="field"><span>API-Token</span><input type="password" autoComplete="off" value={token} onChange={event => setToken(event.target.value)} /></label>
        <button className="tool" disabled={busy || !token.trim()}><Link2 size={15} /> Lichess verbinden</button>
        {info && <p role="status">{info}</p>}
      </form>}
    </Group>
    <Group title="Lokale Datenbank">
      <Row label="Sicherung erstellen" description="Exportiert Partien und Trainingsverlauf als SQLite-Datei.">
        <button type="button" className="tool" onClick={backup}><Download size={15}/> Backup speichern</button>
      </Row>
    </Group>
  </>;
}

export default function Settings({ section, selectSection, settings, set, tutor, back, backLabel, account, connect, disconnect, backup, tokenPage }) {
  const current = SECTIONS.find(item => item.id === section) ?? SECTIONS[0];
  const scroll = useRef(null);
  const search = useRef(null);
  const [query, setQuery] = useState('');
  const [target, setTarget] = useState('');
  const normalize = value => value.toLocaleLowerCase('de-DE').normalize('NFD').replace(/\p{Diacritic}/gu, '');
  const term = normalize(query.trim());
  const results = term ? SECTIONS.flatMap(({ id, title, fields }) =>
    [title, ...fields].filter(label => normalize(label).includes(term)).map(label => ({ id, title, label }))) : [];

  useEffect(() => {
    const pane = scroll.current;
    if (!pane) return;
    const row = target && [...pane.querySelectorAll('[data-setting]')].find(item => item.dataset.setting === target);
    if (!row) { pane.scrollTop = 0; return; }
    if (row.tagName === 'DETAILS') row.open = true;
    row.scrollIntoView({ block: 'center' });
    row.querySelector('input, select, button')?.focus({ preventScroll: true });
  }, [current.id, target]);

  function openResult({ id, label, title }) {
    selectSection(id);
    setTarget(label === title ? '' : label);
    setQuery('');
  }

  return <main className="settings-page" aria-label="Einstellungen" onKeyDown={event => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f') {
      event.preventDefault();
      search.current?.focus();
    }
  }}>
    <aside className="settings-rail">
      <button type="button" className="settings-back" onClick={back}><ArrowLeft size={16}/> {backLabel}</button>
      <h1 className="settings-rail-heading">Einstellungen</h1>
      <label className="settings-search"><Search size={16} aria-hidden="true" />
        <input ref={search} type="search" aria-label="Einstellungen suchen" placeholder="Einstellungen suchen"
          value={query} onChange={event => setQuery(event.target.value)} onKeyDown={event => {
            if (event.key === 'Enter' && results.length) { event.preventDefault(); openResult(results[0]); }
          }} />
      </label>
      <nav className="settings-nav" aria-label="Einstellungskategorien">
        {term ? results.length ? results.map(result => <button type="button" className="settings-result" key={result.id + result.label}
          onClick={() => openResult(result)}>{result.label}{result.label !== result.title && <small>{result.title}</small>}</button>)
          : <p className="small-note" role="status">Keine passenden Einstellungen.</p> :
          SECTIONS.map(({ id, title, icon: Icon }) => <button type="button" key={id}
            aria-current={current.id === id ? 'page' : undefined} onClick={() => {setTarget(''); selectSection(id);}}><Icon size={16} /> {title}</button>)}
      </nav>
    </aside>
    <div ref={scroll} className="settings-scroll">
      <div className="settings-content">
        <header className="settings-page-heading">
          <div><h2>{current.title}</h2><p>{current.description}</p></div>
        </header>
        {current.id === 'training' && <TrainingSettings settings={settings} set={set} />}
        {current.id === 'templates' && <TemplatesSettings settings={settings} set={set} onTraining={() => selectSection('training')} />}
        {current.id === 'tutor' && <TutorSettings settings={settings} set={set} tutor={tutor} />}
        {current.id === 'engine' && <EngineSettings settings={settings} set={set} />}
        {current.id === 'appearance' && <AppearanceSettings settings={settings} set={set} />}
        {current.id === 'data' && <DataSettings account={account} connect={connect} disconnect={disconnect} backup={backup} tokenPage={tokenPage} />}
      </div>
    </div>
  </main>;
}
