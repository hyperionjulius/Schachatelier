import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chess, type Square } from 'chess.js';
import Board from '../components/Board';
import { Button, Dialog, Icon, IconButton, Page, PageHeader, Seg, Switch, back, navigate, toast } from '../design/react/index.ts';
import { pieceUrl } from '../lib/appearance';
import {
  ALL_SQUARES,
  START_FEN,
  formatSan,
  gameOverReason,
  playUci,
  squareColor,
  type Color,
} from '../lib/chess';
import { getEngine } from '../lib/engine';
import { parseFlexibleSan, spokenChess } from '../lib/moveFeedback';
import { moveSound, playSound } from '../lib/sound';
import { useStore } from '../lib/store';
import { useBoardLayout } from '../lib/useBoardLayout';

type Mode = 'play' | 'quiz' | 'reconstruct';
type PieceCode = 'wK' | 'wQ' | 'wR' | 'wB' | 'wN' | 'wP' | 'bK' | 'bQ' | 'bR' | 'bB' | 'bN' | 'bP';

interface QuizQuestion {
  color: 'w' | 'b';
  type: 'p' | 'n' | 'b' | 'r' | 'q' | 'k';
  squares: string[];
  prompt: string;
}

interface ReconstructReport {
  accuracy: number;
  matched: number;
  totalTarget: number;
  wrongSquares: string[];
  missingSquares: { sq: string; expected: PieceCode }[];
  extraSquares: string[];
}

const PIECE_LABEL_DE: Record<string, { singular: string; plural: string; articleW: string; articleB: string }> = {
  k: { singular: 'König', plural: 'Könige', articleW: 'der weiße', articleB: 'der schwarze' },
  q: { singular: 'Dame', plural: 'Damen', articleW: 'die weiße', articleB: 'die schwarze' },
  r: { singular: 'Turm', plural: 'Türme', articleW: 'der weiße', articleB: 'der schwarze' },
  b: { singular: 'Läufer', plural: 'Läufer', articleW: 'der weiße', articleB: 'der schwarze' },
  n: { singular: 'Springer', plural: 'Springer', articleW: 'der weiße', articleB: 'der schwarze' },
  p: { singular: 'Bauer', plural: 'Bauern', articleW: 'der weiße', articleB: 'der schwarze' },
};

const PALETTE_WHITE: PieceCode[] = ['wK', 'wQ', 'wR', 'wB', 'wN', 'wP'];
const PALETTE_BLACK: PieceCode[] = ['bK', 'bQ', 'bR', 'bB', 'bN', 'bP'];

function speakMove(san: string, sideLabel: string) {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(`${sideLabel}: ${spokenChess(san)}`);
    utter.lang = 'de-DE';
    utter.rate = 1.0;
    const deVoice = window.speechSynthesis.getVoices().find((v) => v.lang.toLowerCase().startsWith('de'));
    if (deVoice) utter.voice = deVoice;
    window.speechSynthesis.speak(utter);
  } catch {
    // ignore TTS failures
  }
}

function boardMapFromFen(fen: string): Record<string, PieceCode> {
  const chess = new Chess(fen);
  const map: Record<string, PieceCode> = {};
  for (const row of chess.board()) {
    for (const cell of row) {
      if (!cell) continue;
      map[cell.square] = `${cell.color}${cell.type.toUpperCase()}` as PieceCode;
    }
  }
  return map;
}

