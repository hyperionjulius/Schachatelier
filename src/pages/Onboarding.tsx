import { useCallback, useEffect, useRef, useState } from 'react';
import { Button, Icon, IconButton, Page, PageHeader, back, navigate, type IconName } from '../design/react/index.ts';
import Board from '../components/Board';
import { usePuzzle } from '../components/usePuzzle';
import { pickPuzzle, loadBand } from '../lib/puzzles';
import { useStore } from '../lib/store';
import { useBoardLayout } from '../lib/useBoardLayout';
import type { Puzzle } from '../lib/types';
import { LEVELS, startLevel } from '../lib/path';
import { COURSES, LEVELS as COURSE_LEVELS } from '../data/courses';
import { recommendedLevel } from './Openings';

const SELF: { level: number; rating: number; icon: IconName; title: string; sub: string }[] = [
  { level: 0, rating: 550, icon: 'cap', title: 'Ich lerne gerade die Regeln', sub: 'Ich weiß, wie die Figuren ziehen, habe aber kaum gespielt.' },
  { level: 1, rating: 950, icon: 'puzzle', title: 'Ich spiele ab und zu', sub: 'Gelegentliche Partien mit Freunden oder online.' },
  { level: 2, rating: 1350, icon: 'sword', title: 'Ich spiele regelmäßig', sub: 'Online etwa 1000–1600, ich kenne Gabeln und Fesselungen.' },
  { level: 3, rating: 1750, icon: 'trophy', title: 'Ich bin Vereins- oder Turnierspieler', sub: 'Online 1600+, ich kenne meine Eröffnungen.' },
];

const TEST_LEN = 10;

