// Elimination (Plan 8.8): a player with no structures and no units is out.
import type { GameEvent, GameState, PlayerId } from '../../types';
import { playerName } from '../guards';

export function hasAnyPieces(state: GameState, playerId: PlayerId): boolean {
  if (Object.values(state.structures).some((s) => s.owner === playerId)) return true;
  return Object.values(state.stacks).some((s) => s.owner === playerId);
}

/** Marks players without structures and units as eliminated. Edits the draft, returns events. */
export function applyEliminations(draft: GameState, playerIds: PlayerId[]): GameEvent[] {
  const events: GameEvent[] = [];
  for (const id of new Set(playerIds)) {
    const p = draft.players.find((x) => x.id === id);
    if (!p || p.eliminated || hasAnyPieces(draft, id)) continue;
    p.eliminated = true;
    events.push({
      kind: 'eliminated',
      text: `${playerName(draft, id)} has lost everything and is out of the game.`,
      public: true,
    });
  }
  return events;
}
