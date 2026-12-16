import type { ReactNode } from 'react';
import { match, type IconName, type PageWidth } from '../design/react/index.ts';
import Home from '../pages/Home';
import Play from '../pages/Play';
import Puzzles from '../pages/Puzzles';
import Openings from '../pages/Openings';
import More from '../pages/More';
import PuzzleTrainer from '../pages/PuzzleTrainer';
import Storm from '../pages/Storm';
import Mistakes from '../pages/Mistakes';
import Coordinates from '../pages/Coordinates';
import CourseDetail from '../pages/CourseDetail';
import LineTrainer from '../pages/LineTrainer';
import Explorer from '../pages/Explorer';
import RepertoireEditor from '../pages/RepertoireEditor';
import Game from '../pages/Game';
import Review from '../pages/Review';
import Analysis from '../pages/Analysis';
import Endgames, { EndgamePlay } from '../pages/Endgames';
import Profile, { Games, PathPage } from '../pages/Profile';
import Settings from '../pages/Settings';
import Onboarding from '../pages/Onboarding';
import LocalGame from '../pages/LocalGame';
import ChessClock from '../pages/ChessClock';
import ImportGames from '../pages/ImportGames';
import Blindfold from '../pages/Blindfold';
import LichessHub from '../pages/LichessHub';
import LichessGame from '../pages/LichessGame';
import LichessTv from '../pages/LichessTv';

export type TabId = 'start' | 'spielen' | 'training' | 'eroeffnungen' | 'mehr';

export type SidebarGroupLabel =
  | 'Analyse & Lichess'
  | 'Spezialtraining'
  | 'Bibliothek & Werkzeuge'
  | 'Fortschritt';

export const SIDEBAR_GROUP_ORDER: readonly SidebarGroupLabel[] = [
  'Analyse & Lichess',
  'Spezialtraining',
  'Bibliothek & Werkzeuge',
  'Fortschritt',
];

export interface RouteNavMeta {
  slot: 'main' | 'hub' | 'group' | 'footer';
  group?: SidebarGroupLabel;
  label: string;
  description?: string;
  icon: IconName;
  match?: (path: string) => boolean;
}

export interface RouteDef {
  path: string;
  title: string | ((params: Record<string, string>) => string);
  render: (params: Record<string, string>) => ReactNode;
  tab: TabId;
  parent?: string;
  focus?: boolean;
  width?: PageWidth;
  keepAlive?: boolean;
  isSettings?: boolean;
  allowDuringLock?: boolean;
  redirect?: string;
  nav?: RouteNavMeta;
}

