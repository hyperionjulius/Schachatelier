// Automatisch kopiert aus Designregeln/kit (Version 1.3.1) – nicht hier bearbeiten
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { IconButton } from './Button.tsx';
import { Icon, type IconName } from './Icon.tsx';
import { Menu, type MenuEntry } from './Menu.tsx';
import { linkProps, navigate } from './router.ts';

export type DesktopNavMode = 'sidebar' | 'topbar';

export interface NavItem {
  to: string;
  label: string;
  icon: IconName;
  match?: (path: string) => boolean;
  badge?: ReactNode;
}

export interface SidebarGroup {
  label: string;
  items: readonly NavItem[];
}

export interface BrandConfig {
  name: string;
  logo: ReactNode;
  to?: string;
}

export interface AppShellProps {
  brand: BrandConfig;
  path: string;
  nav: readonly NavItem[];
  tabs: readonly NavItem[];
  /** Desktop-Navigation ab 1024 px: 'sidebar' (Bibliotheken/Listen) oder 'topbar' (Arbeitsflächen/Studios). */
  desktopNav?: DesktopNavMode;
  sidebarAction?: ReactNode;
  /** Optionale kompakte Hauptaktion rechts in der Topbar (fällt sonst auf sidebarAction zurück). */
  topbarAction?: ReactNode;
  sidebarContent?: ReactNode;
  sidebarGroups?: readonly SidebarGroup[];
  /** Beschriftung des „Mehr“-Menüs in der Topbar (Standard: „Mehr“). */
  moreLabel?: string;
  footer?: readonly NavItem[];
  status?: ReactNode;
  /** Optionaler kompakter Status in der Topbar (fällt sonst auf status zurück). */
  topbarStatus?: ReactNode;
  dock?: ReactNode;
  focus?: boolean;
  /** Erlaubt am Desktop/iPad (≥ 1024 px) im Seitenleisten-Modus das Einklappen der linken Seitenleiste. */
  sidebarCollapsible?: boolean;
  /** Gesteuerter Zustand der Seitenleiste (optional; sonst intern verwaltet). */
  sidebarCollapsed?: boolean;
  onSidebarCollapsedChange?: (collapsed: boolean) => void;
  children: ReactNode;
}

function isNavActive(item: NavItem, path: string): boolean {
  if (item.match) return item.match(path);
  if (item.to === '/') return path === '/';
  return path === item.to || path.startsWith(`${item.to}/`);
}

function SidebarNavItem({ item, path }: { item: NavItem; path: string }) {
  const active = isNavActive(item, path);
  return (
    <a
      className="app-nav-item"
      aria-current={active ? 'page' : undefined}
      {...linkProps(item.to)}
    >
      <Icon name={item.icon} size={24} />
      <span className="app-nav-label">{item.label}</span>
      {item.badge}
    </a>
  );
}