function buildQuizQuestion(fen: string, prevKey?: string): QuizQuestion {
  const chess = new Chess(fen);
  const groups = new Map<string, { color: 'w' | 'b'; type: 'p' | 'n' | 'b' | 'r' | 'q' | 'k'; squares: string[] }>();

  for (const row of chess.board()) {
    for (const cell of row) {
      if (!cell) continue;
      // Avoid asking for all 8 pawns at once — prefer non-pawns or <= 3 pawns
      const key = `${cell.color}-${cell.type}`;
      const cur = groups.get(key) ?? { color: cell.color, type: cell.type, squares: [] };
      cur.squares.push(cell.square);
      groups.set(key, cur);
    }
  }

  let candidates = [...groups.entries()]
    .filter(([, g]) => g.type !== 'p' || g.squares.length <= 3)
    .map(([key, g]) => ({ key, ...g }));

  if (!candidates.length) {
    candidates = [...groups.entries()].map(([key, g]) => ({ key, ...g }));
  }

  const filtered = candidates.filter((c) => c.key !== prevKey);
  const pool = filtered.length ? filtered : candidates;
  const pick = pool[Math.floor(Math.random() * pool.length)];

  const info = PIECE_LABEL_DE[pick.type];
  const colorAdjPlural = pick.color === 'w' ? 'weißen' : 'schwarzen';
  const prompt =
    pick.squares.length === 1
      ? `Wo steht ${pick.color === 'w' ? info.articleW : info.articleB} ${info.singular}?`
      : `Wo stehen die ${pick.squares.length} ${colorAdjPlural} ${info.plural}?`;

  return {
    color: pick.color,
    type: pick.type,
    squares: pick.squares.sort(),
    prompt,
  };
}

