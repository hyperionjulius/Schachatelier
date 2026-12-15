import { Icon, IconButton, Page, PageHeader, linkProps } from '../design/react/index.ts';
import { openSettings } from '../app/settingsNavigation';
import { HUB_GROUPS } from '../app/navigation.ts';
import { useLichess } from '../lib/lichess';
import { useStore } from '../lib/store';
import { isDue } from '../lib/srs';

/** Sammelpunkt („Mehr“): alle Nebenziele gruppiert wie in der Desktop-Seitenleiste. */
export default function More() {
  const dueMistakes = useStore((s) => s.mistakes.filter((m) => isDue(m.card)).length);
  const gamesCount = useStore((s) => s.games.length);
  const liveGames = useLichess((s) => s.live.games.length);

  const badgeFor = (to: string) => {
    if (to === '/mistakes' && dueMistakes > 0) return <span className="badge is-warning">{dueMistakes}</span>;
    if (to === '/games' && gamesCount > 0) return <span className="badge">{gamesCount}</span>;
    if (to === '/lichess' && liveGames > 0) return <span className="badge is-success">{liveGames} aktiv</span>;
    return null;
  };

  return (
    <Page>
      <PageHeader
        title="Mehr"
        subtitle="Weitere Trainingsmodi, Analyse, Werkzeuge und Fortschritt."
        actions={
          <IconButton
            icon="settings"
            label="Einstellungen"
            aria-haspopup="dialog"
            onClick={openSettings}
          />
        }
      />

      {HUB_GROUPS.map((group) => (
        <section key={group.label} className="hub-group">
          <h2>{group.label}</h2>
          <div className="list is-boxed">
            {group.items.map((item) => (
              <a key={item.to} className="list-row" {...linkProps(item.to)}>
                <span className="list-lead">
                  <Icon name={item.icon} size={20} />
                </span>
                <span className="list-body">
                  <span className="list-title">{item.label}</span>
                  {item.description ? <span className="list-meta">{item.description}</span> : null}
                </span>
                <span className="list-trail">
                  {badgeFor(item.to)}
                  <Icon name="right" size={20} />
                </span>
              </a>
            ))}
          </div>
        </section>
      ))}
    </Page>
  );
}