export function AppShell({
  brand,
  path,
  nav,
  tabs,
  desktopNav = 'sidebar',
  sidebarAction,
  topbarAction,
  sidebarContent,
  sidebarGroups,
  moreLabel = 'Mehr',
  footer,
  status,
  topbarStatus,
  dock,
  focus = false,
  sidebarCollapsible = false,
  sidebarCollapsed,
  onSidebarCollapsedChange,
  children,
}: AppShellProps) {
  const isTopbar = desktopNav === 'topbar';
  const [internalCollapsed, setInternalCollapsed] = useState(false);
  const collapsed = !isTopbar && sidebarCollapsible ? (sidebarCollapsed ?? internalCollapsed) : false;
  const setCollapsed = (next: boolean) => {
    if (sidebarCollapsed === undefined) setInternalCollapsed(next);
    onSidebarCollapsedChange?.(next);
  };

  useEffect(() => {
    const isDev = (import.meta as { env?: { DEV?: boolean } }).env?.DEV !== false;
    if (isDev && tabs.length > 5) {
      console.warn(`Museion AppShell: Untere Tab-Leiste sollte höchstens 5 Einträge enthalten (aktuell ${tabs.length}).`);
    }
  }, [tabs.length]);

  const hasFooter = Boolean((footer && footer.length > 0) || status);
  const hasGroups = Boolean(sidebarGroups && sidebarGroups.length > 0);

  const topbarMoreEntries: MenuEntry[] = useMemo(() => {
    if (!isTopbar || !sidebarGroups?.length) return [];
    const navPaths = new Set(nav.map((item) => item.to));
    const entries: MenuEntry[] = [];
    for (const group of sidebarGroups) {
      const items = group.items.filter((item) => !navPaths.has(item.to));
      if (!items.length) continue;
      if (entries.length) entries.push({ type: 'sep' });
      entries.push({ type: 'label', label: group.label });
      for (const item of items) {
        entries.push({
          type: 'item',
          label: item.label,
          icon: item.icon,
          onSelect: () => navigate(item.to),
        });
      }
    }
    return entries;
  }, [isTopbar, nav, sidebarGroups]);

  const resolvedTopbarAction = topbarAction ?? sidebarAction;
  const resolvedTopbarStatus = topbarStatus ?? status;

  return (
    <div
      className="app-shell"
      data-desktop-nav={desktopNav}
      data-focus={focus ? '' : undefined}
      data-dock={dock ? '' : undefined}
      data-sidebar-collapsed={collapsed ? '' : undefined}
    >
      {isTopbar ? (
        <header className="app-topbar">
          <a className="app-topbar-brand" {...linkProps(brand.to ?? '/')}>
            <span className="app-brand-logo" aria-hidden="true">
              {brand.logo}
            </span>
            <span>{brand.name}</span>
          </a>

          <nav className="app-topnav" aria-label="Hauptnavigation">
            {nav.map((item) => {
              const active = isNavActive(item, path);
              return (
                <a
                  key={item.to}
                  className="app-topnav-link"
                  aria-current={active ? 'page' : undefined}
                  {...linkProps(item.to)}
                >
                  <span>{item.label}</span>
                  {item.badge}
                </a>
              );
            })}
            {topbarMoreEntries.length > 0 ? (
              <Menu
                label="Weitere Bereiche"
                items={topbarMoreEntries}
                trigger={(props) => (
                  <button type="button" className="app-topnav-link app-topnav-more" {...props}>
                    <span>{moreLabel}</span>
                    <Icon name="down" size={14} />
                  </button>
                )}
              />
            ) : null}
          </nav>

          <div className="app-topbar-actions">
            {resolvedTopbarStatus ? <div className="app-topbar-status">{resolvedTopbarStatus}</div> : null}
            {resolvedTopbarAction}
            {footer?.map((item) => {
              const active = isNavActive(item, path);
              return (
                <IconButton
                  key={item.to}
                  icon={item.icon}
                  size="sm"
                  label={item.label}
                  active={active}
                  aria-current={active ? 'page' : undefined}
                  onClick={() => navigate(item.to)}
                />
              );
            })}
          </div>
        </header>
      ) : (
        <aside className="app-sidebar">
          <div className="app-sidebar-head">
            <a className="app-brand" {...linkProps(brand.to ?? '/')}>
              <span className="app-brand-logo" aria-hidden="true">
                {brand.logo}
              </span>
              <span>{brand.name}</span>
            </a>
            {sidebarCollapsible ? (
              <IconButton
                icon="panelLeft"
                size="sm"
                label="Seitenleiste einklappen"
                className="app-sidebar-toggle"
                onClick={() => setCollapsed(true)}
              />
            ) : null}
          </div>

          {sidebarAction ? <div className="app-sidebar-action">{sidebarAction}</div> : null}

          <nav className="app-nav" aria-label="Hauptnavigation">
            {nav.map((item) => (
              <SidebarNavItem key={item.to} item={item} path={path} />
            ))}
          </nav>

          <div className="app-sidebar-content">
            {hasGroups
              ? sidebarGroups?.map((group) => (
                  <div key={group.label} className="app-nav-group">
                    <div className="app-nav-heading">{group.label}</div>
                    <nav className="app-nav" aria-label={group.label}>
                      {group.items.map((item) => (
                        <SidebarNavItem key={item.to} item={item} path={path} />
                      ))}
                    </nav>
                  </div>
                ))
              : null}

            {sidebarContent ? (
              <>
                <div className="app-sidebar-divider" />
                {sidebarContent}
              </>
            ) : null}
          </div>

          {hasFooter ? (
            <div className="app-sidebar-footer">
              {footer?.map((item) => (
                <SidebarNavItem key={item.to} item={item} path={path} />
              ))}
              {status ? <div className="app-status">{status}</div> : null}
            </div>
          ) : null}
        </aside>
      )}

      <main className="app-main">
        {collapsed ? (
          <IconButton
            icon="panelLeft"
            label="Seitenleiste einblenden"
            className="app-sidebar-reopen"
            onClick={() => setCollapsed(false)}
          />
        ) : null}
        {children}
      </main>

      {dock ? <div className="app-dock">{dock}</div> : null}

      {tabs.length > 0 ? (
        <nav className="app-tabbar" aria-label="Hauptnavigation">
          {tabs.map((item) => {
            const active = isNavActive(item, path);
            return (
              <a
                key={item.to}
                className="app-tab"
                aria-current={active ? 'page' : undefined}
                {...linkProps(item.to)}
              >
                <Icon name={item.icon} size={24} />
                <span>{item.label}</span>
              </a>
            );
          })}
        </nav>
      ) : null}
    </div>
  );
}