export default function Onboarding() {
  const profile = useStore((s) => s.profile);
  const { panelCollapsed, togglePanel } = useBoardLayout();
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
      <Page width="narrow">
        <PageHeader title="Einstufung" back="/" />
        <div className="hero sa-center-hero">
          <img src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" className="sa-onboard-logo" />
          <h2 className="sa-hero-title">
            Willkommen im Schach<span className="sa-text-accent">atelier</span>
          </h2>
          <p className="muted sa-hero-desc">
            Dein persönlicher Schachtrainer: echte Taktikaufgaben, Eröffnungskurse mit verteilter Wiederholung, Bots mit Persönlichkeit und eine Partieanalyse, die aus deinen Fehlern Trainingsaufgaben macht.
          </p>
          <input className="input sa-onboard-input" placeholder="Wie heißt du? (optional)" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && setStep(1)} />
          <div className="btn-row sa-center-row sa-mt-16">
            <Button variant="primary" size="lg" onClick={() => setStep(1)}>
              Los geht’s <Icon name="right" size={18} />
            </Button>
            <Button variant="ghost" size="lg" onClick={() => navigate('/')}>
              Zurück zur Übersicht
            </Button>
          </div>
        </div>
      </Page>
    );
  }

  if (step === 1) {
    return (
      <Page width="narrow">
        <PageHeader title="Wie gut spielst du schon?" back="/" />
        <p className="muted sa-mb-16">
          Danach folgt ein kurzer Test mit {TEST_LEN} Aufgaben, die sich deinem Niveau anpassen. So startest du genau dort, wo du stehst – ohne dich durch Grundlagen zu langweilen.
        </p>
        <div className="list is-boxed">
          {SELF.map((s) => (
            <button key={s.level} type="button" className="list-row" onClick={() => startTest(s)}>
              <span className="list-lead is-accent">
                <Icon name={s.icon} size={20} />
              </span>
              <span className="list-body">
                <span className="list-title">{s.title}</span>
                <span className="list-meta is-wrap">{s.sub}</span>
              </span>
              <span className="list-trail">
                <Icon name="right" size={20} />
              </span>
            </button>
          ))}
        </div>
        <div className="btn-row sa-center-row sa-mt-16">
          <Button variant="ghost" size="sm" onClick={() => finish(SELF[0].rating, 0)}>
            Test überspringen und als Einsteiger starten
          </Button>
          <Button variant="ghost" size="sm" onClick={() => navigate('/')}>
            Zurück zur Übersicht
          </Button>
        </div>
      </Page>
    );
  }

  if (step === 2) {
    return (
      <Page width="wide" className="sa-board-page">
        <header className="sa-mobile-topbar">
          <IconButton icon="left" size="sm" label="Zurück" onClick={() => back('/')} />
          <div className="sa-mobile-top-main">
            <span aria-hidden className={`sa-turn-dot ${pz.userColor === 'white' ? 'is-white' : 'is-black'}`} />
            <span className="sa-mobile-top-title sa-tnum">
              {Math.min(count + 1, TEST_LEN)}/{TEST_LEN}
            </span>
            {lastResult !== null && (
              <span className={`badge ${lastResult ? 'is-success' : 'is-danger'}`}>
                {lastResult ? 'Richtig' : 'Falsch'}
              </span>
            )}
          </div>
        </header>

        <PageHeader
          title="Einstufungstest"
          back="/"
          actions={
            <IconButton
              icon="panelRight"
              size="sm"
              label={panelCollapsed ? 'Status-Leiste einblenden' : 'Status-Leiste einklappen'}
              active={!panelCollapsed}
              onClick={togglePanel}
            />
          }
        />

        <div className="board-layout" data-panel-collapsed={panelCollapsed ? '' : undefined}>
          <div className="board-col">
            <div className="only-mobile sa-full-width">
              <div className="progress">
                <span style={{ width: `${(count / TEST_LEN) * 100}%` }} />
              </div>
            </div>
            <div className="sa-board-fit">
              <div className="board-row">
                <div className="board-size no-eval">
                  <Board fen={pz.fen} orientation={pz.userColor} movable={pz.movable} lastMove={pz.lastMove} check={pz.check} onMove={pz.onMove} />
                </div>
              </div>
            </div>
          </div>
          <div className="side-panel">
            <div className="card stack">
              <span className="badge is-accent" style={{ alignSelf: 'flex-start' }}>Einstufungstest</span>
              <h2>
                Aufgabe {Math.min(count + 1, TEST_LEN)} von {TEST_LEN}
              </h2>
              <div className="progress">
                <span style={{ width: `${(count / TEST_LEN) * 100}%` }} />
              </div>
              <div className="sa-step-dots">
                {Array.from({ length: TEST_LEN }, (_, i) => (
                  <div key={i} className={`sa-step-dot ${history[i] === undefined ? '' : history[i] ? 'is-win' : 'is-loss'}`} />
                ))}
              </div>
            </div>
            {lastResult === null ? (
              <div className="notice">
                <Icon name="puzzle" size={20} />
                <div className="notice-body">
                  <div className="notice-title">Finde den besten Zug für {pz.userColor === 'white' ? 'Weiß' : 'Schwarz'}</div>
                  <div>Nimm dir Zeit. Ein falscher Zug beendet die Aufgabe.</div>
                </div>
              </div>
            ) : lastResult ? (
              <div className="notice is-success fade-in">
                <Icon name="checkCircle" size={20} />
                <div className="notice-body">
                  <div className="notice-title">Richtig!</div>
                  <div>Die nächste Aufgabe wird etwas schwerer.</div>
                </div>
              </div>
            ) : (
              <div className="notice is-danger fade-in">
                <Icon name="x" size={20} />
                <div className="notice-body">
                  <div className="notice-title">Nicht ganz</div>
                  <div>Kein Problem – die nächste wird etwas leichter.</div>
                </div>
              </div>
            )}
            <p className="text-xs muted">Die Aufgaben stammen aus echten Lichess-Partien. Dein Ergebnis bestimmt deine Startwertung, die passenden Eröffnungskurse und Bot-Gegner.</p>
            <Button variant="ghost" size="sm" icon="left" onClick={() => navigate('/')}>
              Zurück zur Übersicht
            </Button>
          </div>
        </div>
      </Page>
    );
  }

  const lvl = LEVELS[startLevel(useStore.getState())];
  const rec = recommendedLevel(estimate);
  const recCourses = COURSES.filter((c) => c.level === rec).slice(0, 3);
  return (
    <Page width="narrow">
      <PageHeader title="Deine Einstufung" back="/" />
      <div className="hero sa-center-hero">
        <div className="text-sm muted">Deine Einstufung</div>
        <div className="sa-big-score num">{estimate}</div>
        <div className="sa-mt-8">
          <span className="badge is-success">
            Stufe {lvl.n}: {lvl.name}
          </span>
        </div>
        <p className="muted sa-hero-desc">
          {lvl.desc} Deine Aufgaben, Eröffnungen und Bot-Gegner sind ab jetzt darauf abgestimmt – und passen sich mit jedem Training weiter an.
        </p>
      </div>
      <div className="card section stack">
        <h3>Empfohlene Eröffnungen für den Start ({COURSE_LEVELS[rec].name})</h3>
        <div className="list is-boxed">
          {recCourses.map((c) => (
            <button key={c.id} type="button" className="list-row" onClick={() => navigate(`/openings/${c.id}`)}>
              <span className="list-lead">
                <Icon name="book" size={20} />
              </span>
              <span className="list-body">
                <span className="list-title">{c.name}</span>
                <span className="list-meta">{c.tagline}</span>
              </span>
              <span className="list-trail">
                <span className="badge">{c.side === 'white' ? 'Weiß' : 'Schwarz'}</span>
              </span>
            </button>
          ))}
        </div>
      </div>
      <div className="btn-row sa-center-row sa-mt-16">
        <Button variant="primary" size="lg" onClick={() => navigate('/')}>
          Zur Startseite <Icon name="right" size={18} />
        </Button>
      </div>
    </Page>
  );
}
