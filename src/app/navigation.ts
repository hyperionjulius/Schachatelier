import type { IconName, NavItem, SidebarGroup } from '../design/react/index.ts';
import { ROUTES, SIDEBAR_GROUP_ORDER, resolveRoute, type SidebarGroupLabel } from './routes.tsx';

/** Hauptziele der Seitenleiste (Desktop) */
export const MAIN_NAV: readonly NavItem[] = ROUTES.filter((r) => r.nav?.slot === 'main').map((r) => ({
  to: r.path,
  label: r.nav!.label,
  icon: r.nav!.icon,
  match: r.nav!.match,
}));

const HUB_ROUTE = ROUTES.find((r) => r.nav?.slot === 'hub')!;

/** Untere Tab-Leiste auf dem Handy (höchstens 5 Ziele, letzter Tab = Mehr) */
export const MOBILE_TABS: readonly NavItem[] = [
  ...MAIN_NAV.map((item) => {
    const route = ROUTES.find((r) => r.path === item.to)!;
    return {
      ...item,
      match: (path: string) => resolveRoute(path)?.route.tab === route.tab,
    };
  }),
  {
    to: HUB_ROUTE.path,
    label: HUB_ROUTE.nav!.label,
    icon: HUB_ROUTE.nav!.icon,
    match: (path: string) => resolveRoute(path)?.route.tab === 'mehr',
  },
];

/** Gruppierte Nebenziele für Desktop-Seitenleiste */
export const SIDEBAR_GROUPS: readonly SidebarGroup[] = SIDEBAR_GROUP_ORDER.map((group) => ({
  label: group,
  items: ROUTES.filter((r) => r.nav?.slot === 'group' && r.nav.group === group).map((r) => ({
    to: r.path,
    label: r.nav!.label,
    icon: r.nav!.icon,
    match: r.nav!.match,
  })),
}));

export interface HubGroupItem {
  to: string;
  label: string;
  description: string;
  icon: IconName;
}

export interface HubGroup {
  label: SidebarGroupLabel;
  items: readonly HubGroupItem[];
}

/** Dieselben Gruppen mit Kurzbeschreibung für die Sammelpunkt-Seite /mehr */
export const HUB_GROUPS: readonly HubGroup[] = SIDEBAR_GROUP_ORDER.map((group) => ({
  label: group,
  items: ROUTES.filter((r) => r.nav?.slot === 'group' && r.nav.group === group).map((r) => ({
    to: r.path,
    label: r.nav!.label,
    description: r.nav!.description ?? '',
    icon: r.nav!.icon,
  })),
}));

/** Fußbereich der Seitenleiste (Desktop) */
export const FOOTER_NAV: readonly NavItem[] = ROUTES.filter((r) => r.nav?.slot === 'footer').map((r) => ({
  to: r.path,
  label: r.nav!.label,
  icon: r.nav!.icon,
  match: r.nav!.match,
}));
