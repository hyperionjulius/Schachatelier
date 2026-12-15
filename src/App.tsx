import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import Icon from './components/Icon';
import GameSetupModal from './components/GameSetupModal';
import { drawer, useDrawerState } from './lib/drawer';
import { Modal, Toasts } from './components/ui';
import { goBack, match, navigate, useRoute } from './lib/router';
import { useStore } from './lib/store';
import { applyAppearance, applyUiAppearance, subscribeSystemScheme } from './lib/appearance';
import Home from './pages/Home';
import Puzzles from './pages/Puzzles';
import PuzzleTrainer from './pages/PuzzleTrainer';
import Storm from './pages/Storm';
import Openings from './pages/Openings';
import CourseDetail from './pages/CourseDetail';
import LineTrainer from './pages/LineTrainer';
import Explorer from './pages/Explorer';
import RepertoireEditor from './pages/RepertoireEditor';
import Play from './pages/Play';
import Game from './pages/Game';
import Review from './pages/Review';
import Mistakes from './pages/Mistakes';
import Analysis from './pages/Analysis';
import Endgames, { EndgamePlay } from './pages/Endgames';
import Coordinates from './pages/Coordinates';
import Profile, { Games, PathPage } from './pages/Profile';
import Settings from './pages/Settings';
import Onboarding from './pages/Onboarding';
import LocalGame from './pages/LocalGame';
import ChessClock from './pages/ChessClock';
import ImportGames from './pages/ImportGames';
import Blindfold from './pages/Blindfold';
import LichessHub from './pages/LichessHub';
import LichessGame from './pages/LichessGame';
import LichessPuzzles from './pages/LichessPuzzles';
import LichessTv from './pages/LichessTv';
import { onLichessEvent, startLichess, useLichess, type ChallengeInfo, type LiveGameInfo } from './lib/lichess';
import { toast } from './components/ui';

const NAV = [
  { to: '/', icon: 'home', label: 'Start', match: (p: string) => p === '/' || p === '/path' },
  { to: '/puzzles', icon: 'puzzle', label: 'Aufgaben', match: (p: string) => p.startsWith('/puzzles') || p === '/storm' || p === '/mistakes' || p === '/coordinates' },
  { to: '/openings', icon: 'book', label: 'Eröffnungen', match: (p: string) => p.startsWith('/opening') || p === '/explorer' || p.startsWith('/repertoire') },
  { to: '/play', icon: 'bot', label: 'Spielen', match: (p: string) => p.startsWith('/play') || p.startsWith('/review') || p === '/games' || p === '/import' || p === '/local' || p === '/clock' || p.startsWith('/lichess') },
  { to: '/analysis', icon: 'chart', label: 'Analyse', match: (p: string) => p === '/analysis' },
  { to: '/blindfold', icon: 'eye', label: 'Blindschach', match: (p: string) => p === '/blindfold' },
  { to: '/endgames', icon: 'crown', label: 'Endspiele', match: (p: string) => p.startsWith('/endgames') },
  { to: '/profile', icon: 'user', label: 'Profil', match: (p: string) => p === '/profile' },
];

/** Hauptnavigation in der Desktop-AppBar: fünf ruhige Text-Tabs */
const PRIMARY_NAV = [
  { to: '/play', label: 'Spielen', match: (p: string) => p.startsWith('/play') },
  { to: '/openings', label: 'Eröffnungen', match: (p: string) => p.startsWith('/opening') || p.startsWith('/repertoire') },
  { to: '/puzzles', label: 'Training', match: (p: string) => p.startsWith('/puzzles') || p === '/mistakes' },
  { to: '/analysis', label: 'Analyse', match: (p: string) => p === '/analysis' },
  { to: '/lichess', label: 'Lichess', match: (p: string) => p.startsWith('/lichess') },
];