export default function Blindfold() {
  const settings = useStore((s) => s.settings);
  const { panelCollapsed, togglePanel } = useBoardLayout();

  const [mode, setMode] = useState<Mode>('play');
  const [userColor, setUserColor] = useState<Color>('white');
  const [elo, setElo] = useState(1200);
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [sheetOpen, setSheetOpen] = useState(false);

  // Chess game state
  const [fen, setFen] = useState(START_FEN);
  const [sans, setSans] = useState<string[]>([]);
  const [lastMove, setLastMove] = useState<string[] | null>(null);
  const [moveInput, setMoveInput] = useState('');
  const [moveError, setMoveError] = useState<string | null>(null);
  const [botThinking, setBotThinking] = useState(false);
  const [gameOver, setGameOver] = useState<{ result: string; reason: string } | null>(null);

  // Temporary 3.5s peek state
  const [peekRemainingMs, setPeekRemainingMs] = useState(0);
  const peekEndRef = useRef(0);

  // Quiz state ("Felder abfragen")
  const [quiz, setQuiz] = useState<QuizQuestion>(() => buildQuizQuestion(START_FEN));
  const [quizInput, setQuizInput] = useState('');
  const [quizResult, setQuizResult] = useState<{ ok: boolean; expected: string[] } | null>(null);
  const [quizScore, setQuizScore] = useState({ hit: 0, total: 0 });

  // Reconstruct state ("Stellung rekonstruieren")
  const [placed, setPlaced] = useState<Record<string, PieceCode>>({});
  const [selectedPiece, setSelectedPiece] = useState<PieceCode | 'erase'>('wK');
  const [report, setReport] = useState<ReconstructReport | null>(null);

  const gameIdRef = useRef(1);

  const isPeeking = peekRemainingMs > 0;
  const chess = useMemo(() => new Chess(fen), [fen]);
  const isUserTurn = !gameOver && (chess.turn() === 'w' ? 'white' : 'black') === userColor;

  // Countdown interval for 3.5s peek
  useEffect(() => {
    if (!isPeeking) return;
    const id = window.setInterval(() => {
      const rem = Math.max(0, peekEndRef.current - Date.now());
      setPeekRemainingMs(rem);
    }, 100);
    return () => window.clearInterval(id);
  }, [isPeeking]);

  const triggerPeek = useCallback(() => {
    peekEndRef.current = Date.now() + 3500;
    setPeekRemainingMs(3500);
  }, []);

  // Stop engine & TTS on unmount
  useEffect(() => {
    return () => {
      getEngine('bot').stop();
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        try {
          window.speechSynthesis.cancel();
        } catch {
          // ignore
        }
      }
    };
  }, []);

  const requestBotMove = useCallback(
    async (currentFen: string, expectedGameId: number, currentElo: number, speakOut: boolean) => {
      const c = new Chess(currentFen);
      const over = gameOverReason(c);
      if (over) {
        setGameOver(over);
        return;
      }

      setBotThinking(true);
      try {
        const eng = getEngine('bot');
        const skill = Math.max(0, Math.min(20, Math.round(((currentElo - 800) / 1400) * 20)));
        const res = await eng.search(currentFen, {
          elo: Math.max(1320, currentElo),
          skill,
          movetime: currentElo <= 1100 ? 350 : 650,
        });

        if (gameIdRef.current !== expectedGameId) return;
        if (!res.bestmove) return;

        const nextChess = new Chess(currentFen);
        const played = playUci(nextChess, res.bestmove);
        if (!played) return;

        const nextFen = nextChess.fen();
        setFen(nextFen);
        setSans((prev) => [...prev, played.san]);
        setLastMove([played.from, played.to]);
        moveSound(played.san);

        if (speakOut) {
          const sideLabel = played.color === 'w' ? 'Weiß' : 'Schwarz';
          speakMove(formatSan(played.san, 'de'), sideLabel);
        }

        const afterOver = gameOverReason(nextChess);
        if (afterOver) {
          setGameOver(afterOver);
          playSound('notify');
        }
      } finally {
        if (gameIdRef.current === expectedGameId) {
          setBotThinking(false);
        }
      }
    },
    [],
  );

  const startNewGame = useCallback(
    (nextColor: Color = userColor, nextElo: number = elo) => {
      getEngine('bot').stop();
      getEngine('bot').newGame();
      const gid = ++gameIdRef.current;

      setBotThinking(false);
      setUserColor(nextColor);
      setElo(nextElo);
      setFen(START_FEN);
      setSans([]);
      setLastMove(null);
      setMoveInput('');
      setMoveError(null);
      setGameOver(null);
      setPeekRemainingMs(0);
      setReport(null);
      setPlaced({});
      setQuiz(buildQuizQuestion(START_FEN));
      setQuizResult(null);

      if (nextColor === 'black') {
        void requestBotMove(START_FEN, gid, nextElo, voiceEnabled);
      }
    },
    [elo, requestBotMove, userColor, voiceEnabled],
  );

  const handleMoveSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isUserTurn || botThinking) return;

    const copy = new Chess(fen);
    const move = parseFlexibleSan(copy, moveInput);
    if (!move) {
      setMoveError(`Ungültiger Zug „${moveInput.trim()}“. Beispiele: e4, Sf3, Nf3, O-O, e2e4.`);
      playSound('error');
      return;
    }

    setMoveError(null);
    setMoveInput('');
    const nextFen = copy.fen();
    setFen(nextFen);
    setSans((prev) => [...prev, move.san]);
    setLastMove([move.from, move.to]);
    moveSound(move.san);

    const over = gameOverReason(copy);
    if (over) {
      setGameOver(over);
      playSound('victory');
      toast({ icon: 'trophy', title: `Partie beendet (${over.result})`, text: over.reason });
      return;
    }

    void requestBotMove(nextFen, gameIdRef.current, elo, voiceEnabled);
  };

  // Switch to quiz mode -> refresh question for current FEN
  const openQuizMode = () => {
    setMode('quiz');
    setQuiz(buildQuizQuestion(fen));
    setQuizInput('');
    setQuizResult(null);
  };

  const checkQuizAnswer = (e: React.FormEvent) => {
    e.preventDefault();
    const entered = Array.from(
      new Set(
        quizInput
          .toLowerCase()
          .split(/[\s,;]+/)
          .map((s) => s.trim())
          .filter((s) => /^[a-h][1-8]$/.test(s)),
      ),
    ).sort();

    if (!entered.length) {
      toast({ icon: 'alert', title: 'Bitte gültige Felder eingeben', text: 'Zum Beispiel: g1 oder b1 f3' });
      return;
    }

    const expected = [...quiz.squares].sort();
    const ok = entered.length === expected.length && entered.every((sq, i) => sq === expected[i]);

    setQuizResult({ ok, expected });
    setQuizScore((s) => ({ hit: s.hit + (ok ? 1 : 0), total: s.total + 1 }));
    playSound(ok ? 'confirm' : 'error');
  };

  const nextQuizQuestion = () => {
    setQuiz(buildQuizQuestion(fen, `${quiz.color}-${quiz.type}`));
    setQuizInput('');
    setQuizResult(null);
  };

  // Reconstruct mode helpers
  const toggleSquarePiece = (sq: string) => {
    setReport(null);
    setPlaced((prev) => {
      const next = { ...prev };
      if (selectedPiece === 'erase' || next[sq] === selectedPiece) {
        delete next[sq];
      } else {
        next[sq] = selectedPiece;
      }
      return next;
    });
  };

  const evaluateReconstruction = () => {
    const actual = boardMapFromFen(fen);
    const actualKeys = Object.keys(actual);
    let matched = 0;
    const wrongSquares: string[] = [];
    const missingSquares: { sq: string; expected: PieceCode }[] = [];
    const extraSquares: string[] = [];

    for (const sq of ALL_SQUARES) {
      const exp = actual[sq];
      const got = placed[sq];
      if (exp && got === exp) {
        matched++;
      } else if (exp && !got) {
        missingSquares.push({ sq, expected: exp });
      } else if (exp && got && got !== exp) {
        wrongSquares.push(sq);
      } else if (!exp && got) {
        extraSquares.push(sq);
      }
    }

    const totalDenom = Math.max(1, actualKeys.length + extraSquares.length);
    const accuracy = Math.round((matched / totalDenom) * 100);
    setReport({
      accuracy,
      matched,
      totalTarget: actualKeys.length,
      wrongSquares,
      missingSquares,
      extraSquares,
    });
    playSound(accuracy >= 90 ? 'victory' : accuracy >= 60 ? 'confirm' : 'error');
  };

  const reconstructSquares = useMemo(() => {
    const ranks = userColor === 'white' ? [8, 7, 6, 5, 4, 3, 2, 1] : [1, 2, 3, 4, 5, 6, 7, 8];
    const files = userColor === 'white' ? [0, 1, 2, 3, 4, 5, 6, 7] : [7, 6, 5, 4, 3, 2, 1, 0];
    const out: Square[] = [];
    for (const r of ranks) {
      for (const f of files) {
        out.push((String.fromCharCode(97 + f) + r) as Square);
      }
    }
    return out;
  }, [userColor]);

  const movePairs = useMemo(() => {
    const pairs: { num: number; w: string; b?: string }[] = [];
    for (let i = 0; i < sans.length; i += 2) {
      pairs.push({
        num: i / 2 + 1,
        w: formatSan(sans[i], 'de'),
        b: sans[i + 1] ? formatSan(sans[i + 1], 'de') : undefined,
      });
    }
    return pairs;
  }, [sans]);

  const actualMap = useMemo(() => (report ? boardMapFromFen(fen) : null), [fen, report]);

  const controlsContent = (
    <div className="col gap-12">
      <div className="only-mobile">
        <Seg<Mode>
          label="Modus"
          value={mode}
          onChange={(v) => {
            if (v === 'quiz') openQuizMode();
            else setMode(v);
          }}
          options={[
            { value: 'play', label: 'Spiel' },
            { value: 'quiz', label: 'Quiz' },
            { value: 'reconstruct', label: 'Aufbau' },
          ]}
        />
      </div>

      {mode === 'play' && (
        <>
          <div className="card col gap-12">
            <div className="spread">
              <h3>Zug eingeben</h3>
              <span className={`badge ${botThinking ? 'is-warning' : isUserTurn ? 'is-success' : ''}`}>
                {gameOver ? gameOver.result : botThinking ? 'Stockfish denkt…' : isUserTurn ? 'Du bist dran' : 'Warte…'}
              </span>
            </div>

            {gameOver ? (
              <div className="col gap-8">
                <p className="small">
                  <strong>{gameOver.reason}</strong> — Ergebnis: {gameOver.result}
                </p>
                <Button variant="primary" onClick={() => startNewGame()}>
                  <Icon name="refresh" size={16} />
                  Neue Partie starten
                </Button>
              </div>
            ) : (
              <form className="col gap-8" onSubmit={handleMoveSubmit}>
                <div className="row gap-8">
                  <input
                    type="text"
                    className="input grow"
                    placeholder="z. B. e4, Sf3, Lc4, O-O, e2e4"
                    value={moveInput}
                    onChange={(e) => {
                      setMoveInput(e.target.value);
                      if (moveError) setMoveError(null);
                    }}
                    disabled={!isUserTurn || botThinking}
                    autoComplete="off"
                  />
                  <Button type="submit" variant="primary" disabled={!isUserTurn || botThinking || !moveInput.trim()}>
                    Ziehen
                  </Button>
                </div>
                {moveError && <div className="tiny sa-text-danger">{moveError}</div>}
                <div className="tiny dim">
                  Akzeptiert deutsche SAN (S/L/T/D/K), englische SAN (N/B/R/Q/K) und UCI (e2e4).
                </div>
              </form>
            )}

            <div className="row wrap gap-8">
              <Button size="sm" onClick={triggerPeek} disabled={isPeeking}>
                <Icon name="eye" size={14} />
                {isPeeking ? `${(peekRemainingMs / 1000).toFixed(1)}s` : 'Kurz zeigen'}
              </Button>
              <Button size="sm" onClick={openQuizMode}>
                <Icon name="target" size={14} />
                Felder abfragen
              </Button>
              <Button size="sm" onClick={() => setMode('reconstruct')}>
                <Icon name="grid" size={14} />
                Rekonstruieren
              </Button>
            </div>
          </div>

          <div className="card col gap-12">
            <h3>Einstellungen</h3>

            <div className="spread">
              <span className="small muted">Deine Farbe</span>
              <Seg<Color>
                label="Deine Farbe"
                value={userColor}
                onChange={(c) => startNewGame(c, elo)}
                options={[
                  { value: 'white', label: 'Weiß' },
                  { value: 'black', label: 'Schwarz' },
                ]}
              />
            </div>

            <div className="col gap-6">
              <div className="spread">
                <span className="small muted">Stockfish-Stärke</span>
                <strong className="small">{elo} Elo</strong>
              </div>
              <input
                type="range"
                min={800}
                max={2200}
                step={100}
                value={elo}
                onChange={(e) => setElo(Number(e.target.value))}
                className="sa-range"
              />
              <div className="spread tiny dim">
                <span>800</span>
                <span>1500</span>
                <span>2200</span>
              </div>
            </div>

            <div className="spread">
              <div>
                <div className="small">Züge vorlesen</div>
                <div className="tiny dim">Spricht gegnerische Züge auf Deutsch aus</div>
              </div>
              <Switch checked={voiceEnabled} onChange={setVoiceEnabled} label="Züge vorlesen" />
            </div>

            <div className="divider sa-my-4" />

            <div className="row gap-8">
              <Button className="grow" onClick={() => startNewGame()}>
                <Icon name="refresh" size={15} />
                Neues Spiel
              </Button>
              {!gameOver && sans.length > 0 && (
                <Button
                  variant="danger"
                  onClick={() => {
                    getEngine('bot').stop();
                    setBotThinking(false);
                    setGameOver({
                      result: userColor === 'white' ? '0-1' : '1-0',
                      reason: 'Aufgabe',
                    });
                  }}
                >
                  <Icon name="flag" size={15} />
                  Aufgeben
                </Button>
              )}
            </div>
          </div>
        </>
      )}

      {mode === 'quiz' && (
        <div className="card col gap-12">
          <div className="spread">
            <h3>Felder abfragen</h3>
            <span className="badge is-info">
              {quizScore.hit} / {quizScore.total} richtig
            </span>
          </div>

          <p className="small muted">
            Trainiert dein mentales Brettbild zur aktuellen Stellung (Halbzug {sans.length}).
          </p>

          <div className="sa-surface-box">
            <div className="sa-strong sa-quiz-prompt">{quiz.prompt}</div>
            {quiz.squares.length > 1 && (
              <div className="tiny dim sa-mt-4">
                Alle Felder mit Leerzeichen getrennt eingeben (z. B. a1 h1).
              </div>
            )}
          </div>

          <form className="row gap-8" onSubmit={checkQuizAnswer}>
            <input
              type="text"
              className="input grow"
              placeholder={quiz.squares.length > 1 ? 'z. B. b1 g1' : 'z. B. e1'}
              value={quizInput}
              onChange={(e) => setQuizInput(e.target.value)}
              autoComplete="off"
            />
            <Button type="submit" variant="primary" disabled={!quizInput.trim()}>
              Prüfen
            </Button>
          </form>

          {quizResult && (
            <div className={`notice ${quizResult.ok ? 'is-success' : 'is-danger'}`}>
              <div>
                <div className="sa-strong">{quizResult.ok ? 'Richtig!' : 'Nicht ganz.'}</div>
                <div className="small sa-mt-4">
                  Richtige Felder: <strong>{quizResult.expected.join(', ')}</strong>
                </div>
              </div>
            </div>
          )}

          <div className="row wrap gap-8">
            <Button className="grow" onClick={nextQuizQuestion}>
              <Icon name="right" size={15} />
              Nächste Frage
            </Button>
            <Button variant="ghost" onClick={triggerPeek}>
              <Icon name="eye" size={15} />
              Kurz zeigen
            </Button>
          </div>
        </div>
      )}

      {mode === 'reconstruct' && (
        <div className="card col gap-12">
          <div className="spread">
            <h3>Stellung rekonstruieren</h3>
            {report && (
              <span className={`badge ${report.accuracy >= 85 ? 'is-success' : report.accuracy >= 55 ? 'is-warning' : 'is-danger'}`}>
                {report.accuracy}% Treffer
              </span>
            )}
          </div>

          <p className="small muted">
            Wähle unten eine Figur aus und klicke auf die Felder, um die aktuelle Stellung aus dem Kopf nachzubauen.
          </p>

          <div className="col gap-8">
            <div className="tiny dim sa-semibold">Weiße Figuren</div>
            <div className="sa-piece-palette">
              {PALETTE_WHITE.map((code) => (
                <button
                  key={code}
                  type="button"
                  onClick={() => setSelectedPiece(code)}
                  className={`btn btn-sm sa-palette-btn ${selectedPiece === code ? 'is-active' : ''}`}
                >
                  <img src={pieceUrl(settings.pieceSet, 'w', code[1])} alt={code} />
                </button>
              ))}
            </div>

            <div className="tiny dim sa-semibold sa-mt-4">Schwarze Figuren</div>
            <div className="sa-piece-palette">
              {PALETTE_BLACK.map((code) => (
                <button
                  key={code}
                  type="button"
                  onClick={() => setSelectedPiece(code)}
                  className={`btn btn-sm sa-palette-btn ${selectedPiece === code ? 'is-active' : ''}`}
                >
                  <img src={pieceUrl(settings.pieceSet, 'b', code[1])} alt={code} />
                </button>
              ))}
            </div>
          </div>

          <div className="row wrap gap-6">
            <Button
              size="sm"
              variant={selectedPiece === 'erase' ? 'primary' : 'secondary'}
              onClick={() => setSelectedPiece('erase')}
            >
              <Icon name="trash" size={14} />
              Radierer
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setPlaced(boardMapFromFen(START_FEN));
                setReport(null);
              }}
            >
              Startstellung
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setPlaced({});
                setReport(null);
              }}
            >
              Leeren
            </Button>
          </div>

          <Button variant="primary" block onClick={evaluateReconstruction}>
            <Icon name="check" size={16} />
            Prüfen
          </Button>

          {report && (
            <div className="sa-surface-box col gap-6">
              <div className="sa-strong">
                Ergebnis: {report.accuracy}% ({report.matched} / {report.totalTarget} Figuren exakt)
              </div>
              {report.missingSquares.length > 0 && (
                <div className="tiny sa-text-warn">
                  Fehlend ({report.missingSquares.length}):{' '}
                  {report.missingSquares.map((m) => m.sq).slice(0, 10).join(', ')}
                  {report.missingSquares.length > 10 ? '…' : ''}
                </div>
              )}
              {(report.wrongSquares.length > 0 || report.extraSquares.length > 0) && (
                <div className="tiny sa-text-danger">
                  Falsch/Zuviel ({report.wrongSquares.length + report.extraSquares.length}):{' '}
                  {[...report.wrongSquares, ...report.extraSquares].slice(0, 10).join(', ')}
                </div>
              )}
              {report.accuracy === 100 && <div className="tiny sa-text-ok">Perfektes mentales Brettbild!</div>}
            </div>
          )}
        </div>
      )}
    </div>
  );

  return (
    <Page width="wide" className="sa-board-page">
      <header className="sa-mobile-topbar">
        <IconButton icon="left" size="sm" label="Zurück" onClick={() => back('/mehr')} />
        <div className="sa-mobile-top-main">
          <span className="sa-mobile-top-title">Blindschach</span>
          <span className="badge sa-tnum">{sans.length} Züge</span>
          {chess.inCheck() && <span className="badge is-danger">Schach</span>}
        </div>
        <div className="sa-mobile-top-actions">
          <IconButton icon="settings" size="sm" label="Modus und Einstellungen" onClick={() => setSheetOpen(true)} />
        </div>
      </header>

      <PageHeader
        title="Blindschach & Visualisierung"
        back="/mehr"
        subtitle={
          <>
            Trainiere Brettvorstellung ohne Figuren — mit Kurz-Blick, Felder-Abfrage und Stellungs-Rekonstruktion.{' '}
            <a
              href="/lichess"
              onClick={(e) => {
                e.preventDefault();
                try {
                  localStorage.setItem('lichess-blind', '1');
                } catch {
                  // ignorieren
                }
                navigate('/lichess');
              }}
            >
              Blind gegen echte Gegner auf Lichess spielen
            </a>
          </>
        }
        actions={
          <div className="row gap-8">
            <Seg<Mode>
              label="Modus"
              value={mode}
              onChange={(v) => {
                if (v === 'quiz') openQuizMode();
                else setMode(v);
              }}
              options={[
                { value: 'play', label: 'Verdecktes Spiel' },
                { value: 'quiz', label: 'Felder abfragen' },
                { value: 'reconstruct', label: 'Rekonstruieren' },
              ]}
            />
            <IconButton
              icon="panelRight"
              size="sm"
              label={panelCollapsed ? 'Steuerleiste einblenden' : 'Steuerleiste einklappen'}
              active={!panelCollapsed}
              onClick={togglePanel}
            />
          </div>
        }
      />

      <div className="board-layout" data-panel-collapsed={panelCollapsed ? '' : undefined}>
        <div className="board-col">
          <div className="sa-board-fit">
            <div className="board-row">
              <div className="board-size no-eval">
                {mode === 'reconstruct' ? (
                  <div className="sa-reconstruct-board">
                    {reconstructSquares.map((sq) => {
                      const isLight = squareColor(sq) === 'light';
                      const piece = placed[sq];
                      const isWrong = report?.wrongSquares.includes(sq) || report?.extraSquares.includes(sq);
                      const missing = report?.missingSquares.find((m) => m.sq === sq);
                      const isMatched = report && actualMap && piece && actualMap[sq] === piece;

                      let overlayClass = '';
                      if (isMatched) overlayClass = 'is-matched';
                      else if (isWrong) overlayClass = 'is-wrong';
                      else if (missing) overlayClass = 'is-missing';

                      return (
                        <button
                          key={sq}
                          type="button"
                          onClick={() => toggleSquarePiece(sq)}
                          title={sq}
                          className={`sa-reconstruct-sq ${isLight ? 'is-light' : 'is-dark'}`}
                        >
                          {overlayClass && <span className={`sa-reconstruct-overlay ${overlayClass}`} />}

                          {piece && (
                            <img
                              src={pieceUrl(settings.pieceSet, piece[0] as 'w' | 'b', piece[1])}
                              alt={piece}
                              className="sa-reconstruct-piece"
                            />
                          )}

                          {!piece && missing && (
                            <img
                              src={pieceUrl(settings.pieceSet, missing.expected[0] as 'w' | 'b', missing.expected[1])}
                              alt={missing.expected}
                              className="sa-reconstruct-piece is-missing"
                            />
                          )}

                          <span className="sa-reconstruct-coord">{sq}</span>
                        </button>
                      );
                    })}
                  </div>
                ) : isPeeking || gameOver ? (
                  <div className="sa-rel" style={{ width: '100%', height: '100%' }}>
                    <Board fen={fen} orientation={userColor} lastMove={lastMove} check={chess.inCheck()} viewOnly />
                    {isPeeking && !gameOver && (
                      <div className="sa-peek-badge">Kurz-Blick: {(peekRemainingMs / 1000).toFixed(1)}s</div>
                    )}
                  </div>
                ) : (
                  <div className="card sa-blind-cover" style={{ width: '100%', height: '100%' }}>
                    <Icon name="eye" size={40} className="sa-blind-eye" />
                    <div>
                      <h2 className="sa-mb-8">Brett verdeckt</h2>
                      <p className="small muted sa-hero-desc">
                        {sans.length === 0
                          ? 'Startstellung im Kopf. Gib deinen ersten Zug ein.'
                          : `Halbzug ${sans.length} · Letzter: ${formatSan(sans[sans.length - 1], 'de')}`}
                      </p>
                    </div>

                    {chess.inCheck() && <span className="badge is-danger">Schach!</span>}

                    <div className="row wrap sa-center-row sa-mt-4">
                      <Button onClick={triggerPeek}>
                        <Icon name="eye" size={16} />
                        Kurz zeigen (3,5s)
                      </Button>
                      {sans.length > 0 && voiceEnabled && (
                        <Button
                          variant="ghost"
                          onClick={() => speakMove(formatSan(sans[sans.length - 1], 'de'), sans.length % 2 === 1 ? 'Weiß' : 'Schwarz')}
                        >
                          <Icon name="volume" size={16} />
                          Vorlesen
                        </Button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Kompakte mobile Zugeingabe direkt unter dem Brett (kein Scrollen!) */}
          {mode === 'play' && !gameOver && (
            <form className="only-mobile row gap-6 sa-full-width" onSubmit={handleMoveSubmit}>
              <input
                type="text"
                className="input grow"
                style={{ minHeight: 40 }}
                placeholder="Zug: e4, Sf3, O-O …"
                value={moveInput}
                onChange={(e) => {
                  setMoveInput(e.target.value);
                  if (moveError) setMoveError(null);
                }}
                disabled={!isUserTurn || botThinking}
                autoComplete="off"
              />
              <Button type="submit" variant="primary" size="sm" disabled={!isUserTurn || botThinking || !moveInput.trim()}>
                Ziehen
              </Button>
            </form>
          )}

          {/* Desktop Move History */}
          {movePairs.length > 0 && (
            <div className="only-desktop card sa-card-compact sa-full-width" style={{ maxWidth: 'min(100%, 920px)' }}>
              <div className="sa-blind-moves">
                {movePairs.map((p) => (
                  <span key={p.num}>
                    <span className="dim">{p.num}.</span> {p.w} {p.b ?? ''}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="side-panel">{controlsContent}</div>
      </div>

      {/* Kompakte mobile Aktionsleiste unten (< 1024 px): kein Scrollen */}
      <div className="sa-mobile-dock" role="toolbar" aria-label="Blindschach-Steuerung">
        <div className="sa-dock-group">
          <button type="button" className="sa-dock-btn" onClick={triggerPeek} disabled={isPeeking} aria-label="Kurz zeigen" title="Kurz zeigen">
            <Icon name="eye" size={20} />
            <span className="sa-dock-label">Zeigen</span>
          </button>
          <button
            type="button"
            className={`sa-dock-btn ${mode === 'quiz' ? 'is-active' : ''}`}
            onClick={() => {
              openQuizMode();
              setSheetOpen(true);
            }}
            aria-label="Felder abfragen"
            title="Felder abfragen"
          >
            <Icon name="target" size={20} />
            <span className="sa-dock-label">Quiz</span>
          </button>
          <button
            type="button"
            className={`sa-dock-btn ${mode === 'reconstruct' ? 'is-active' : ''}`}
            onClick={() => {
              setMode('reconstruct');
              setSheetOpen(true);
            }}
            aria-label="Rekonstruieren"
            title="Rekonstruieren"
          >
            <Icon name="grid" size={20} />
            <span className="sa-dock-label">Aufbau</span>
          </button>
        </div>
        <button type="button" className="sa-dock-btn is-primary" onClick={() => setSheetOpen(true)} aria-label="Optionen und Eingabe">
          <Icon name="more" size={18} />
          <span>Optionen</span>
        </button>
      </div>

      <Dialog open={sheetOpen} onClose={() => setSheetOpen(false)} title="Blindschach">
        {controlsContent}
      </Dialog>
    </Page>
  );
}
