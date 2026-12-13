import { useState } from 'react';
import { Chess } from 'chess.js';
import Icon from './Icon';
import { Modal, Seg, Toggle } from './ui';
import { navigate } from '../lib/router';
import { useStore } from '../lib/store';
import { gameLink } from '../pages/Game';

type SetupMode = 'play' | 'openings' | 'analysis' | 'blindfold' | 'puzzles';
type OpponentMode = 'coach' | 'custom';

const MODES: { id: SetupMode; icon: string; label: string; desc: string }[] = [
  { id: 'play', icon: 'bot', label: 'Freies Spiel', desc: 'Gegen Coach Theo oder frei wählbare Elo' },
  { id: 'openings', icon: 'book', label: 'Eröffnungstraining', desc: 'Kurse, Repertoire und Linien-Drill' },
  { id: 'analysis', icon: 'chart', label: 'Analyse', desc: 'Freies Brett mit Stockfish 19 & Tutor' },
  { id: 'blindfold', icon: 'eye', label: 'Blindschach', desc: 'Verdecktes Spiel & Stellungsbild' },
  { id: 'puzzles', icon: 'puzzle', label: 'Taktik', desc: 'Aufgaben passend zu deiner Stärke' },
];

const TIME_OPTIONS = [
  { v: 'none', l: 'Ohne Uhr' },
  { v: '5+3', l: '5+3' },
  { v: '10+0', l: '10+0' },
  { v: '15+10', l: '15+10' },
];

