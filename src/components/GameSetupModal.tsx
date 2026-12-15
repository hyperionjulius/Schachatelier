import { useId, useState } from 'react';
import { Chess } from 'chess.js';
import { Button, Dialog, Icon, Seg, Switch, navigate, type IconName } from '../design/react/index.ts';
import { useStore } from '../lib/store';
import { gameLink } from '../pages/Game';

type SetupMode = 'play' | 'openings' | 'analysis' | 'blindfold' | 'puzzles';
type OpponentMode = 'coach' | 'custom';

const MODES: { id: SetupMode; icon: IconName; label: string; desc: string }[] = [
  { id: 'play', icon: 'bot', label: 'Freies Spiel', desc: 'Gegen Coach Theo oder frei wählbare Elo' },
  { id: 'openings', icon: 'book', label: 'Eröffnungstraining', desc: 'Kurse, Repertoire und Linien-Drill' },
  { id: 'analysis', icon: 'chart', label: 'Analyse', desc: 'Freies Brett mit Stockfish 19 & Tutor' },
  { id: 'blindfold', icon: 'eye', label: 'Blindschach', desc: 'Verdecktes Spiel & Stellungsbild' },
  { id: 'puzzles', icon: 'puzzle', label: 'Taktik', desc: 'Aufgaben passend zu deiner Stärke' },
];

const TIME_OPTIONS = [
  { value: 'none', label: 'Ohne Uhr' },
  { value: '5+3', label: '5+3' },
  { value: '10+0', label: '10+0' },
  { value: '15+10', label: '15+10' },
] as const;

export default function GameSetupModal({ open = true, onClose }: { open?: boolean; onClose: () => void }) {
  const playElo = useStore((s) => Math.round(s.playElo.r));
  const [mode, setMode] = useState<SetupMode>('play');
  const [color, setColor] = useState<'white' | 'black' | 'random'>('white');
  const [opponent, setOpponent] = useState<OpponentMode>('coach');
  const [elo, setElo] = useState(1400);
  const [tc, setTc] = useState('none');
  const [assist, setAssist] = useState(true);
  const [customFen, setCustomFen] = useState('');
  const [fenError, setFenError] = useState<string | null>(null);
  const assistId = useId();
  const fenPlayId = useId();
  const fenAnalysisId = useId();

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
    <Dialog
      open={open}
      onClose={onClose}
      title="Neue Partie"
      width={680}
      actions={
        <>
          <Button variant="ghost" onClick={onClose}>
            Abbrechen
          </Button>
          <Button variant="primary" icon="play" onClick={launch}>
            Starten
          </Button>
        </>
      }
    >
      <div className="setup-modal-grid">
        <div className="setup-mode-list" role="radiogroup" aria-label="Modus">
          {MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              role="radio"
              aria-checked={mode === m.id}
              className={`setup-mode-btn ${mode === m.id ? 'is-active' : ''}`}
              onClick={() => {
                setMode(m.id);
                setFenError(null);
              }}
            >
              <Icon name={m.icon} size={20} />
              <div className="grow">
                <div className="text-label sa-semibold">{m.label}</div>
                <div className="text-xs muted">{m.desc}</div>
              </div>
            </button>
          ))}
        </div>

        <div className="stack">
          {mode === 'play' ? (
            <>
              <div className="field">
                <span className="field-label">Farbe</span>
                <Seg
                  label="Farbe"
                  value={color}
                  onChange={setColor}
                  options={[
                    { value: 'white', label: 'Weiß' },
                    { value: 'black', label: 'Schwarz' },
                    { value: 'random', label: 'Zufall' },
                  ]}
                />
              </div>

              <div className="field">
                <span className="field-label">Gegner und Spielstärke</span>
                <Seg
                  label="Gegner"
                  value={opponent}
                  onChange={setOpponent}
                  options={[
                    { value: 'coach', label: `Coach Theo (~${playElo})` },
                    { value: 'custom', label: `Eigene Elo (${elo})` },
                  ]}
                />
                {opponent === 'custom' ? (
                  <div className="cluster">
                    <input
                      type="range"
                      className="sa-range grow"
                      min={800}
                      max={2800}
                      step={50}
                      value={elo}
                      onChange={(e) => setElo(Number(e.target.value))}
                      aria-label="Bot-Elo"
                    />
                    <span className="badge num">{elo}</span>
                  </div>
                ) : null}
              </div>

              <div className="field">
                <span className="field-label">Bedenkzeit</span>
                <Seg label="Bedenkzeit" value={tc} onChange={setTc} options={TIME_OPTIONS} />
              </div>

              <div className="spread">
                <div>
                  <label htmlFor={assistId} className="field-label">
                    Lernmodus und Zug-Feedback
                  </label>
                  <div className="field-help">Bewertet deinen letzten Zug direkt am Brett.</div>
                </div>
                <Switch id={assistId} checked={assist} onChange={setAssist} />
              </div>

              <div className="field">
                <label className="field-label" htmlFor={fenPlayId}>
                  Eigene Startstellung (FEN, optional)
                </label>
                <input
                  id={fenPlayId}
                  className="input"
                  placeholder="Standard-Grundstellung"
                  aria-invalid={fenError ? 'true' : undefined}
                  value={customFen}
                  onChange={(e) => {
                    setCustomFen(e.target.value);
                    if (fenError) setFenError(null);
                  }}
                />
                {fenError ? <span className="field-error">{fenError}</span> : null}
              </div>
            </>
          ) : mode === 'analysis' ? (
            <>
              <div className="card stack">
                <div className="text-label sa-semibold">{activeMode.label}</div>
                <p className="text-sm muted">
                  Öffnet das Analysebrett mit Stockfish 19 (MultiPV 3) und KI-/Voice-Tutor.
                </p>
              </div>
              <div className="field">
                <label className="field-label" htmlFor={fenAnalysisId}>
                  Start-FEN (optional)
                </label>
                <input
                  id={fenAnalysisId}
                  className="input"
                  placeholder="Standard-Grundstellung"
                  aria-invalid={fenError ? 'true' : undefined}
                  value={customFen}
                  onChange={(e) => {
                    setCustomFen(e.target.value);
                    if (fenError) setFenError(null);
                  }}
                />
                {fenError ? <span className="field-error">{fenError}</span> : null}
              </div>
            </>
          ) : (
            <div className="card stack">
              <div className="text-label sa-semibold">{activeMode.label}</div>
              <p className="text-sm muted">{activeMode.desc}.</p>
              <p className="text-xs muted">
                {mode === 'openings' ? 'Wähle einen der 14 Kurse, trainiere fällige Linien oder pflege dein eigenes Repertoire.' : null}
                {mode === 'blindfold' ? 'Spiele verdeckt gegen Stockfish mit DE/EN-SAN, Sprachausgabe und Stellungsrekonstruktion.' : null}
                {mode === 'puzzles' ? 'Startet direkt eine taktische Trainingseinheit aus über 30.000 Offline-Aufgaben.' : null}
              </p>
            </div>
          )}
        </div>
      </div>
    </Dialog>
  );
}
