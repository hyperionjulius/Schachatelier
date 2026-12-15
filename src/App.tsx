import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  Button,
  Dialog,
  EmptyState,
  Icon,
  IconButton,
  Menu,
  Page,
  ToastRegion,
  back,
  linkProps,
  navigate,
  toast,
  useRoute,
  type MenuEntry,
} from './design/react/index.ts';
import { appearanceStore } from './app/appearance.ts';
import { MOBILE_TABS, SIDEBAR_GROUPS } from './app/navigation.ts';
import { KEEP_ALIVE_ROUTES, resolveRoute, routeTitle } from './app/routes.tsx';
import GameSetupModal from './components/GameSetupModal';
import { applyBoardAppearance } from './lib/appearance';
import { playSound } from './lib/sound';
import { useEngineStatus } from './lib/engine';
import { toggleZenLayout } from './lib/useBoardLayout';
import {
  onLichessEvent,
  startLichess,
  syncLichess,
  tcLabel,
  useLichess,
  type ChallengeInfo,
  type LiveGameInfo,
} from './lib/lichess';
import { useStore } from './lib/store';
import Settings from './pages/Settings';

function BrandLogo() {
  return (
    <svg viewBox="0 0 64 64" width="30" height="30" aria-hidden="true">
      <rect
        x="2"
        y="2"
        width="60"
        height="60"
        rx="15"
        fill="var(--surface)"
        stroke="var(--border-strong)"
        strokeWidth="3"
      />
      <g
        transform="translate(8 7) scale(1.1)"
        fill="none"
        stroke="var(--accent-ink)"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.6"
      >
        <path fill="var(--accent)" d="M22 10c10.5 1 16.5 8 16 29H15c0-9 10-6.5 8-21" />
        <path
          fill="var(--accent)"
          d="M24 18c.38 2.91-5.55 7.37-8 9-3 2-2.82 4.34-5 4-1.042-.94 1.41-3.04 0-3-1 0 .19 1.23-1 2-1 0-4.003 1-4-4 0-2 6-12 6-12s1.89-1.9 2-3.5c-.73-.994-.5-2-.5-3 1-1 3 2.5 3 2.5h2s.78-1.992 2.5-3c1 0 1 3 1 3"
        />
        <path
          fill="var(--accent-ink)"
          d="M9.5 25.5a.5.5 0 1 1-1 0 .5.5 0 1 1 1 0m5.433-9.75a.5 1.5 30 1 1-.866-.5.5 1.5 30 1 1 .866.5"
        />
      </g>
    </svg>
  );
}

function FairPlayLock() {
  const games = useLichess((s) => s.live.games);
  const g = games.find((x) => x.speed !== 'correspondence') ?? games[0];
  return (
    <Page width="narrow">
      <div className="card">
        <EmptyState
          icon="lock"
          title="Fair-Play-Sperre"
          text="Du spielst gerade eine Partie auf Lichess. Bis sie vorbei ist, sind Engine, Tutor, Eröffnungsbaum und Training gesperrt – Lichess verbietet jede Hilfe von außen."
          action={
            g ? (
              <Button variant="primary" size="lg" icon="play" onClick={() => navigate(`/lichess/game/${g.gameId}`)}>
                Zurück zur Partie
              </Button>
            ) : undefined
          }
        />
      </div>
    </Page>
  );
}

const KEEP_ALIVE_NODES: Record<string, ReactNode> = Object.fromEntries(
  KEEP_ALIVE_ROUTES.map((r) => [r.path, r.render({})]),
);

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

