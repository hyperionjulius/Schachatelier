import type { LiveGameInfo, LiveSnapshot } from './lichess';

/**
 * Die Annahme, der Brett-Stream und der Konto-Stream sind unabhängig.
 * Bis eine Partie im Konto-Stream steht, ergänzen wir sie nur im Speicher.
 */
export class PlayingGames {
  private extra = new Map<string, LiveGameInfo>();
  private finished = new Set<string>();
  private status: LiveSnapshot;
  readonly accepting = new Set<string>();

  constructor(initial: LiveSnapshot) {
    this.status = initial;
  }

  update(status: LiveSnapshot) {
    // Beim Neuverbinden liefert der Server zunächst eine leere Liste.
    const previous = this.status;
    this.status = status;
    if (!previous.connected || !status.connected) {
      for (const game of previous.games) this.remember(game);
    }
    for (const game of status.games) this.extra.delete(game.gameId);
    return this.snapshot();
  }

  remember(game: LiveGameInfo) {
    if (game.gameId && !this.finished.has(game.gameId) && !this.status.games.some((g) => g.gameId === game.gameId)) {
      this.extra.set(game.gameId, game);
    }
  }

  finish(id: string) {
    this.extra.delete(id);
    this.finished.add(id);
  }

  // Eine verspätete HTTP-Antwort darf neu hinzugekommene Partien nicht löschen
  // und beendete Partien nicht zurückbringen.
  async recover(load: () => Promise<LiveGameInfo[]>) {
    const before = new Map(this.extra);
    const games = await load();
    for (const [id, game] of before) {
      if (this.extra.get(id) === game) this.extra.delete(id);
    }
    for (const game of games) {
      if (!this.extra.has(game.gameId)) this.remember(game);
    }
  }

  snapshot(): LiveSnapshot {
    const byId = new Map(this.extra);
    for (const game of this.status.games) byId.set(game.gameId, game);
    const games = [...byId.values()].filter((game) => !this.finished.has(game.gameId));
    return {
      ...this.status,
      games,
      lock: this.status.lock || games.some((game) => game.speed !== 'correspondence'),
    };
  }
}
