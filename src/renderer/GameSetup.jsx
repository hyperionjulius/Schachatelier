import React, { useState } from 'react';
import { Activity, BookOpen, EyeOff, Gamepad2, Play, Puzzle } from 'lucide-react';
import { inputChess, terminal } from '../chess/model.mjs';
import { lineOptions } from '../training/session.mjs';
import { OPENINGS } from '../training/library.mjs';
import { LABELS, Modal, NumberField, SelectField, Toggle, message } from './ui.jsx';

const MODES = [
  ['play', Gamepad2, 'Freie Partie'],
  ['train', BookOpen, 'Eröffnung üben'],
  ['analysis', Activity, 'Stellung untersuchen'],
  ['blind', EyeOff, 'Züge im Kopf verfolgen'],
  ['puzzle', Puzzle, 'Taktikaufgabe lösen'],
];
const PAWN_ENDGAME = '8/8/4k3/8/4K3/4P3/8/8 w - - 0 1';
const LEVELS = [800, 1000, 1200, 1400, 1600, 1800, 2100, 2400, 2700, 3000];

export default function GameSetup({ initialMode, defaults, position, account, onStart, onClose }) {
  const [mode, setMode] = useState(initialMode);
  const [color, setColor] = useState(defaults.side);
  const [elo, setElo] = useState(defaults.elo);
  const [minutes, setMinutes] = useState(defaults.minutes);
  const [line, setLine] = useState('');
  const [opening, setOpening] = useState(defaults.opening);
  const [answerMix, setAnswerMix] = useState(defaults.answerMix === 'explorer' && !account ? 'book' : defaults.answerMix);
  const [plies, setPlies] = useState(defaults.plies);
  const [help, setHelp] = useState(defaults.help);
  const [source, setSource] = useState('start');
  const [customFen, setCustomFen] = useState('');
  const [error, setError] = useState('');
  const player = ['play', 'train', 'blind'].includes(mode);
  const positionChoice = ['play', 'analysis'].includes(mode);

  function submit(event) {
    event.preventDefault();
    let fen;
    if (positionChoice && source !== 'start') {
      try {
        const supplied = { current: position, pawns: PAWN_ENDGAME, custom: customFen.trim() }[source];
        const picked = inputChess({ fen: supplied, moves: [] });
        if (mode === 'play' && terminal(picked)) throw new Error('Die Stellung ist bereits beendet.');
        fen = picked.fen();
      } catch (reason) { setError(message(reason)); return; }
    }
    const side = color === 'random' ? (Math.random() < .5 ? 'w' : 'b') : color;
    const options = player ? { elo, minutes, ...(mode !== 'blind' && { help }) } : undefined;
    if (mode === 'train') {
      Object.assign(options, { opening, answerMix, plies, weights: opening === defaults.opening ? defaults.weights : {} }, lineOptions(opening,line));
    }
    onStart(mode, { side, fen, options });
  }

  return <Modal title="Neue Partie" onClose={onClose} wide>
    <form className="game-setup" onSubmit={submit}>
      <div className="game-setup-scroll modal-scroll">
        <div className="game-types" role="group" aria-label="Partieart">
          {MODES.map(([id, Icon, description]) => <button type="button" className="game-type"
            aria-pressed={mode === id} key={id} onClick={() => { setMode(id); setError(''); }}>
            <Icon size={17} /><span><strong>{LABELS[id]}</strong><small>{description}</small></span>
          </button>)}
        </div>
        <div className="game-setup-fields fields">
          {mode === 'train' && <SelectField label="Eröffnung" value={opening} onChange={value => { setOpening(value); setLine(''); }}>
            {Object.entries(OPENINGS).map(([id, item]) => <option key={id} value={id}>{item.name}</option>)}
          </SelectField>}
          {mode === 'train' && <SelectField label="Variante" value={line} onChange={setLine}>
            <option value="">Gemischt · frei spielen</option>
            {OPENINGS[opening].lines.map(row => <option key={row.name} value={row.name}>{row.name}</option>)}
          </SelectField>}
          {line && mode === 'train' && <p className="small-note">Spiele {lineOptions(opening,line).plies} Halbzüge aus dem Gedächtnis. Bei einer Abweichung kannst du es erneut versuchen.</p>}
          {player && <>
            <div className="field-pair">
              <SelectField label="Deine Farbe" value={color} onChange={setColor}>
                <option value="w">Weiß</option><option value="b">Schwarz</option><option value="random">Zufall</option>
              </SelectField>
              <SelectField label="Stockfish-Stärke" value={elo} onChange={value => setElo(Number(value))}>
                {[...new Set([...LEVELS, elo])].sort((a, b) => a - b).map(value => <option key={value} value={value}>{value} Elo</option>)}
              </SelectField>
            </div>
            {mode === 'train' && !line && <SelectField label="Antworten aus" value={answerMix} onChange={setAnswerMix}>
              <option value="book">Repertoire</option><option value="engine">Freie Stockfish-Suche</option>
              {account && <option value="explorer">Gewertete Lichess-Partien</option>}
            </SelectField>}
            {mode === 'train' && !line && <NumberField label="Trainingslänge" value={plies} min={2} max={30} unit="Halbzüge" onChange={setPlies} />}
            <NumberField label="Zeitlimit für die Session" value={minutes} min={0} max={120} unit="min" onChange={setMinutes} />
            <small className="muted">0 Minuten lässt die Partie offen.</small>
            {mode !== 'blind' && <Toggle label="Analysehilfen und Zugfeedback" checked={help} onChange={setHelp} />}
          </>}
          {positionChoice && <SelectField label="Startstellung" value={source} onChange={value => { setSource(value); setError(''); }}>
            <option value="start">Grundstellung</option><option value="current">Aktuelle Brettstellung</option>
            <option value="pawns">Bauernendspiel</option><option value="custom">Eigene FEN</option>
          </SelectField>}
          {positionChoice && source === 'custom' && <label className="field"><span>FEN</span>
            <input autoComplete="off" value={customFen} required onChange={event => { setCustomFen(event.target.value); setError(''); }} />
          </label>}
          {error && <p className="game-setup-error" role="alert">{error}</p>}
        </div>
      </div>
      <div className="modal-footer">
        <button className="tool" type="button" onClick={onClose}>Abbrechen</button>
        <button className="primary" type="submit"><Play size={15} />{mode === 'puzzle' ? 'Aufgabe auswählen' : mode === 'analysis' ? 'Analyse öffnen' : 'Partie starten'}</button>
      </div>
    </form>
  </Modal>;
}
