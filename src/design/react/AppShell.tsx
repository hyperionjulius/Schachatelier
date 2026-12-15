// Automatisch kopiert aus Designregeln/kit (Version 1.1.0) – nicht hier bearbeiten
import { useEffect, useState, type ReactNode } from 'react';
import { IconButton } from './Button.tsx';
import { Icon, type IconName } from './Icon.tsx';
import { linkProps } from './router.ts';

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
  sidebarAction?: ReactNode;
  sidebarContent?: ReactNode;
  sidebarGroups?: readonly SidebarGroup[];
  footer?: readonly NavItem[];
  status?: ReactNode;
  dock?: ReactNode;
  focus?: boolean;
  /** Erlaubt am Desktop/iPad (≥ 1024 px) das Einklappen der linken Seitenleiste. */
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
  sidebarAction,
  sidebarContent,
  sidebarGroups,
  footer,
  status,
  dock,
  focus = false,
  sidebarCollapsible = false,
  sidebarCollapsed,
  onSidebarCollapsedChange,
  children,
}: AppShellProps) {
  const [internalCollapsed, setInternalCollapsed] = useState(false);
  const collapsed = sidebarCollapsible ? (sidebarCollapsed ?? internalCollapsed) : false;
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

  return (
    <div
      className="app-shell"
      data-focus={focus ? '' : undefined}
      data-dock={dock ? '' : undefined}
      data-sidebar-collapsed={collapsed ? '' : undefined}
    >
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
