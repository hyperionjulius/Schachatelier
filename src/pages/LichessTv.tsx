// Lichess-TV: Top-Partien live mitverfolgen – mit lokaler Stockfish-Bewertung und Sprachkommentar.
// Zuschauen ist kein Mitspielen, daher ist Analyse hier erlaubt.
import { useEffect, useId, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import { Icon, Page, PageHeader, Seg, Spinner, Switch } from '../design/react/index.ts';
import Board from '../components/Board';
import { EvalBar } from '../components/ui';
import { formatEval, getEngine, lineToCp, type EngineLine } from '../lib/engine';
import { formatSan, uciLineToSan, type Color } from '../lib/chess';
import { spokenChess } from '../lib/moveFeedback';
import { moveSound } from '../lib/sound';
import { useStore } from '../lib/store';
import { normalizeCastling } from '../lib/lichess';
import { speak } from '../lib/voiceMoves';

const CHANNELS = [
  { value: 'best', label: 'Top' },
  { value: 'blitz', label: 'Blitz' },
  { value: 'rapid', label: 'Schnell' },
  { value: 'classical', label: 'Klassisch' },
  { value: 'bullet', label: 'Bullet' },
  { value: 'bot', label: 'Bots' },
];

interface FeedPlayer {
  color: Color;
  user?: { name: string; title?: string };
  rating?: number;
  seconds?: number;
}

function fmt(sec: number) {
  const s = Math.max(0, Math.round(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export default function LichessTv() {
  const notation = useStore((s) => s.settings.notation);
  const [channel, setChannel] = useState('best');
  const [gameId, setGameId] = useState<string | null>(null);
  const [players, setPlayers] = useState<FeedPlayer[]>([]);
  const [orientation, setOrientation] = useState<Color>('white');
  const [fen, setFen] = useState<string | null>(null);
  const [lastMove, setLastMove] = useState<string[] | null>(null);
  const [clock, setClock] = useState<{ w: number; b: number; at: number } | null>(null);
  const [sans, setSans] = useState<string[]>([]);
  const [line, setLine] = useState<EngineLine | null>(null);
  const [analyze, setAnalyze] = useState(true);
  const [voice, setVoice] = useState(false);
  const [notes, setNotes] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [, setTick] = useState(0);
  const prevFen = useRef<string | null>(null);
  const prevCp = useRef<number | null>(null);
  const voiceRef = useRef(voice);
  voiceRef.current = voice;
  const analyzeId = useId();
  const voiceId = useId();

  // Live-Übertragung
  useEffect(() => {
    if (typeof EventSource === 'undefined') return;
    setError(null);
    setSans([]);
    setNotes([]);
    prevFen.current = null;
    prevCp.current = null;
    const es = new EventSource(`/api/lichess/tv/${channel}/stream`);
    es.addEventListener('featured', ((e: MessageEvent) => {
      const d = JSON.parse(e.data) as { id: string; orientation: Color; players: FeedPlayer[]; fen: string };
      setGameId(d.id);
      setPlayers(d.players ?? []);
      setOrientation(d.orientation ?? 'white');
      const full = d.fen.split(' ').length >= 4 ? d.fen : `${d.fen} w - - 0 1`;
      setFen(full);
      prevFen.current = full;
      setLastMove(null);
      setSans([]);
      prevCp.current = null;
      const w = d.players?.find((p) => p.color === 'white')?.seconds;
      const b = d.players?.find((p) => p.color === 'black')?.seconds;
      setClock(w !== undefined && b !== undefined ? { w, b, at: Date.now() } : null);
      const names = (d.players ?? []).map((p) => `${p.user?.title ? `${p.user.title} ` : ''}${p.user?.name ?? '?'}`);
      if (voiceRef.current && names.length === 2) speak(`Neue Partie: ${names[0]} gegen ${names[1]}.`);
    }) as EventListener);
    es.addEventListener('fen', ((e: MessageEvent) => {
      const d = JSON.parse(e.data) as { fen: string; lm?: string; wc?: number; bc?: number };
      let san: string | null = null;
      if (prevFen.current && d.lm) {
        try {
          const c = new Chess(prevFen.current);
          const piece = c.get(d.lm.slice(0, 2) as never);
          const uci = normalizeCastling(d.lm, piece?.type ?? null);
          san = c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }).san;
        } catch {
          san = null;
        }
      }
      setFen(d.fen);
      prevFen.current = d.fen;
      if (d.lm) setLastMove([d.lm.slice(0, 2), d.lm.slice(2, 4)]);
      if (san) {
        setSans((s) => [...s, san!].slice(-40));
        moveSound(san);
        if (voiceRef.current) speak(spokenChess(san));
      }
      if (d.wc !== undefined && d.bc !== undefined) setClock({ w: d.wc, b: d.bc, at: Date.now() });
    }) as EventListener);
    es.addEventListener('error', ((e: MessageEvent) => {
      if (!e.data) return;
      try {
        setError((JSON.parse(e.data) as { message: string }).message);
      } catch {
        // ignorieren
      }
    }) as EventListener);
    return () => es.close();
  }, [channel]);

  // Uhren weiterlaufen lassen
  useEffect(() => {
    const t = window.setInterval(() => setTick((x) => x + 1), 500);
    return () => clearInterval(t);
  }, []);

  // Stockfish bewertet jede neue Stellung
  useEffect(() => {
    if (!fen || !analyze) {
      setLine(null);
      return;
    }
    const eng = getEngine('analysis');
    let alive = true;
    eng.stop();
    void eng.search(fen, { depth: 14, multipv: 1 }).then((r) => {
      if (!alive || !r.lines[0]) return;
      const l = r.lines[0];
      setLine(l);
      const cp = lineToCp(l);
      const prev = prevCp.current;
      prevCp.current = cp;
      if (prev === null) return;
      // Wer hat gerade gezogen? Die Seite, die jetzt nicht am Zug ist
      const mover: Color = fen.split(' ')[1] === 'w' ? 'black' : 'white';
      const swing = mover === 'white' ? cp - prev : prev - cp;
      let note = '';
      if (swing < -250) note = `${mover === 'white' ? 'Weiß' : 'Schwarz'} patzt – die Bewertung kippt deutlich.`;
      else if (swing < -120) note = `Ungenauigkeit von ${mover === 'white' ? 'Weiß' : 'Schwarz'}.`;
      else if (Math.abs(cp) >= 9000 && Math.abs(prev) < 9000) note = 'Stockfish sieht jetzt ein Matt.';
      if (note) {
        setNotes((n) => [note, ...n].slice(0, 8));
        if (voiceRef.current) window.setTimeout(() => speak(note), 1200);
      }
    });
    return () => {
      alive = false;
      eng.stop();
    };
  }, [fen, analyze]);

  const p = (c: Color) => players.find((x) => x.color === c);
  const turn: Color = fen?.split(' ')[1] === 'b' ? 'black' : 'white';
  const left = (c: Color) => {
    if (!clock) return null;
    const base = c === 'white' ? clock.w : clock.b;
    return turn === c ? base - (Date.now() - clock.at) / 1000 : base;
  };
  const top: Color = orientation === 'white' ? 'black' : 'white';
  const bestSan = line && fen ? uciLineToSan(fen, line.pv, 6) : [];

  const Strip = ({ color }: { color: Color }) => {
    const pl = p(color);
    const t = left(color);
    return (
      <div className="player-strip">
        <div className={`avatar ${color === 'white' ? 'sa-side-w' : 'sa-side-b'}`}>
          {color === 'white' ? '♔' : '♚'}
        </div>
        <div className="grow">
          <span className="name">
            {pl?.user?.title ? <span className="text-warning">{pl.user.title} </span> : null}
            {pl?.user?.name ?? '…'}
          </span>{' '}
          {pl?.rating ? <span className="sub num">({pl.rating})</span> : null}
        </div>
        {t !== null && <div className={`clock ${turn === color ? 'active' : ''}`}>{fmt(t)}</div>}
      </div>
    );
  };

  return (
    <Page width="wide">
      <PageHeader
        title="Lichess-TV"
        back="/lichess"
        actions={
          gameId ? (
            <a className="btn btn-sm btn-ghost" href={`https://lichess.org/${gameId}`} target="_blank" rel="noreferrer">
              Auf Lichess
            </a>
          ) : undefined
        }
      />
      <div className="board-layout">
        <div className="board-col">
          <Strip color={top} />
          <div className="board-row">
            {analyze && <EvalBar line={line ?? undefined} orientation={orientation} />}
            <div className={`board-size ${analyze ? '' : 'no-eval'}`}>
              {fen ? (
                <Board fen={fen} orientation={orientation} lastMove={lastMove} viewOnly movable={null} />
              ) : (
                <div className="card page-loading" style={{ aspectRatio: '1' }}>
                  <Spinner />
                </div>
              )}
            </div>
          </div>
          <Strip color={orientation} />
        </div>
        <div className="side-panel">
          <div className="card stack">
            <Seg label="Kanal" value={channel} options={CHANNELS} onChange={setChannel} />
            {error && <div className="text-sm text-danger">{error}</div>}
          </div>
          <div className="card stack">
            <div className="spread">
              <div>
                <label htmlFor={analyzeId} className="field-label">Stockfish mitlaufen lassen</label>
                <div className="field-help">Bewertung und beste Fortsetzung</div>
              </div>
              <Switch id={analyzeId} checked={analyze} onChange={setAnalyze} />
            </div>
            <div className="spread">
              <div>
                <label htmlFor={voiceId} className="field-label">Sprachkommentar</label>
                <div className="field-help">Züge und kritische Momente ansagen</div>
              </div>
              <Switch id={voiceId} checked={voice} onChange={setVoice} />
            </div>
            {analyze && line && (
              <div className="text-sm">
                <strong className="num">{formatEval(line)}</strong>{' '}
                <span className="muted">· {bestSan.map((s) => formatSan(s, notation)).join(' ')}</span>
              </div>
            )}
          </div>
          {notes.length > 0 && (
            <div className="card stack">
              <strong className="text-sm">Kommentar</strong>
              {notes.map((n, i) => (
                <div key={i} className="text-sm muted">
                  {n}
                </div>
              ))}
            </div>
          )}
          {sans.length > 0 && (
            <div className="card text-sm">
              <div className="text-xs muted sa-mb-4">Letzte Züge</div>
              {sans.slice(-16).map((s) => formatSan(s, notation)).join('  ')}
            </div>
          )}
          <p className="text-xs muted cluster">
            <Icon name="info" size={14} /> Läuft die Übertragung, wechselt Lichess nach jeder beendeten Partie automatisch zur nächsten Top-Partie.
          </p>
        </div>
      </div>
    </Page>
  );
}