export default function App() {
  appearanceStore.useApplyAppearance();
  const { path, url } = useRoute();
  const boardTheme = useStore((s) => s.settings.boardTheme);
  const pieceSet = useStore((s) => s.settings.pieceSet);
  const engineStatus = useEngineStatus();
  const fairPlayLock = useLichess((s) => s.live.lock);
  const [setupOpen, setSetupOpen] = useState(false);
  const [incoming, setIncoming] = useState<ChallengeInfo | null>(null);

  const resolved = useMemo(() => resolveRoute(path), [path]);
  const redirectTarget = resolved?.route.redirect;
  const isKeepAlive = Boolean(resolved?.route.keepAlive && KEEP_ALIVE_NODES[path]);
  const isSettings = Boolean(resolved?.route.isSettings);
  const locked = fairPlayLock && !resolved?.route.allowDuringLock;
  const isSessionRoute = Boolean(resolved && !redirectTarget && !isKeepAlive && !isSettings);

  // Weiterleitungen (z. B. /settings → /einstellungen)
  useEffect(() => {
    if (redirectTarget) navigate(redirectTarget, { replace: true });
  }, [redirectTarget]);

  // Besuchte Hauptseiten bleiben im Dokument erhalten; im Leerlauf werden fehlende vorbereitet
  const [mounted, setMounted] = useState<Set<string>>(() => new Set(isKeepAlive ? [path] : []));
  useEffect(() => {
    if (isKeepAlive && !mounted.has(path)) {
      setMounted((m) => new Set(m).add(path));
    }
  }, [isKeepAlive, path, mounted]);

  useEffect(() => {
    const missing = KEEP_ALIVE_ROUTES.map((r) => r.path).find((p) => !mounted.has(p));
    if (!missing) return;
    const idle = typeof window.requestIdleCallback === 'function';
    const id = idle
      ? window.requestIdleCallback(() => setMounted((m) => new Set(m).add(missing)), { timeout: 3000 })
      : window.setTimeout(() => setMounted((m) => new Set(m).add(missing)), 700);
    return () => (idle ? window.cancelIdleCallback(id) : clearTimeout(id));
  }, [mounted]);

  // Laufende Sitzung (z. B. Partie, Eröffnungstraining, Analyse) NUR beim Besuch der Einstellungen erhalten;
  // beim Wechsel auf andere Seiten sauber entladen, damit Timer, Listener und Fokus-Styles enden.
  const [preserved, setPreserved] = useState<{ url: string; node: ReactNode } | null>(() =>
    isSessionRoute && resolved ? { url, node: resolved.route.render(resolved.params) } : null,
  );
  if (isSessionRoute && !locked && resolved && preserved?.url !== url) {
    setPreserved({ url, node: resolved.route.render(resolved.params) });
  } else if (!isSessionRoute && !isSettings && preserved !== null) {
    setPreserved(null);
  }

  // Dokumenttitel aktuell halten
  useEffect(() => {
    const t = routeTitle(path);
    document.title = t === 'Start' || t === 'Schachatelier' ? 'Schachatelier' : `${t} · Schachatelier`;
  }, [path]);

  // Schachbrett- & Figuren-Themes anwenden
  useEffect(() => applyBoardAppearance(boardTheme, pieceSet), [boardTheme, pieceSet]);

  // Globale Museion-Tastenkürzel: Alt+← = Zurück, / = Suchfeld fokussieren, Z = Fokus-/Zen-Modus auf Brettseiten
  const parentRef = useRef(resolved?.route.parent ?? '/');
  const focusRef = useRef(Boolean(resolved?.route.focus));
  useEffect(() => {
    parentRef.current = resolved?.route.parent ?? '/';
    focusRef.current = Boolean(resolved?.route.focus);
  }, [resolved]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (isEditableTarget(event.target)) return;
      if (event.altKey && event.key === 'ArrowLeft') {
        event.preventDefault();
        back(parentRef.current);
      } else if (event.key === '/' && !event.ctrlKey && !event.metaKey && !event.altKey) {
        const searchInput = Array.from(document.querySelectorAll<HTMLInputElement>('input[type="search"]')).find(
          (el) => el.offsetParent !== null,
        );
        if (searchInput) {
          event.preventDefault();
          searchInput.focus();
        }
      } else if (
        event.key.toLowerCase() === 'z' &&
        focusRef.current &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey &&
        !document.querySelector('.dialog-backdrop')
      ) {
        event.preventDefault();
        toggleZenLayout();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Lichess: Live-Kanal öffnen, neue Partien direkt öffnen, Herausforderungen mit Ton + Browser-Notification melden
  useEffect(() => {
    startLichess();
    const seenChallenges = new Set<string>();
    const notifyChallenge = (c: ChallengeInfo) => {
      const myId = useLichess.getState().account?.id?.toLowerCase();
      const isIn = c?.direction === 'in' || (!c?.direction && Boolean(myId && c?.challenger?.id?.toLowerCase() !== myId));
      if (!c || !isIn || c.status !== 'created') return;
      setIncoming(c);
      if (seenChallenges.has(c.id)) return;
      seenChallenges.add(c.id);
      playSound('notify');
      const who = c.challenger?.name ?? 'Ein Spieler';
      const detail = `${tcLabel(c.timeControl)}${c.rated ? ' · gewertet' : ''}`;
      toast({
        icon: 'sword',
        title: `Herausforderung von ${who}`,
        text: detail,
      });
      if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
        try {
          const n = new Notification(`Herausforderung von ${who}`, {
            body: `Lichess · ${detail}`,
            tag: `lichess-challenge-${c.id}`,
          });
          n.onclick = () => {
            window.focus();
            n.close();
          };
        } catch {
          // ignore notification errors in restricted contexts
        }
      }
    };

    const askPermOnce = () => {
      if (
        useLichess.getState().phase === 'on' &&
        typeof window !== 'undefined' &&
        'Notification' in window &&
        Notification.permission === 'default'
      ) {
        void Notification.requestPermission().catch(() => {});
      }
      window.removeEventListener('pointerdown', askPermOnce);
    };
    window.addEventListener('pointerdown', askPermOnce, { passive: true });

    const unsub = onLichessEvent((event, data) => {
      if (event === 'status') {
        const snap = data as { challenges?: ChallengeInfo[] } | null;
        const myId = useLichess.getState().account?.id?.toLowerCase();
        const firstIn = snap?.challenges?.find(
          (c) => (c.direction === 'in' || (!c.direction && Boolean(myId && c.challenger?.id?.toLowerCase() !== myId))) && c.status === 'created',
        );
        if (firstIn) notifyChallenge(firstIn);
      } else if (event === 'gameStart') {
        const { game, initial } = data as { game: LiveGameInfo; initial: boolean };
        if (initial || !game?.gameId) return;
        if (location.pathname !== `/lichess/game/${game.gameId}`) {
          playSound('notify');
          toast({
            icon: 'play',
            title: 'Lichess-Partie beginnt',
            text: game.opponent?.username ? `gegen ${game.opponent.username}` : undefined,
          });
          navigate(`/lichess/game/${game.gameId}`);
        }
      } else if (event === 'gameFinish') {
        window.setTimeout(() => void syncLichess(true), 4000);
      } else if (event === 'challenge') {
        const c = (data as { challenge: ChallengeInfo }).challenge;
        if (c) notifyChallenge(c);
      } else if (event === 'challengeCanceled' || event === 'challengeDeclined') {
        const c = (data as { challenge: ChallengeInfo }).challenge;
        setIncoming((cur) => (cur && c && cur.id === c.id ? null : cur));
        if (event === 'challengeDeclined' && c?.direction !== 'in') {
          toast({ icon: 'x', title: 'Herausforderung abgelehnt', text: c?.destUser?.name });
        }
      }
    });
    return () => {
      window.removeEventListener('pointerdown', askPermOnce);
      unsub();
    };
  }, []);

  const statusDotClass =
    engineStatus === 'locked' ? 'status-dot is-danger' : engineStatus === 'loading' ? 'status-dot is-warning' : 'status-dot is-success';
  const statusText =
    engineStatus === 'locked'
      ? 'Stockfish gesperrt'
      : engineStatus === 'loading'
        ? 'Stockfish 19 lädt …'
        : 'Stockfish 19 bereit';

  const isFocus = Boolean(resolved?.route.focus);
  const notFound = !resolved && !locked;

  const TOP_TABS = [
    { to: '/play', label: 'Spielen', match: (p: string) => p === '/play' || p.startsWith('/play/') || p === '/local' },
    { to: '/openings', label: 'Eröffnungen', match: (p: string) => p.startsWith('/openings') || p.startsWith('/repertoire') || p === '/explorer' },
    { to: '/puzzles', label: 'Training', match: (p: string) => p.startsWith('/puzzles') || p.startsWith('/endgames') || p === '/storm' || p === '/mistakes' || p === '/coordinates' || p === '/blindfold' },
    { to: '/analysis', label: 'Analyse', match: (p: string) => p === '/analysis' || p.startsWith('/review/') },
    { to: '/lichess', label: 'Lichess', match: (p: string) => p.startsWith('/lichess') },
  ] as const;

  const moreEntries: MenuEntry[] = useMemo(() => {
    const out: MenuEntry[] = [];
    const topPaths = new Set(['/analysis', '/lichess']);
    for (const group of SIDEBAR_GROUPS) {
      const items = group.items.filter((i) => !topPaths.has(i.to));
      if (!items.length) continue;
      if (out.length) out.push({ type: 'sep' });
      out.push({ type: 'label', label: group.label });
      for (const item of items) {
        out.push({
          type: 'item',
          label: item.label,
          icon: item.icon,
          onSelect: () => navigate(item.to),
        });
      }
    }
    return out;
  }, []);

  const toggleSettings = () => {
    if (isSettings) {
      if (preserved?.url) navigate(preserved.url);
      else back('/');
    } else {
      navigate('/einstellungen');
    }
  };

  return (
    <>
      <div className="app-shell sa-top-shell" data-focus={isFocus ? '' : undefined}>
        <header className="sa-topbar">
          <a className="sa-topbar-brand" {...linkProps('/')}>
            <span className="app-brand-logo" aria-hidden="true">
              <BrandLogo />
            </span>
            <span>Schachatelier</span>
          </a>

          <nav className="sa-topnav" aria-label="Hauptnavigation">
            {TOP_TABS.map((item) => {
              const active = item.match(path);
              return (
                <a
                  key={item.to}
                  className="sa-topnav-link"
                  aria-current={active ? 'page' : undefined}
                  {...linkProps(item.to)}
                >
                  {item.label}
                </a>
              );
            })}
            <Menu
              label="Weitere Bereiche"
              items={moreEntries}
              trigger={(props) => (
                <button type="button" className="sa-topnav-link sa-topnav-more" {...props}>
                  Mehr
                  <Icon name="down" size={14} />
                </button>
              )}
            />
          </nav>

          <div className="sa-topbar-actions">
            <span className="sa-topbar-status" title={statusText} aria-label={statusText}>
              <span className={statusDotClass} aria-hidden="true" />
            </span>
            <Button variant="primary" size="sm" icon="plus" onClick={() => setSetupOpen(true)}>
              Neu
            </Button>
            <IconButton
              icon="user"
              size="sm"
              label="Profil"
              aria-current={path === '/profile' ? 'page' : undefined}
              onClick={() => navigate('/profile')}
            />
            <IconButton
              icon="settings"
              size="sm"
              label={isSettings ? 'Einstellungen schließen' : 'Einstellungen'}
              aria-pressed={isSettings}
              onClick={toggleSettings}
            />
          </div>
        </header>

        <main className="app-main">
        {KEEP_ALIVE_ROUTES.map((r) =>
          mounted.has(r.path) || r.path === path ? (
            <div
              key={r.path}
              className={path === r.path && !locked ? undefined : 'tab-hidden'}
              inert={path !== r.path || locked}
            >
              {KEEP_ALIVE_NODES[r.path]}
            </div>
          ) : null,
        )}

        {preserved ? (
          <div
            key={preserved.url}
            className={isSessionRoute && !locked && preserved.url === url ? undefined : 'tab-hidden'}
            aria-hidden={isSessionRoute && !locked && preserved.url === url ? undefined : true}
            inert={!(isSessionRoute && !locked && preserved.url === url)}
          >
            {preserved.node}
          </div>
        ) : null}

        {isSettings && !locked ? (
          <Settings
            sectionId={resolved?.params.bereich}
            returnUrl={preserved?.url ?? null}
            returnLabel={preserved ? routeTitle(preserved.url.split('?')[0]) : undefined}
          />
        ) : null}

        {locked ? <FairPlayLock /> : null}

        {notFound ? (
          <Page width="narrow">
            <EmptyState
              icon="search"
              title="Seite nicht gefunden"
              text="Diese Adresse existiert im Schachatelier nicht."
              action={
                <Button variant="primary" icon="home" onClick={() => navigate('/')}>
                  Zur Startseite
                </Button>
              }
            />
          </Page>
        ) : null}
        </main>

        <nav className="app-tabbar" aria-label="Hauptnavigation">
          {MOBILE_TABS.map((item) => {
            const active = item.match ? item.match(path) : item.to === '/' ? path === '/' : path === item.to || path.startsWith(`${item.to}/`);
            return (
              <a
                key={item.to}
                className="app-tab"
                aria-current={active ? 'page' : undefined}
                {...linkProps(item.to)}
              >
                <Icon name={item.icon} size={22} />
                <span className="app-tab-label">{item.label}</span>
              </a>
            );
          })}
        </nav>
      </div>

      {setupOpen ? <GameSetupModal open={setupOpen} onClose={() => setSetupOpen(false)} /> : null}

      <Dialog
        open={Boolean(incoming)}
        onClose={() => setIncoming(null)}
        title="Herausforderung auf Lichess"
        actions={
          incoming ? (
            <>
              <Button
                variant="ghost"
                onClick={() => {
                  const c = incoming;
                  setIncoming(null);
                  void fetch(`/api/lichess/challenge/${c.id}/decline`, { method: 'POST' });
                }}
              >
                Ablehnen
              </Button>
              <Button variant="secondary" onClick={() => setIncoming(null)}>
                Später
              </Button>
              <Button
                variant="primary"
                disabled={Boolean(incoming.variant && incoming.variant.key !== 'standard')}
                onClick={() => {
                  const c = incoming;
                  setIncoming(null);
                  void fetch(`/api/lichess/challenge/${c.id}/accept`, { method: 'POST' })
                    .then(async (r) => {
                      if (!r.ok) {
                        const d = (await r.json().catch(() => null)) as { error?: string } | null;
                        toast({ icon: 'alert', tone: 'danger', title: 'Annehmen fehlgeschlagen', text: d?.error });
                        return;
                      }
                      toast({ icon: 'play', title: 'Herausforderung angenommen', text: `Partie gegen ${c.challenger.name} startet …` });
                      navigate(`/lichess/game/${c.id}`);
                    })
                    .catch(() => toast({ icon: 'alert', tone: 'danger', title: 'Annehmen fehlgeschlagen' }));
                }}
              >
                Annehmen
              </Button>
            </>
          ) : null
        }
      >
        {incoming ? (
          <p className="muted">
            <strong className="sa-strong">
              {incoming.challenger.title ? `${incoming.challenger.title} ` : ''}
              {incoming.challenger.name}
              {incoming.challenger.rating ? ` (${incoming.challenger.rating})` : ''}
            </strong>{' '}
            fordert dich heraus:{' '}
            {incoming.timeControl.type === 'clock'
              ? (incoming.timeControl.show ?? `${incoming.timeControl.limit / 60}+${incoming.timeControl.increment}`)
              : incoming.timeControl.type === 'correspondence'
                ? `${incoming.timeControl.daysPerTurn} Tage/Zug`
                : 'unbegrenzt'}{' '}
            · {incoming.rated ? 'gewertet' : 'ungewertet'}
            {incoming.variant && incoming.variant.key !== 'standard'
              ? ` · ${incoming.variant.name} (nicht unterstützt)`
              : ''}
          </p>
        ) : null}
      </Dialog>

      <ToastRegion />
    </>
  );
}