export const ROUTES: readonly RouteDef[] = [
  // ---------- Hauptziele (Desktop-Seitenleiste & Handy-Tab-Leiste, identische Namen) ----------
  {
    path: '/',
    title: 'Start',
    render: () => <Home />,
    tab: 'start',
    keepAlive: true,
    allowDuringLock: true,
    nav: {
      slot: 'main',
      label: 'Start',
      icon: 'home',
      match: (p) => p === '/' || p === '/onboarding',
    },
  },
  {
    path: '/play',
    title: 'Spielen',
    render: () => <Play />,
    tab: 'spielen',
    keepAlive: true,
    nav: {
      slot: 'main',
      label: 'Spielen',
      icon: 'bot',
      match: (p) => p === '/play' || p.startsWith('/play/'),
    },
  },
  {
    path: '/puzzles',
    title: 'Training',
    render: () => <Puzzles />,
    tab: 'training',
    keepAlive: true,
    nav: {
      slot: 'main',
      label: 'Training',
      icon: 'puzzle',
      match: (p) => p === '/puzzles' || p.startsWith('/puzzles/'),
    },
  },
  {
    path: '/openings',
    title: 'Eröffnungen',
    render: () => <Openings />,
    tab: 'eroeffnungen',
    keepAlive: true,
    nav: {
      slot: 'main',
      label: 'Eröffnungen',
      icon: 'book',
      match: (p) => p === '/openings' || p.startsWith('/openings/') || p === '/openings-train' || p.startsWith('/repertoire/'),
    },
  },
  {
    path: '/mehr',
    title: 'Mehr',
    render: () => <More />,
    tab: 'mehr',
    keepAlive: true,
    allowDuringLock: true,
    nav: {
      slot: 'hub',
      label: 'Mehr',
      icon: 'menu',
    },
  },

  // ---------- Analyse & Lichess ----------
  {
    path: '/analysis',
    title: 'Analyse',
    render: () => <Analysis />,
    tab: 'mehr',
    parent: '/mehr',
    focus: true,
    width: 'full',
    nav: {
      slot: 'group',
      group: 'Analyse & Lichess',
      label: 'Analyse',
      description: 'Freies Brett mit Stockfish 19 und KI-Tutor',
      icon: 'chart',
    },
  },
  {
    path: '/lichess',
    title: 'Lichess',
    render: () => <LichessHub />,
    tab: 'mehr',
    parent: '/mehr',
    allowDuringLock: true,
    nav: {
      slot: 'group',
      group: 'Analyse & Lichess',
      label: 'Lichess',
      description: 'Echte Partien, Herausforderungen und Wertungen',
      icon: 'globe',
      match: (p) => p === '/lichess' || p.startsWith('/lichess/'),
    },
  },
  {
    path: '/blindfold',
    title: 'Blindschach',
    render: () => <Blindfold />,
    tab: 'mehr',
    parent: '/mehr',
    focus: true,
    width: 'wide',
    nav: {
      slot: 'group',
      group: 'Analyse & Lichess',
      label: 'Blindschach',
      description: 'Verdecktes Spiel und Brettgedächtnis',
      icon: 'eye',
    },
  },

  // ---------- Spezialtraining ----------
  {
    path: '/endgames',
    title: 'Endspiele',
    render: () => <Endgames />,
    tab: 'mehr',
    parent: '/mehr',
    nav: {
      slot: 'group',
      group: 'Spezialtraining',
      label: 'Endspiele',
      description: 'Wichtige Endspiele gegen Stockfish',
      icon: 'crown',
      match: (p) => p === '/endgames' || p.startsWith('/endgames/'),
    },
  },
  {
    path: '/storm',
    title: 'Sturm',
    render: () => <Storm />,
    tab: 'mehr',
    parent: '/puzzles',
    focus: true,
    width: 'wide',
    nav: {
      slot: 'group',
      group: 'Spezialtraining',
      label: 'Sturm',
      description: 'Aufgaben-Sturm gegen die Zeit',
      icon: 'zap',
    },
  },
  {
    path: '/mistakes',
    title: 'Fehler',
    render: () => <Mistakes />,
    tab: 'mehr',
    parent: '/puzzles',
    focus: true,
    width: 'full',
    nav: {
      slot: 'group',
      group: 'Spezialtraining',
      label: 'Fehler',
      description: 'Eigene Partiefehler gezielt wiederholen',
      icon: 'refresh',
    },
  },
  {
    path: '/coordinates',
    title: 'Koordinaten',
    render: () => <Coordinates />,
    tab: 'mehr',
    parent: '/puzzles',
    focus: true,
    width: 'wide',
    nav: {
      slot: 'group',
      group: 'Spezialtraining',
      label: 'Koordinaten',
      description: 'Felder schnell und sicher erkennen',
      icon: 'target',
    },
  },

  // ---------- Bibliothek & Werkzeuge ----------
  {
    path: '/games',
    title: 'Partien & Review',
    render: () => <Games />,
    tab: 'mehr',
    parent: '/mehr',
    width: 'narrow',
    nav: {
      slot: 'group',
      group: 'Bibliothek & Werkzeuge',
      label: 'Partien & Review',
      description: 'Gespeicherte Partien und Auswertungen',
      icon: 'grid',
      match: (p) => p === '/games' || p.startsWith('/review/'),
    },
  },
  {
    path: '/import',
    title: 'Import',
    render: () => <ImportGames />,
    tab: 'mehr',
    parent: '/games',
    width: 'narrow',
    nav: {
      slot: 'group',
      group: 'Bibliothek & Werkzeuge',
      label: 'Import',
      description: 'Partien von Lichess, Chess.com oder als PGN',
      icon: 'download',
    },
  },
  {
    path: '/explorer',
    title: 'Eröffnungsbaum',
    render: () => <Explorer />,
    tab: 'mehr',
    parent: '/openings',
    focus: true,
    width: 'wide',
    nav: {
      slot: 'group',
      group: 'Bibliothek & Werkzeuge',
      label: 'Eröffnungsbaum',
      description: 'ECO-Datenbank und Meisterpartien erkunden',
      icon: 'tree',
    },
  },
  {
    path: '/local',
    title: 'Zu zweit',
    render: () => <LocalGame />,
    tab: 'mehr',
    parent: '/play',
    focus: true,
    width: 'wide',
    nav: {
      slot: 'group',
      group: 'Bibliothek & Werkzeuge',
      label: 'Zu zweit',
      description: 'Am selben Gerät gegeneinander spielen',
      icon: 'users',
    },
  },
  {
    path: '/clock',
    title: 'Schachuhr',
    render: () => <ChessClock />,
    tab: 'mehr',
    parent: '/play',
    focus: true,
    width: 'narrow',
    allowDuringLock: true,
    nav: {
      slot: 'group',
      group: 'Bibliothek & Werkzeuge',
      label: 'Schachuhr',
      description: 'Turnieruhr für das echte Brett',
      icon: 'clock',
    },
  },

  // ---------- Fortschritt ----------
  {
    path: '/profile',
    title: 'Profil',
    render: () => <Profile />,
    tab: 'mehr',
    parent: '/mehr',
    keepAlive: true,
    allowDuringLock: true,
    nav: {
      slot: 'group',
      group: 'Fortschritt',
      label: 'Profil',
      description: 'Wertungsverlauf, Stärken und Erfolge',
      icon: 'user',
    },
  },
  {
    path: '/path',
    title: 'Lernpfad',
    render: () => <PathPage />,
    tab: 'mehr',
    parent: '/mehr',
    width: 'narrow',
    allowDuringLock: true,
    nav: {
      slot: 'group',
      group: 'Fortschritt',
      label: 'Lernpfad',
      description: 'Fünf Stufen vom Einsteiger zum Experten',
      icon: 'cap',
    },
  },

  // ---------- Unterseiten ----------
  {
    path: '/play/:bot',
    title: 'Partie',
    render: (p) => <Game botId={p.bot} />,
    tab: 'spielen',
    parent: '/play',
    focus: true,
    width: 'full',
  },
  {
    path: '/puzzles/train',
    title: 'Taktiktraining',
    render: () => <PuzzleTrainer />,
    tab: 'training',
    parent: '/puzzles',
    focus: true,
    width: 'full',
  },
  {
    path: '/openings/:id',
    title: 'Eröffnungskurs',
    render: (p) => <CourseDetail id={p.id} />,
    tab: 'eroeffnungen',
    parent: '/openings',
  },
  {
    path: '/openings-train',
    title: 'Eröffnungstraining',
    render: () => <LineTrainer />,
    tab: 'eroeffnungen',
    parent: '/openings',
    focus: true,
    width: 'full',
  },
  {
    path: '/repertoire/:id',
    title: 'Repertoire',
    render: (p) => <RepertoireEditor id={p.id} />,
    tab: 'eroeffnungen',
    parent: '/openings',
    focus: true,
    width: 'wide',
  },
  {
    path: '/endgames/:id',
    title: 'Endspiel',
    render: (p) => <EndgamePlay id={p.id} />,
    tab: 'mehr',
    parent: '/endgames',
    focus: true,
    width: 'wide',
  },
  {
    path: '/review/:id',
    title: 'Partieanalyse',
    render: (p) => <Review id={p.id} />,
    tab: 'mehr',
    parent: '/games',
    focus: true,
    width: 'wide',
  },
  {
    path: '/lichess/tv',
    title: 'Lichess-TV',
    render: () => <LichessTv />,
    tab: 'mehr',
    parent: '/lichess',
    focus: true,
    width: 'wide',
    allowDuringLock: true,
  },
  {
    path: '/lichess/game/:id',
    title: 'Lichess-Partie',
    render: (p) => <LichessGame key={p.id} id={p.id} />,
    tab: 'mehr',
    parent: '/lichess',
    focus: true,
    width: 'wide',
    allowDuringLock: true,
  },
  {
    path: '/onboarding',
    title: 'Einstufung',
    render: () => <Onboarding />,
    tab: 'start',
    parent: '/',
    focus: true,
    width: 'narrow',
  },

  // ---------- Einstellungen & Weiterleitungen ----------
  {
    path: '/einstellungen',
    title: 'Einstellungen',
    render: () => <Settings />,
    tab: 'mehr',
    parent: '/mehr',
    isSettings: true,
    allowDuringLock: true,
    nav: {
      slot: 'footer',
      label: 'Einstellungen',
      icon: 'settings',
      match: (p) => p === '/einstellungen' || p.startsWith('/einstellungen/'),
    },
  },
  {
    path: '/einstellungen/:bereich',
    title: 'Einstellungen',
    render: (p) => <Settings sectionId={p.bereich} />,
    tab: 'mehr',
    parent: '/einstellungen',
    isSettings: true,
    allowDuringLock: true,
  },
  {
    path: '/settings',
    title: 'Einstellungen',
    render: () => null,
    tab: 'mehr',
    redirect: '/einstellungen',
    allowDuringLock: true,
  },
];

export interface ResolvedRoute {
  route: RouteDef;
  params: Record<string, string>;
}

export function resolveRoute(path: string): ResolvedRoute | null {
  for (const route of ROUTES) {
    if (route.path === path) return { route, params: {} };
    if (route.path.includes(':')) {
      const params = match(route.path, path);
      if (params) return { route, params };
    }
  }
  return null;
}

export function routeTitle(path: string): string {
  const res = resolveRoute(path);
  if (!res) return 'Schachatelier';
  return typeof res.route.title === 'function' ? res.route.title(res.params) : res.route.title;
}

export const KEEP_ALIVE_ROUTES = ROUTES.filter((r) => r.keepAlive);
