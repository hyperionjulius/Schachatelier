import { useCallback, useEffect, useRef, useState } from 'react';
import Board from '../components/Board';
import Icon from '../components/Icon';
import { usePuzzle } from '../components/usePuzzle';
import { pickPuzzle, loadBand } from '../lib/puzzles';
import { useStore } from '../lib/store';
import { navigate } from '../lib/router';
import type { Puzzle } from '../lib/types';
import { LEVELS, startLevel } from '../lib/path';
import { COURSES, LEVELS as COURSE_LEVELS } from '../data/courses';
import { recommendedLevel } from './Openings';

const SELF = [
  { level: 0, rating: 550, icon: 'cap', title: 'Ich lerne gerade die Regeln', sub: 'Ich weiß, wie die Figuren ziehen, habe aber kaum gespielt.' },
  { level: 1, rating: 950, icon: 'puzzle', title: 'Ich spiele ab und zu', sub: 'Gelegentliche Partien mit Freunden oder online.' },
  { level: 2, rating: 1350, icon: 'sword', title: 'Ich spiele regelmäßig', sub: 'Online etwa 1000–1600, ich kenne Gabeln und Fesselungen.' },
  { level: 3, rating: 1750, icon: 'trophy', title: 'Ich bin Vereins- oder Turnierspieler', sub: 'Online 1600+, ich kenne meine Eröffnungen.' },
];

const TEST_LEN = 10;

