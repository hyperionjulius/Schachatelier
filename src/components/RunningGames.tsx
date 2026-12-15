import { useState } from 'react';
import { Icon, Menu, linkProps, navigate } from '../design/react/index.ts';
import { botById } from '../lib/bots';
import { useLichess } from '../lib/lichess';
import { useStore } from '../lib/store';
import { gameLink } from '../pages/Game';

interface Destination {
  url: string;
  opponent: string;
}

export default function RunningGames({ path }: { path: string }) {
  const { games, lock } = useLichess((s) => s.live);
  const local = useStore((s) => s.activeGame);
  const onBoard = path.startsWith('/lichess/game/');
  const [lastBoard, setLastBoard] = useState('');
  if (onBoard && lastBoard !== path) setLastBoard(path);

  const destinations: Destination[] = [];
  for (const game of games) {
    const url = `/lichess/game/${game.gameId}`;
    if (url === path) continue;
    const opponent = game.opponent?.username ?? (game.opponent?.ai ? `Lichess-KI ${game.opponent.ai}` : game.gameId);
    if (url === lastBoard) destinations.unshift({ url, opponent });
    else destinations.push({ url, opponent });
  }
  if (local && !lock && !path.startsWith('/play/')) {
    destinations.push({
      url: gameLink(local.botId, {
        color: local.userColor, tc: local.tc, assist: local.assist, course: local.courseId, resume: true, resumeId: local.id,
      }),
      opponent: botById(local.botId, local.botElo).name,
    });
  }

  const first = destinations[0];
  if (!first) return null;
  const label = onBoard ? 'Wechseln zur Partie' : 'Zurück zur Partie';
  return (
    <nav className="sa-running-games" aria-label="Laufende Partien">
      <a
        className="sa-return-game"
        aria-label={`${label} gegen ${first.opponent}`}
        title={`${label} gegen ${first.opponent}`}
        {...linkProps(first.url)}
      >
        <Icon name="play" size={16} />
        {onBoard ? <span className="sa-ellipsis">Zu {first.opponent}</span> : 'Zurück zur Partie'}
      </a>
      {destinations.length > 1 && (
        <Menu
          title="Laufende Partien"
          items={destinations.map(({ url, opponent }) => ({
            icon: 'play',
            label: `Gegen ${opponent}`,
            onSelect: () => navigate(url),
          }))}
          trigger={(props) => (
            <button type="button" className="sa-choose-game" aria-label="Partie auswählen" {...props}>
              {destinations.length}
              <Icon name="down" size={14} />
            </button>
          )}
        />
      )}
    </nav>
  );
}
