// Automatisch kopiert aus Designregeln/kit (Version 1.0.0) – nicht hier bearbeiten
import { useMemo, useState, type ReactNode } from 'react';
import { IconButton } from './Button.tsx';
import { Icon, type IconName } from './Icon.tsx';
import { Page } from './Page.tsx';
import { PageHeader } from './PageHeader.tsx';
import { linkProps } from './router.ts';

export interface SettingsSection {
  id: string;
  label: string;
  description: string;
  icon: IconName;
  keywords?: readonly string[];
}

export interface SettingsLayoutProps {
  sections: readonly SettingsSection[];
  /** Aktive Bereichs-ID; fehlt sie, zeigt die mobile Ansicht die Übersicht. */
  active?: string;
  /** Bereich, der auf dem Desktop ohne aktive ID gezeigt und markiert wird (meist der erste). */
  fallback?: string;
  basePath?: string;
  searchPlaceholder?: string;
  children: ReactNode;
}

export function SettingsLayout({
  sections,
  active,
  fallback,
  basePath = '/einstellungen',
  searchPlaceholder = 'Einstellungen durchsuchen',
  children,
}: SettingsLayoutProps) {
  const [query, setQuery] = useState('');
  const normalizedBase = basePath.endsWith('/') ? basePath.slice(0, -1) : basePath;

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();
    if (!term) return sections;
    return sections.filter((section) => {
      if (section.label.toLowerCase().includes(term)) return true;
      if (section.description.toLowerCase().includes(term)) return true;
      return section.keywords?.some((kw) => kw.toLowerCase().includes(term)) ?? false;
    });
  }, [sections, query]);

  return (
    <div className="settings-layout" data-view={active ? 'section' : 'index'}>
      <nav className="settings-nav" aria-label="Einstellungen">
        <div className="search-field">
          <Icon name="search" size={20} />
          <input
            type="search"
            className="input"
            value={query}
            placeholder={searchPlaceholder}
            aria-label={searchPlaceholder}
            onChange={(event) => setQuery(event.target.value)}
          />
          {query ? <IconButton icon="x" label="Suche leeren" size="sm" onClick={() => setQuery('')} /> : null}
        </div>

        {filtered.length > 0 ? (
          <div className="list">
            {filtered.map((section) => {
              const isCurrent = section.id === active;
              // Ohne aktive ID zeigt nur der Desktop den ersten Bereich – daher nur Klasse, kein aria-current
              const isFallback = !active && section.id === fallback;
              return (
                <a
                  key={section.id}
                  className={isFallback ? 'list-row is-fallback' : 'list-row'}
                  aria-current={isCurrent ? 'page' : undefined}
                  {...linkProps(`${normalizedBase}/${section.id}`)}
                >
                  <span className="list-lead">
                    <Icon name={section.icon} size={20} />
                  </span>
                  <span className="list-body">
                    <span className="list-title">{section.label}</span>
                    <span className="list-meta">{section.description}</span>
                  </span>
                  <span className="list-trail list-trail-chevron" aria-hidden="true">
                    <Icon name="right" size={20} />
                  </span>
                </a>
              );
            })}
          </div>
        ) : (
          <p className="settings-empty">Keine passenden Einstellungen gefunden.</p>
        )}
      </nav>

      <section className="settings-panel">{children}</section>
    </div>
  );
}

export interface SettingsGroupProps {
  title: string;
  note?: ReactNode;
  children: ReactNode;
}

export function SettingsGroup({ title, note, children }: SettingsGroupProps) {
  return (
    <section className="settings-group">
      <h3 className="settings-group-title">{title}</h3>
      <div className="settings-group-body">{children}</div>
      {note ? <p className="settings-group-note">{note}</p> : null}
    </section>
  );
}

export interface SettingRowProps {
  label: ReactNode;
  description?: ReactNode;
  control: ReactNode;
  stacked?: boolean;
  wrap?: boolean;
  htmlFor?: string;
  className?: string;
}

export function SettingRow({
  label,
  description,
  control,
  stacked = false,
  wrap = false,
  htmlFor,
  className,
}: SettingRowProps) {
  const classes = ['setting-row', stacked ? 'is-stacked' : '', wrap ? 'is-wrap' : '', className ?? '']
    .filter(Boolean)
    .join(' ');

  return (
    <div className={classes}>
      <div className="setting-text">
        {htmlFor ? (
          <label className="setting-label" htmlFor={htmlFor}>
            {label}
          </label>
        ) : (
          <span className="setting-label">{label}</span>
        )}
        {description ? <span className="setting-desc">{description}</span> : null}
      </div>
      <div className="setting-control">{control}</div>
    </div>
  );
}

export interface SettingsPageProps {
  sections: readonly SettingsSection[];
  /** Aktive Bereichs-ID aus der URL (`/einstellungen/<id>`); fehlt sie, gilt die Übersicht. */
  active?: string;
  title?: string;
  subtitle?: ReactNode;
  basePath?: string;
  searchPlaceholder?: string;
  /** Liefert den Inhalt eines Bereichs (beginnend mit `<h2>`). */
  renderSection: (id: string) => ReactNode;
}

/**
 * Komplette Einstellungsseite nach Museion-Muster:
 * Handy – Übersicht mit großer Kopfzeile, Bereich mit Zurück-Kopfzeile;
 * Desktop – immer „Einstellungen“ als Titel, links Bereichsliste, rechts Inhalt
 * (ohne aktive ID der erste Bereich).
 */
export function SettingsPage({
  sections,
  active,
  title = 'Einstellungen',
  subtitle,
  basePath = '/einstellungen',
  searchPlaceholder,
  renderSection,
}: SettingsPageProps) {
  const current = sections.find((section) => section.id === active);
  const shown = current?.id ?? sections[0]?.id;

  return (
    <Page>
      {current ? <PageHeader className="only-mobile" title={current.label} back={basePath} /> : null}
      <PageHeader className={current ? 'only-desktop' : undefined} title={title} subtitle={subtitle} />
      <SettingsLayout
        sections={sections}
        active={current?.id}
        fallback={shown}
        basePath={basePath}
        searchPlaceholder={searchPlaceholder}
      >
        {shown ? renderSection(shown) : null}
      </SettingsLayout>
    </Page>
  );
}