export default function Onboarding() {
  const profile = useStore((s) => s.profile);
  const [step, setStep] = useState(0);
  const [name, setName] = useState(profile.name);
  const [self, setSelf] = useState<(typeof SELF)[number] | null>(null);
  const [estimate, setEstimate] = useState(1000);
  const [stepSize, setStepSize] = useState(320);
  const [count, setCount] = useState(0);
  const [puzzle, setPuzzle] = useState<Puzzle | null>(null);
  const [history, setHistory] = useState<boolean[]>([]);
  const [lastResult, setLastResult] = useState<boolean | null>(null);
  const used = useRef(new Set<string>());
  const estRef = useRef(estimate);
  estRef.current = estimate;

  const load = useCallback(async (r: number) => {
    const p = await pickPuzzle({ rating: r, exclude: used.current, spread: 60 });
    if (p) used.current.add(p.id);
    setPuzzle(p);
  }, []);

  const startTest = (s: (typeof SELF)[number]) => {
    setSelf(s);
    setEstimate(s.rating);
    setStepSize(320);
    setCount(0);
    setHistory([]);
    setStep(2);
    void loadBand(s.rating);
    void load(s.rating);
  };

  const finish = (rating: number, level: number) => {
    const r = Math.round(Math.max(400, Math.min(2700, rating)));
    useStore.getState().setProfile({ name: name.trim() });
    useStore.getState().placement(r, level);
    setEstimate(r);
    setStep(3);
  };

  const pz = usePuzzle(step === 2 ? puzzle : null, {
    onResult: (win) => {
      setLastResult(win);
      setHistory((h) => [...h, win]);
      const next = estRef.current + (win ? stepSize : -stepSize);
      const n = count + 1;
      setTimeout(
        () => {
          setLastResult(null);
          if (n >= TEST_LEN) finish(next, self?.level ?? 1);
          else {
            setEstimate(next);
            setStepSize((s) => Math.max(60, Math.round(s * 0.72)));
            setCount(n);
            void load(next);
          }
        },
        win ? 700 : 1400,
      );
    },
  });

  useEffect(() => {
    // falscher Zug beendet die Testaufgabe sofort – Lösung wird kurz gezeigt
    if (pz.status === 'wrong') pz.showSolution();
  }, [pz.status, pz]);

  if (step === 0) {
    return (
      <div className="page" style={{ maxWidth: 640, paddingTop: 60 }}>
        <div className="hero" style={{ textAlign: 'center', padding: '44px 32px' }}>
          <img src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" style={{ width: 84, height: 84 }} />
          <h1 style={{ fontSize: 34, marginTop: 14 }}>
            Willkommen im Schach<span style={{ color: 'var(--accent)' }}>atelier</span>
          </h1>
          <p className="muted" style={{ margin: '12px auto 24px', maxWidth: 460 }}>
            Dein persönlicher Schachtrainer: echte Taktikaufgaben, Eröffnungskurse mit verteilter Wiederholung, Bots mit Persönlichkeit und eine Partieanalyse, die aus deinen Fehlern Trainingsaufgaben macht.
          </p>
          <input className="input" style={{ maxWidth: 320, textAlign: 'center', fontSize: 16 }} placeholder="Wie heißt du? (optional)" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && setStep(1)} />
          <div className="row wrap" style={{ justifyContent: 'center', marginTop: 18, gap: 10 }}>
            <button className="btn btn-primary btn-lg" onClick={() => setStep(1)}>
              Los geht’s <Icon name="right" />
            </button>
            <button className="btn btn-ghost btn-lg" onClick={() => navigate('/')}>
              Zurück zur Übersicht
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (step === 1) {
    return (
      <div className="page" style={{ maxWidth: 760, paddingTop: 40 }}>
        <h1 style={{ textAlign: 'center' }}>Wie gut spielst du schon?</h1>
        <p className="muted" style={{ textAlign: 'center', margin: '8px 0 24px' }}>
          Danach folgt ein kurzer Test mit {TEST_LEN} Aufgaben, die sich deinem Niveau anpassen. So startest du genau dort, wo du stehst – ohne dich durch Grundlagen zu langweilen.
        </p>
        <div className="col" style={{ gap: 10 }}>
          {SELF.map((s) => (
            <div key={s.level} className="line-item" style={{ padding: 18 }} onClick={() => startTest(s)}>
              <div
                style={{
                  width: 40,
                  height: 40,
                  borderRadius: 10,
                  background: 'var(--panel-2)',
                  border: '1px solid var(--line-2)',
                  display: 'grid',
                  placeItems: 'center',
                  color: 'var(--accent)',
                  flexShrink: 0,
                }}
              >
                <Icon name={s.icon} size={20} />
              </div>
              <div className="grow">
                <div style={{ fontWeight: 700, fontSize: 16 }}>{s.title}</div>
                <div className="small muted">{s.sub}</div>
              </div>
              <Icon name="right" />
            </div>
          ))}
        </div>
        <div className="row wrap" style={{ justifyContent: 'center', marginTop: 18, gap: 10 }}>
          <button className="btn btn-ghost btn-sm" onClick={() => finish(SELF[0].rating, 0)}>
            Test überspringen und als Einsteiger starten
          </button>
          <button className="btn btn-ghost btn-sm" onClick={() => navigate('/')}>
            Zurück zur Übersicht
          </button>
        </div>
      </div>
    );
  }

  if (step === 2) {
    return (
      <div className="page page-wide">
        <div className="board-layout">
          <div className="board-col">
            <div className="board-size no-eval">
              <Board fen={pz.fen} orientation={pz.userColor} movable={pz.movable} lastMove={pz.lastMove} check={pz.check} onMove={pz.onMove} />
            </div>
          </div>
          <div className="side-panel">
            <div className="card">
              <div className="badge blue">Einstufungstest</div>
              <h2 style={{ marginTop: 8 }}>
                Aufgabe {Math.min(count + 1, TEST_LEN)} von {TEST_LEN}
              </h2>
              <div className="progress blue" style={{ marginTop: 10 }}>
                <div style={{ width: `${(count / TEST_LEN) * 100}%` }} />
              </div>
              <div className="row" style={{ gap: 4, marginTop: 12 }}>
                {Array.from({ length: TEST_LEN }, (_, i) => (
                  <div key={i} style={{ flex: 1, height: 8, borderRadius: 4, background: history[i] === undefined ? 'var(--panel-3)' : history[i] ? 'var(--accent)' : 'var(--red)' }} />
                ))}
              </div>
            </div>
            {lastResult === null ? (
              <div className="feedback info">
                <div className="icon">♞</div>
                <div>
                  <h3>Finde den besten Zug für {pz.userColor === 'white' ? 'Weiß' : 'Schwarz'}</h3>
                  <p>Nimm dir Zeit. Ein falscher Zug beendet die Aufgabe.</p>
                </div>
              </div>
            ) : lastResult ? (
              <div className="feedback good fade-in">
                <div className="icon">✓</div>
                <div>
                  <h3>Richtig!</h3>
                  <p>Die nächste Aufgabe wird etwas schwerer.</p>
                </div>
              </div>
            ) : (
              <div className="feedback bad fade-in">
                <div className="icon">✕</div>
                <div>
                  <h3>Nicht ganz</h3>
                  <p>Kein Problem – die nächste wird etwas leichter.</p>
                </div>
              </div>
            )}
            <p className="tiny dim">Die Aufgaben stammen aus echten Lichess-Partien. Dein Ergebnis bestimmt deine Startwertung, die passenden Eröffnungskurse und Bot-Gegner.</p>
            <button className="btn btn-ghost btn-sm" onClick={() => navigate('/')}>
              <Icon name="left" /> Zurück zur Übersicht
            </button>
          </div>
        </div>
      </div>
    );
  }

  const lvl = LEVELS[startLevel(useStore.getState())];
  const rec = recommendedLevel(estimate);
  const recCourses = COURSES.filter((c) => c.level === rec).slice(0, 3);
  return (
    <div className="page" style={{ maxWidth: 720, paddingTop: 40 }}>
      <div className="hero" style={{ textAlign: 'center', padding: '40px 28px' }}>
        <div className="small muted">Deine Einstufung</div>
        <div style={{ fontSize: 72, fontWeight: 850, lineHeight: 1.05, fontFamily: 'var(--font-display)' }}>{estimate}</div>
        <div className="row" style={{ justifyContent: 'center', marginTop: 8 }}>
          <span className="badge green">
            Stufe {lvl.n}: {lvl.name}
          </span>
        </div>
        <p className="muted" style={{ margin: '16px auto 0', maxWidth: 480 }}>
          {lvl.desc} Deine Aufgaben, Eröffnungen und Bot-Gegner sind ab jetzt darauf abgestimmt – und passen sich mit jedem Training weiter an.
        </p>
      </div>
      <div className="card section">
        <h3 style={{ marginBottom: 10 }}>Empfohlene Eröffnungen für den Start ({COURSE_LEVELS[rec].name})</h3>
        <div className="col" style={{ gap: 8 }}>
          {recCourses.map((c) => (
            <div key={c.id} className="line-item" onClick={() => navigate(`/openings/${c.id}`)}>
              <Icon name="book" size={16} className="dim" />
              <div className="grow">
                <div style={{ fontWeight: 650 }}>{c.name}</div>
                <div className="tiny muted">{c.tagline}</div>
              </div>
              <span className={`badge ${c.side === 'white' ? 'gray' : 'purple'}`}>{c.side === 'white' ? 'Weiß' : 'Schwarz'}</span>
            </div>
          ))}
        </div>
      </div>
      <div style={{ textAlign: 'center', marginTop: 22 }}>
        <button className="btn btn-primary btn-lg" onClick={() => navigate('/')}>
          Zum Dashboard <Icon name="right" />
        </button>
      </div>
    </div>
  );
}
