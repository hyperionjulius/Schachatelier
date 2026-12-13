import { useMemo, useState } from 'react';
import { Chess } from 'chess.js';
import type { Key } from '@lichess-org/chessground/types';
import Board, { type DrawShape } from '../components/Board';
import Icon from '../components/Icon';
import { useStore } from '../lib/store';
import { isDue } from '../lib/srs';
import { getEngine, lineToCp, winPercent } from '../lib/engine';
import { formatSan, moveToUci, turnColor } from '../lib/chess';
import { navigate } from '../lib/router';
import { playSound } from '../lib/sound';
import { CLS } from '../lib/review';
import type { MistakeCard } from '../lib/types';

export default function Mistakes() {
  const all = useStore((s) => s.mistakes);
  const notation = useStore((s) => s.settings.notation);
  const [queue] = useState<MistakeCard[]>(() => {
    const due = all.filter((m) => isDue(m.card));
    return (due.length ? due : [...all].sort((a, b) => a.card.due - b.card.due).slice(0, 10)).slice(0, 25);
  });
  const [i, setI] = useState(0);
  const [status, setStatus] = useState<'try' | 'wrong' | 'right' | 'shown'>('try');
  const [tried, setTried] = useState('');
  const [fen, setFen] = useState(queue[0]?.fen ?? '');
  const [checking, setChecking] = useState(false);
  const [score, setScore] = useState({ ok: 0, total: 0 });
  const item = queue[i];
  const color = item ? turnColor(item.fen) : 'white';

  const shapes = useMemo<DrawShape[]>(() => (item && status === 'shown' ? [{ orig: item.best.slice(0, 2) as Key, dest: item.best.slice(2, 4) as Key, brush: 'best' }] : []), [item, status]);

  if (!all.length || !item) {
    return (
      <div className="page">
        <div className="card empty">
          <div className="big">🪞</div>
          <h2>{all.length ? 'Sitzung beendet' : 'Noch keine Partiefehler gesammelt'}</h2>
          <p className="muted" style={{ margin: '8px 0 18px', maxWidth: 520, marginInline: 'auto' }}>
            {all.length
              ? `Du hast ${score.ok} von ${score.total} Stellungen richtig gelöst.`
              : 'Spiele Partien gegen Bots und lass sie analysieren. Jeder Fehler, Patzer und jede verpasste Chance landet hier – als Aufgabe mit verteilter Wiederholung.'}
          </p>
          <button className="btn btn-primary" onClick={() => navigate(all.length ? '/puzzles' : '/play')}>
            {all.length ? 'Zurück' : 'Partie spielen'}
          </button>
        </div>
      </div>
    );
  }

  const record = (ok: boolean) => {
    useStore.getState().reviewMistake(item.id, ok);
    setScore((s) => ({ ok: s.ok + (ok ? 1 : 0), total: s.total + 1 }));
  };

  const onMove = async (from: string, to: string, promotion?: string) => {
    if (status === 'right' || status === 'shown') return;
    const c = new Chess(item.fen);
    let mv;
    try {
      mv = c.move({ from, to, promotion });
    } catch {
      return;
    }
    const uci = moveToUci(mv);
    let ok = uci === item.best;
    if (!ok && mv.san !== item.played) {
      setChecking(true);
      const [b, a] = await Promise.all([getEngine('analysis').search(item.fen, { depth: 12 }), getEngine('analysis').search(c.fen(), { depth: 12 })]);
      setChecking(false);
      const pov = (cp: number) => (color === 'white' ? winPercent(cp) : 100 - winPercent(cp));
      const after = a.lines[0] ? lineToCp(a.lines[0]) : c.isCheckmate() ? (c.turn() === 'w' ? -10000 : 10000) : 0;
      ok = pov(lineToCp(b.lines[0])) - pov(after) < 5;
    }
    setTried(mv.san);
    if (ok) {
      playSound('success');
      setFen(c.fen());
      setStatus('right');
      if (status === 'try') record(true);
    } else {
      playSound('error');
      if (status === 'try') record(false);
      setStatus('wrong');
    }
  };

  const next = () => {
    const n = i + 1;
    setI(n);
    setStatus('try');
    setTried('');
    setFen(queue[n]?.fen ?? '');
  };

  return (
    <div className="page page-wide">
      <div className="board-layout">
        <div className="board-col">
          <div className="board-size no-eval">
            <Board fen={fen} orientation={color} movable={status === 'try' || status === 'wrong' ? color : null} onMove={(f, t, p) => void onMove(f, t, p)} shapes={shapes} className={status === 'wrong' ? 'shake' : ''} />
          </div>
        </div>
        <div className="side-panel">
          <div className="card">
            <div className="spread">
              <span className="badge gold">Meine Partiefehler</span>
              <span className="tiny dim">
                {i + 1} / {queue.length}
              </span>
            </div>
            <h2 style={{ marginTop: 8 }}>Finde den besseren Zug</h2>
            <p className="small muted" style={{ marginTop: 4 }}>
              In deiner Partie hast du hier <b style={{ color: CLS[item.cls].color }}>{formatSan(item.played, notation)}</b> gespielt ({CLS[item.cls].label.toLowerCase()}). Du spielst {color === 'white' ? 'Weiß' : 'Schwarz'}.
            </p>
          </div>
          {status === 'wrong' && (
            <div className="feedback bad fade-in">
              <div className="icon">✕</div>
              <div>
                <h3>{formatSan(tried, notation)} reicht nicht</h3>
                <p>Versuch es nochmal oder sieh dir die Lösung an.</p>
              </div>
            </div>
          )}
          {status === 'right' && (
            <div className="feedback good fade-in">
              <div className="icon">✓</div>
              <div>
                <h3>Richtig!</h3>
                <p>{moveToUci(new Chess(item.fen).move(tried)) === item.best ? 'Genau der Zug der Engine.' : `Auch gut – die Engine empfiehlt ${formatSan(item.bestSan, notation)}.`}</p>
              </div>
            </div>
          )}
          {status === 'shown' && (
            <div className="feedback warn fade-in">
              <div className="icon">!</div>
              <div>
                <h3>Bester Zug: {formatSan(item.bestSan, notation)}</h3>
                <p>Diese Stellung kommt bald wieder.</p>
              </div>
            </div>
          )}
          {checking && (
            <div className="small muted">
              <span className="spinner" style={{ width: 12, height: 12 }} /> Zug wird geprüft …
            </div>
          )}
          <button className="btn btn-ghost" onClick={() => navigate(`/review/${item.gameId}`)}>
            Zur Partie
          </button>
          <div className="board-controls">
            {(status === 'try' || status === 'wrong') && (
              <button
                className="btn wide"
                onClick={() => {
                  if (status === 'try') record(false);
                  setStatus('shown');
                }}
              >
                <Icon name="eye" /> Lösung
              </button>
            )}
            {(status === 'right' || status === 'shown') && (
              <button className="btn btn-primary btn-lg wide" onClick={next} autoFocus>
                Weiter <Icon name="right" />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