/** Weitere Bereiche im gruppierten „Mehr“-Menü der Desktop-AppBar */
const DESKTOP_MORE_GROUPS = [
  {
    label: 'Training',
    items: [
      { to: '/blindfold', icon: 'eye', label: 'Blindschach', match: (p: string) => p === '/blindfold' },
      { to: '/endgames', icon: 'crown', label: 'Endspiele', match: (p: string) => p.startsWith('/endgames') },
      { to: '/storm', icon: 'zap', label: 'Sturm', match: (p: string) => p === '/storm' },
      { to: '/coordinates', icon: 'target', label: 'Koordinaten', match: (p: string) => p === '/coordinates' },
    ],
  },
  {
    label: 'Partien & Werkzeuge',
    items: [
      { to: '/games', icon: 'grid', label: 'Partien', match: (p: string) => p === '/games' || p.startsWith('/review') },
      { to: '/import', icon: 'download', label: 'Importieren', match: (p: string) => p === '/import' },
      { to: '/explorer', icon: 'tree', label: 'Eröffnungsbaum', match: (p: string) => p === '/explorer' },
      { to: '/local', icon: 'users', label: 'Zu zweit', match: (p: string) => p === '/local' },
      { to: '/clock', icon: 'clock', label: 'Schachuhr', match: (p: string) => p === '/clock' },
    ],
  },
  {
    label: 'Fortschritt',
    items: [{ to: '/path', icon: 'cap', label: 'Lernpfad', match: (p: string) => p === '/path' }],
  },
];

const DESKTOP_MORE_ITEMS = DESKTOP_MORE_GROUPS.flatMap((g) => g.items);

/** Hauptpunkte der unteren Leiste auf dem Handy, der Rest steckt unter „Mehr“ */
const BOTTOM = NAV.filter((n) => ['/', '/puzzles', '/openings', '/play'].includes(n.to));

const MORE = [
  { to: '/lichess', icon: 'globe', label: 'Lichess' },
  { to: '/analysis', icon: 'chart', label: 'Analyse' },
  { to: '/blindfold', icon: 'eye', label: 'Blindschach' },
  { to: '/endgames', icon: 'crown', label: 'Endspiele' },
  { to: '/storm', icon: 'zap', label: 'Sturm' },
  { to: '/games', icon: 'grid', label: 'Partien' },
  { to: '/import', icon: 'download', label: 'Importieren' },
  { to: '/local', icon: 'users', label: 'Zu zweit' },
  { to: '/clock', icon: 'clock', label: 'Schachuhr' },
  { to: '/explorer', icon: 'tree', label: 'Eröffnungsbaum' },
  { to: '/coordinates', icon: 'target', label: 'Koordinaten' },
  { to: '/path', icon: 'cap', label: 'Lernpfad' },
  { to: '/profile', icon: 'user', label: 'Profil' },
  { to: '/einstellungen', icon: 'settings', label: 'Einstellungen' },
];

/**
 * Hauptseiten bleiben fertig gerendert im Dokument und werden nur aus- und eingeblendet (siehe .tab-hidden).
 * Feste Elemente (einmal erzeugt): React überspringt die Seiten, wenn sich nur die App-Hülle ändert.
 */
const TABS: Record<string, ReactNode> = {
  '/': <Home />,
  '/puzzles': <Puzzles />,
  '/openings': <Openings />,
  '/play': <Play />,
  '/profile': <Profile />,
};

/** Brett-Seiten: ohne untere Leiste, damit Brett und Steuerung den ganzen Platz bekommen */
const FOCUS = (p: string) =>
  !!match('/play/:bot', p) || !!match('/review/:id', p) || !!match('/endgames/:id', p) || !!match('/lichess/game/:id', p) ||
  ['/lichess/tv', '/lichess/puzzles', '/storm', '/clock', '/local', '/puzzles/train', '/mistakes', '/openings-train', '/analysis', '/coordinates', '/blindfold'].includes(p);

/** Seitenwechsel aus der App-Hülle – die Scrollposition regelt App selbst (Hauptseiten merken sie sich) */
const go = (to: string) => navigate(to, { keepScroll: true });

/** Echter Link (Mittelklick/neuer Tab am PC geht weiter), normaler Klick wechselt ohne Neuladen */
function link(to: string) {
  return {
    href: to,
    onClick: (e: MouseEvent) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
      e.preventDefault();
      go(to);
    },
  };
}

