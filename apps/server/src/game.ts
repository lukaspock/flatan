// A running game inside a room: owns the GameState, applies commands through the shared rules and
// produces per-player views. The server NEVER sends GameState, only PlayerView (Plan 7.5).
//
// Later agents extend this file with: turn timer, persistence hooks, fog knowledge updates.
import {
  applyCommand,
  buildView,
  createInitialState,
  type Ack,
  type Command,
  type GameState,
  type PlayerView,
  type Settings,
} from '@catan/shared';
import { randomInt } from 'node:crypto';
import { generateMap } from './mapgen';
import type { Room } from './rooms';

export class GameSession {
  constructor(public state: GameState) {}

  /** Apply one command from one player. Returns the ack to send back to that player. */
  handleCommand(playerId: string, command: Command): Ack {
    const result = applyCommand(this.state, playerId, command);
    if (!result.ok) return { ok: false, error: result.error };
    this.state = result.state;
    return { ok: true };
  }

  viewFor(playerId: string): PlayerView {
    return buildView(this.state, playerId);
  }
}

/** Create the game for a room (map generation + initial state). Never throws. */
export function startGame(
  room: Room,
): { ok: true; session: GameSession } | { ok: false; error: string } {
  try {
    const seed = room.settings.seed ?? randomInt(0, 2 ** 32);
    const map = generateMap(seed, room.players.length);
    const settings: Settings = { ...room.settings, seed };
    const state = createInitialState({
      id: room.code,
      seed,
      settings,
      players: room.players.map((p) => ({ id: p.id, name: p.name, colour: p.colour })),
      map,
    });
    return { ok: true, session: new GameSession(state) };
  } catch (err) {
    const reason = err instanceof Error ? err.message : 'unknown problem';
    return { ok: false, error: `Could not start the game: ${reason}.` };
  }
}

/** Send every connected player their own view. `send` is injected so this stays testable. */
export function broadcastViews(
  room: Room,
  send: (socketId: string, payload: { view: PlayerView; rev: number }) => void,
): void {
  const session = room.game;
  if (!session) return;
  for (const p of room.players) {
    if (!p.socketId) continue;
    const view = session.viewFor(p.id);
    send(p.socketId, { view, rev: view.rev });
  }
}