export default function GameSetupModal({ onClose }: { onClose: () => void }) {
  const playElo = useStore((s) => Math.round(s.playElo.r));
  const [mode, setMode] = useState<SetupMode>('play');
  const [color, setColor] = useState<'white' | 'black' | 'random'>('white');
  const [opponent, setOpponent] = useState<OpponentMode>('coach');
  const [elo, setElo] = useState(1400);
  const [tc, setTc] = useState('none');
  const [assist, setAssist] = useState(true);
  const [customFen, setCustomFen] = useState('');
  const [fenError, setFenError] = useState<string | null>(null);

  const launch = () => {
    const trimmedFen = customFen.trim();
    let validFen: string | undefined;
    if (trimmedFen && (mode === 'play' || mode === 'analysis')) {
      try {
        validFen = new Chess(trimmedFen).fen();
      } catch {
        setFenError('Ungültige FEN-Notation.');
        return;
      }
    }
    setFenError(null);

    if (mode === 'play') {
      const resolvedColor = color === 'random' ? (Math.random() < 0.5 ? 'white' : 'black') : color;
      const botId = opponent === 'coach' ? 'coach' : `custom-${elo}`;
      navigate(gameLink(botId, { color: resolvedColor, tc, assist, fen: validFen }));
    } else if (mode === 'openings') {
      navigate('/openings');
    } else if (mode === 'analysis') {
      navigate(validFen ? `/analysis?fen=${encodeURIComponent(validFen)}` : '/analysis');
    } else if (mode === 'blindfold') {
      navigate('/blindfold');
    } else {
      navigate('/puzzles/train');
    }
    onClose();
  };

  const activeMode = MODES.find((m) => m.id === mode)!;

  return (
    <Modal onClose={onClose} width={680}>
      <div className="spread" style={{ marginBottom: 16 }}>
        <div>
          <h2 style={{ fontSize: 19 }}>Neue Partie / Training</h2>
          <div className="small muted">Direktstart in dein gewünschtes Studio</div>
        </div>
        <button type="button" className="btn btn-ghost btn-icon" onClick={onClose} aria-label="Schließen">
          <Icon name="x" size={18} />
        </button>
      </div>

      <div className="setup-modal-grid">
        <div className="setup-mode-list" role="radiogroup" aria-label="Modus">
          {MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              role="radio"
              aria-checked={mode === m.id}
              className={`setup-mode-btn ${mode === m.id ? 'active' : ''}`}
              onClick={() => {
                setMode(m.id);
                setFenError(null);
              }}
            >
              <Icon name={m.icon} size={18} />
              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 650, fontSize: 14 }}>{m.label}</div>
                <div className="tiny muted">{m.desc}</div>
              </div>
            </button>
          ))}
        </div>

        <div className="col" style={{ gap: 14 }}>
          {mode === 'play' ? (
            <>
              <div className="setup-field">
                <span className="setup-label">Farbe</span>
                <Seg
                  value={color}
                  onChange={setColor}
                  options={[
                    { v: 'white', l: 'Weiß' },
                    { v: 'black', l: 'Schwarz' },
                    { v: 'random', l: 'Zufall' },
                  ]}
                />
              </div>

              <div className="setup-field">
                <span className="setup-label">Gegner & Spielstärke</span>
                <Seg
                  value={opponent}
                  onChange={setOpponent}
                  options={[
                    { v: 'coach', l: `Coach Theo (~${playElo})` },
                    { v: 'custom', l: `Eigene Elo (${elo})` },
                  ]}
                />
                {opponent === 'custom' && (
                  <div className="row" style={{ gap: 10, marginTop: 4 }}>
                    <input
                      type="range"
                      min={800}
                      max={2800}
                      step={50}
                      value={elo}
                      onChange={(e) => setElo(Number(e.target.value))}
                      style={{ flex: 1, accentColor: 'var(--accent)' }}
                      aria-label="Bot-Elo"
                    />
                    <span className="kbd" style={{ minWidth: 52, textAlign: 'center' }}>
                      {elo}
                    </span>
                  </div>
                )}
              </div>

              <div className="setup-field">
                <span className="setup-label">Bedenkzeit</span>
                <Seg value={tc} onChange={setTc} options={TIME_OPTIONS} />
              </div>

              <div className="spread" style={{ padding: '6px 0' }}>
                <div>
                  <div style={{ fontWeight: 600, fontSize: 13.5 }}>Hilfen & MoveFeedback</div>
                  <div className="tiny muted">Bewertet deinen letzten Zug direkt am Brett</div>
                </div>
                <Toggle on={assist} onChange={setAssist} />
              </div>

              <div className="setup-field">
                <label className="setup-label" htmlFor="setup-fen-input">
                  Eigene Startstellung (FEN, optional)
                </label>
                <input
                  id="setup-fen-input"
                  className="input"
                  placeholder="Standard-Grundstellung"
                  value={customFen}
                  onChange={(e) => {
                    setCustomFen(e.target.value);
                    if (fenError) setFenError(null);
                  }}
                />
                {fenError && (
                  <div className="tiny" style={{ color: 'var(--red)' }}>
                    {fenError}
                  </div>
                )}
              </div>
            </>
          ) : mode === 'analysis' ? (
            <>
              <div className="card-flat col" style={{ gap: 6 }}>
                <div style={{ fontWeight: 650 }}>{activeMode.label}</div>
                <div className="small muted">
                  Öffnet das 3-Spalten-Analysebrett mit Stockfish 19 (MultiPV 3) und KI-/Voice-Tutor.
                </div>
              </div>
              <div className="setup-field">
                <label className="setup-label" htmlFor="setup-fen-analysis">
                  Start-FEN (optional)
                </label>
                <input
                  id="setup-fen-analysis"
                  className="input"
                  placeholder="Standard-Grundstellung"
                  value={customFen}
                  onChange={(e) => {
                    setCustomFen(e.target.value);
                    if (fenError) setFenError(null);
                  }}
                />
                {fenError && (
                  <div className="tiny" style={{ color: 'var(--red)' }}>
                    {fenError}
                  </div>
                )}
              </div>
            </>
          ) : (
            <div className="card-flat col" style={{ gap: 8 }}>
              <div style={{ fontWeight: 650 }}>{activeMode.label}</div>
              <div className="small muted">{activeMode.desc}.</div>
              <div className="tiny muted">
                {mode === 'openings' && 'Wähle einen der 14 Kurse, trainiere fällige Linien oder pflege dein eigenes Repertoire.'}
                {mode === 'blindfold' && 'Spiele verdeckt gegen Stockfish mit DE/EN-SAN, Sprachausgabe und Stellungsrekonstruktion.'}
                {mode === 'puzzles' && 'Startet direkt eine taktische Trainingseinheit aus über 30.000 Offline-Aufgaben.'}
              </div>
            </div>
          )}

          <div className="row" style={{ justifyContent: 'flex-end', marginTop: 4 }}>
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              Abbrechen
            </button>
            <button type="button" className="btn btn-primary" onClick={launch}>
              <Icon name="play" size={16} />
              Starten
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