/** Titel und übergeordnete Seite für die Kopfzeile auf dem Handy */
function pageMeta(path: string): { title: string; parent: string } {
  const rules: [RegExp, string, string][] = [
    [/^\/puzzles\/train/, 'Aufgaben', '/puzzles'],
    [/^\/storm$/, 'Aufgaben-Sturm', '/puzzles'],
    [/^\/mistakes$/, 'Meine Partiefehler', '/puzzles'],
    [/^\/coordinates$/, 'Koordinaten', '/puzzles'],
    [/^\/openings\//, 'Eröffnungskurs', '/openings'],
    [/^\/openings-train/, 'Eröffnungstraining', '/openings'],
    [/^\/explorer$/, 'Eröffnungsbaum', '/openings'],
    [/^\/repertoire\//, 'Repertoire', '/openings'],
    [/^\/play\//, 'Partie', '/play'],
    [/^\/review\//, 'Partieanalyse', '/games'],
    [/^\/games$/, 'Meine Partien', '/play'],
    [/^\/import$/, 'Partien importieren', '/games'],
    [/^\/local$/, 'Zu zweit spielen', '/play'],
    [/^\/clock$/, 'Schachuhr', '/play'],
    [/^\/analysis$/, 'Analysebrett', '/'],
    [/^\/blindfold$/, 'Blindschach', '/'],
    [/^\/endgames$/, 'Endspiele', '/'],
    [/^\/endgames\//, 'Endspiel', '/endgames'],
    [/^\/path$/, 'Lernpfad', '/'],
    [/^\/(settings|einstellungen)(\/[a-z-]+)?$/, 'Einstellungen', '/'],
    [/^\/lichess$/, 'Lichess', '/play'],
    [/^\/lichess\/game\//, 'Lichess-Partie', '/lichess'],
    [/^\/lichess\/puzzles$/, 'Lichess-Aufgaben', '/lichess'],
    [/^\/lichess\/tv$/, 'Lichess-TV', '/lichess'],
  ];
  for (const [re, title, parent] of rules) if (re.test(path)) return { title, parent };
  return { title: 'Schachatelier', parent: '/' };
}

/** Einstellungen: /einstellungen, /einstellungen/<bereich> und der ältere Pfad /settings */
const isSettingsPath = (p: string) => p === '/settings' || p === '/einstellungen' || /^\/einstellungen\/[a-z-]+$/.test(p);

/** Bereich aus /einstellungen/<bereich>; leer für Übersicht bzw. /settings */
const settingsSection = (p: string) => (p.startsWith('/einstellungen/') ? p.slice('/einstellungen/'.length) : null);

/** Während einer laufenden Lichess-Partie erreichbar (alles ohne Engine, Tutor oder Eröffnungswissen) */
const LOCK_ALLOWED = (p: string) => p === '/' || isSettingsPath(p) || p === '/profile' || p === '/path' || p === '/clock' || p.startsWith('/lichess');

function FairPlayLock() {
  const games = useLichess((s) => s.live.games);
  const g = games.find((x) => x.speed !== 'correspondence') ?? games[0];
  return (
    <div className="page" style={{ maxWidth: 620 }}>
      <div className="card col" style={{ gap: 12, alignItems: 'center', textAlign: 'center', marginTop: 30 }}>
        <div style={{ width: 56, height: 56, borderRadius: 999, display: 'grid', placeItems: 'center', background: 'var(--panel-2)', border: '1px solid var(--line-2)', color: 'var(--gold)' }}>
          <Icon name="lock" size={26} />
        </div>
        <h2>Fair-Play-Sperre</h2>
        <p className="muted">
          Du spielst gerade eine Partie auf Lichess. Bis sie vorbei ist, sind Engine, Tutor, Eröffnungsbaum und Training gesperrt – Lichess verbietet jede Hilfe von außen.
        </p>
        {g && (
          <button className="btn btn-primary btn-lg" onClick={() => navigate(`/lichess/game/${g.gameId}`)}>
            <Icon name="play" /> Zurück zur Partie
          </button>
        )}
      </div>
    </div>
  );
}

function route(path: string): ReactNode {
  let p: Record<string, string> | null;
  if (TABS[path]) return TABS[path];
  if (path === '/puzzles/train') return <PuzzleTrainer />;
  if (path === '/storm') return <Storm />;
  if (path === '/mistakes') return <Mistakes />;
  if (path === '/coordinates') return <Coordinates />;
  if (path === '/openings-train') return <LineTrainer />;
  if ((p = match('/openings/:id', path))) return <CourseDetail id={p.id} />;
  if (path === '/explorer') return <Explorer />;
  if ((p = match('/repertoire/:id', path))) return <RepertoireEditor id={p.id} />;
  if ((p = match('/play/:bot', path))) return <Game botId={p.bot} />;
  if ((p = match('/review/:id', path))) return <Review id={p.id} />;
  if (path === '/games') return <Games />;
  if (path === '/import') return <ImportGames />;
  if (path === '/local') return <LocalGame />;
  if (path === '/clock') return <ChessClock />;
  if (path === '/analysis') return <Analysis />;
  if (path === '/blindfold') return <Blindfold />;
  if (path === '/endgames') return <Endgames />;
  if ((p = match('/endgames/:id', path))) return <EndgamePlay id={p.id} />;
  if (path === '/path') return <PathPage />;
  if (path === '/onboarding') return <Onboarding />;
  if (path === '/lichess') return <LichessHub />;
  if (path === '/lichess/puzzles') return <LichessPuzzles />;
  if (path === '/lichess/tv') return <LichessTv />;
  if ((p = match('/lichess/game/:id', path))) return <LichessGame key={p.id} id={p.id} />;
  return (
    <div className="page empty">
      <div className="big">
        <Icon name="search" size={28} />
      </div>
      <p>Diese Seite gibt es nicht.</p>
    </div>
  );
}

export default function App() {
  const { path, url } = useRoute();
  const boardTheme = useStore((s) => s.settings.boardTheme);
  const pieceSet = useStore((s) => s.settings.pieceSet);
  const colorScheme = useStore((s) => s.settings.colorScheme);
  const uiTheme = useStore((s) => s.settings.uiTheme);
  const accent = useStore((s) => s.settings.accent);
  const customAccent = useStore((s) => s.settings.customAccent);
  const uiFont = useStore((s) => s.settings.uiFont);
  const uiScale = useStore((s) => s.settings.uiScale);
  const density = useStore((s) => s.settings.density);
  const radius = useStore((s) => s.settings.radius);
  const reducedMotion = useStore((s) => s.settings.reducedMotion);
  const [sheet, setSheet] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [setupOpen, setSetupOpen] = useState(false);
  const moreRef = useRef<HTMLDivElement>(null);
  const drawerState = useDrawerState();
  const fairPlayLock = useLichess((s) => s.live.lock);
  const locked = fairPlayLock && !LOCK_ALLOWED(path);
  const [incoming, setIncoming] = useState<ChallengeInfo | null>(null);
  const isTab = !!TABS[path];
  const isSettings = isSettingsPath(path);
  const isSessionRoute = !isTab && !isSettings;
  // Besuchte Hauptseiten bleiben erhalten; nach dem Start werden alle im Leerlauf vorbereitet
  const [mounted, setMounted] = useState<Set<string>>(() => new Set(isTab ? [path] : []));
  // Aktive Nicht-Tab-Sitzung (z. B. Eröffnungstraining, Partie, Analyse) beim Besuch der Einstellungen erhalten
  const [preserved, setPreserved] = useState<{ url: string; node: ReactNode } | null>(() =>
    isSessionRoute ? { url, node: route(path) } : null,
  );
  if (isSessionRoute && !locked && preserved?.url !== url) {
    setPreserved({ url, node: route(path) });
  }
  const scrollPos = useRef<Record<string, number>>({});
  const current = useRef(path);

  useEffect(() => applyAppearance(boardTheme, pieceSet), [boardTheme, pieceSet]);

  // Lichess: Live-Kanal öffnen, neue Partien direkt öffnen, Herausforderungen melden
  useEffect(() => {
    startLichess();
    return onLichessEvent((event, data) => {
      if (event === 'gameStart') {
        const { game, initial } = data as { game: LiveGameInfo; initial: boolean };
        if (initial || !game?.gameId) return;
        if (location.pathname !== `/lichess/game/${game.gameId}`) {
          toast({ icon: '♞', title: 'Lichess-Partie beginnt', text: game.opponent?.username ? `gegen ${game.opponent.username}` : undefined });
          navigate(`/lichess/game/${game.gameId}`);
        }
      } else if (event === 'challenge') {
        const c = (data as { challenge: ChallengeInfo }).challenge;
        if (c?.direction === 'in' && c.status === 'created') setIncoming(c);
      } else if (event === 'challengeCanceled' || event === 'challengeDeclined') {
        const c = (data as { challenge: ChallengeInfo }).challenge;
        setIncoming((cur) => (cur && c && cur.id === c.id ? null : cur));
        if (event === 'challengeDeclined' && c?.direction !== 'in') toast({ icon: '✕', title: 'Herausforderung abgelehnt', text: c?.destUser?.name });
      }
    });
  }, []);

  // Oberfläche live anwenden (vor dem Zeichnen, damit helle Themes nicht dunkel aufblitzen);
  // „System“ folgt zusätzlich dem Hell/Dunkel-Wechsel des Geräts
  useLayoutEffect(() => {
    const apply = () => applyUiAppearance({ colorScheme, uiTheme, accent, customAccent, uiFont, uiScale, density, radius, reducedMotion });
    apply();
    if (colorScheme !== 'system') return;
    return subscribeSystemScheme(apply);
  }, [colorScheme, uiTheme, accent, customAccent, uiFont, uiScale, density, radius, reducedMotion]);

  // Menüs schließen, sobald sich die Seite ändert
  useEffect(() => {
    setSheet(false);
    setMoreOpen(false);
  }, [url]);

  // „Mehr“-Popover bei Klick außerhalb oder Escape schließen
  useEffect(() => {
    if (!moreOpen) return;
    const onDown = (e: globalThis.MouseEvent) => {
      if (moreRef.current && !moreRef.current.contains(e.target as Node)) setMoreOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMoreOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [moreOpen]);

  useEffect(() => {
    if (isTab && !mounted.has(path)) setMounted((m) => new Set(m).add(path));
  }, [isTab, path, mounted]);

  // Nach dem Start im Leerlauf eine Hauptseite nach der anderen vorbereiten
  useEffect(() => {
    const missing = Object.keys(TABS).find((t) => !mounted.has(t));
    if (!missing) return;
    const idle = typeof window.requestIdleCallback === 'function';
    const id = idle ? window.requestIdleCallback(() => setMounted((m) => new Set(m).add(missing)), { timeout: 3000 }) : window.setTimeout(() => setMounted((m) => new Set(m).add(missing)), 700);
    return () => (idle ? window.cancelIdleCallback(id) : clearTimeout(id));
  }, [mounted]);

  // Scrollposition je Hauptseite merken
  useEffect(() => {
    const onScroll = () => {
      scrollPos.current[current.current] = window.scrollY;
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);
  useLayoutEffect(() => {
    if (current.current === path) return;
    current.current = path;
    window.scrollTo(0, isTab ? (scrollPos.current[path] ?? 0) : 0);
  }, [path, isTab]);

  const focus = FOCUS(path);
  const meta = pageMeta(path);
  const topbar = !isTab;
  const moreActive = DESKTOP_MORE_ITEMS.some((m) => m.match(path));

  return (
    <div className={`app ${focus ? 'focus-mode' : ''} ${topbar ? 'has-topbar' : ''}`}>
      <header className="appbar">
        <a className="brand" {...link('/')} aria-label="Schachatelier Startseite">
          <svg viewBox="0 0 64 64" width="28" height="28" aria-hidden>
            <rect x="2" y="2" width="60" height="60" rx="15" style={{ fill: 'var(--panel)', stroke: 'var(--line-2)' }} strokeWidth="3" />
            <g transform="translate(8 7) scale(1.1)" fill="none" style={{ stroke: 'var(--accent-ink)' }} strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.6">
              <path style={{ fill: 'var(--accent)' }} d="M22 10c10.5 1 16.5 8 16 29H15c0-9 10-6.5 8-21" />
              <path style={{ fill: 'var(--accent)' }} d="M24 18c.38 2.91-5.55 7.37-8 9-3 2-2.82 4.34-5 4-1.042-.94 1.41-3.04 0-3-1 0 .19 1.23-1 2-1 0-4.003 1-4-4 0-2 6-12 6-12s1.89-1.9 2-3.5c-.73-.994-.5-2-.5-3 1-1 3 2.5 3 2.5h2s.78-1.992 2.5-3c1 0 1 3 1 3" />
              <path style={{ fill: 'var(--accent-ink)' }} d="M9.5 25.5a.5.5 0 1 1-1 0 .5.5 0 1 1 1 0m5.433-9.75a.5 1.5 30 1 1-.866-.5.5 1.5 30 1 1 .866.5" />
            </g>
          </svg>
          <span>Schachatelier</span>
        </a>
        <nav className="appbar-nav" aria-label="Hauptnavigation">
          {PRIMARY_NAV.map((n) => (
            <a
              key={n.to}
              {...link(n.to)}
              className={`appbar-link ${n.match(path) ? 'active' : ''}`}
              aria-current={n.match(path) ? 'page' : undefined}
            >
              {n.label}
            </a>
          ))}
          <div className="appbar-more-wrap" ref={moreRef}>
            <button
              type="button"
              className={`appbar-link ${moreOpen || moreActive ? 'active' : ''}`}
              onClick={() => setMoreOpen((v) => !v)}
              aria-expanded={moreOpen}
              aria-haspopup="menu"
            >
              Mehr
              <Icon name="down" className="caret" />
            </button>
            {moreOpen && (
              <div className="appbar-more-menu" role="menu">
                {DESKTOP_MORE_GROUPS.map((group) => (
                  <div key={group.label} className="appbar-more-group">
                    <div className="appbar-more-label">{group.label}</div>
                    {group.items.map((m) => (
                      <a
                        key={m.to}
                        {...link(m.to)}
                        role="menuitem"
                        className={`appbar-more-item ${m.match(path) ? 'active' : ''}`}
                        onClick={(e) => {
                          setMoreOpen(false);
                          link(m.to).onClick(e);
                        }}
                      >
                        <Icon name={m.icon} />
                        {m.label}
                      </a>
                    ))}
                  </div>
                ))}
              </div>
            )}
          </div>
        </nav>
        <div className="appbar-right">
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => setSetupOpen(true)}
            title="Neue Partie"
            aria-label="Neue Partie"
          >
            <Icon name="plus" />
            Neu
          </button>
          <a
            {...link('/profile')}
            className={`appbar-icon-btn ${path === '/profile' ? 'active' : ''}`}
            aria-label="Profil"
            title="Profil"
          >
            <Icon name="user" />
          </a>
          <a
            {...link('/einstellungen')}
            onClick={(e) => {
              if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
              e.preventDefault();
              if (isSettings) {
                if (preserved) navigate(preserved.url);
                else goBack('/');
              } else {
                go('/einstellungen');
              }
            }}
            className={`appbar-icon-btn ${isSettings ? 'active' : ''}`}
            aria-label={isSettings && preserved ? 'Zurück zur Sitzung' : 'Einstellungen'}
            title={isSettings && preserved ? 'Zurück zur Sitzung' : 'Einstellungen'}
          >
            <Icon name="settings" />
          </a>
        </div>
      </header>
      <main className="main">
        {topbar && (
          <header className="topbar">
            <button className="topbar-btn" onClick={() => goBack(meta.parent)} aria-label="Zurück">
              <Icon name="left" />
            </button>
            <span className="topbar-title">{meta.title}</span>
            {drawerState ? (
              <button className={`topbar-btn ${drawerState === 2 ? 'on' : ''}`} onClick={drawer.toggle} aria-label="Optionen">
                <Icon name="settings" />
              </button>
            ) : (
              <button className="topbar-btn" onClick={() => setSetupOpen(true)} aria-label="Neue Partie">
                <Icon name="plus" />
              </button>
            )}
          </header>
        )}
        {Object.keys(TABS).map((t) =>
          mounted.has(t) || t === path ? (
            <div key={t} className={path === t && !locked ? undefined : 'tab-hidden'} inert={path !== t || locked}>
              {TABS[t]}
            </div>
          ) : null,
        )}
        {preserved && (
          <div
            key={preserved.url}
            className={isSessionRoute && !locked && preserved.url === url ? undefined : 'tab-hidden'}
            aria-hidden={isSessionRoute && !locked && preserved.url === url ? undefined : true}
            inert={!(isSessionRoute && !locked && preserved.url === url)}
          >
            {preserved.node}
          </div>
        )}
        {isSettings && (
          <div key="settings">
            <Settings
              section={settingsSection(path)}
              returnUrl={preserved?.url ?? null}
              returnLabel={preserved ? pageMeta(preserved.url.split('?')[0]).title : undefined}
            />
          </div>
        )}
        {locked && <FairPlayLock />}
      </main>
      {sheet && (
        <>
          <div className="sheet-back" onClick={() => setSheet(false)} />
          <div className="sheet">
            <div className="grabber" />
            <div className="sheet-grid">
              {MORE.map((m) => (
                <button key={m.to} className={path === m.to || (m.to === '/einstellungen' && isSettings) ? 'active' : ''} onClick={() => go(m.to)}>
                  <Icon name={m.icon} />
                  {m.label}
                </button>
              ))}
            </div>
          </div>
        </>
      )}
      {!focus && (
        <nav className="bottom-nav">
          {BOTTOM.map((n) => (
            <button key={n.to} className={`nav-item ${n.match(path) && !sheet ? 'active' : ''}`} onClick={() => go(n.to)} aria-current={n.match(path) ? 'page' : undefined}>
              <Icon name={n.icon} />
              {n.label}
            </button>
          ))}
          <button className={`nav-item ${sheet || isSettings || (MORE.some((m) => m.to === path) && !BOTTOM.some((n) => n.match(path))) ? 'active' : ''}`} onClick={() => setSheet((v) => !v)}>
            <Icon name="menu" />
            Mehr
          </button>
        </nav>
      )}
      {setupOpen && <GameSetupModal onClose={() => setSetupOpen(false)} />}
      {incoming && (
        <Modal onClose={() => setIncoming(null)}>
          <h2>Herausforderung auf Lichess</h2>
          <p className="muted" style={{ margin: '10px 0 18px' }}>
            <b style={{ color: 'var(--text)' }}>
              {incoming.challenger.title ? `${incoming.challenger.title} ` : ''}
              {incoming.challenger.name}
              {incoming.challenger.rating ? ` (${incoming.challenger.rating})` : ''}
            </b>{' '}
            fordert dich heraus: {incoming.timeControl.type === 'clock' ? (incoming.timeControl.show ?? `${incoming.timeControl.limit / 60}+${incoming.timeControl.increment}`) : incoming.timeControl.type === 'correspondence' ? `${incoming.timeControl.daysPerTurn} Tage/Zug` : 'unbegrenzt'} ·{' '}
            {incoming.rated ? 'gewertet' : 'ungewertet'}
            {incoming.variant && incoming.variant.key !== 'standard' ? ` · ${incoming.variant.name} (nicht unterstützt)` : ''}
          </p>
          <div className="row" style={{ justifyContent: 'flex-end', gap: 8 }}>
            <button
              className="btn"
              onClick={() => {
                const c = incoming;
                setIncoming(null);
                void fetch(`/api/lichess/challenge/${c.id}/decline`, { method: 'POST' });
              }}
            >
              Ablehnen
            </button>
            <button className="btn" onClick={() => setIncoming(null)}>
              Später
            </button>
            <button
              className="btn btn-primary"
              disabled={!!incoming.variant && incoming.variant.key !== 'standard'}
              onClick={() => {
                const c = incoming;
                setIncoming(null);
                void fetch(`/api/lichess/challenge/${c.id}/accept`, { method: 'POST' }).then((r) => {
                  if (!r.ok) toast({ icon: '!', title: 'Annehmen fehlgeschlagen' });
                });
              }}
            >
              Annehmen
            </button>
          </div>
        </Modal>
      )}
      <Toasts />
    </div>
  );
}
