// Turn-order checks shared by the rules modules. They return a plain-language error or undefined.
import type { GameState, PlayerId, PlayerState } from '../types';

/** Deep copy of plain game data (GameState is JSON-safe). Handlers clone before they change anything. */
export function cloneState<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

export function activePlayer(state: GameState): PlayerState | undefined {
  return state.players[state.turn.index];
}

export function playerName(state: GameState, id: PlayerId): string {
  return state.players.find((p) => p.id === id)?.name ?? id;
}

export function getPlayer(state: GameState, id: PlayerId): PlayerState {
  const p = state.players.find((x) => x.id === id);
  if (!p) throw new Error(`Unknown player ${id}`);
  return p;
}

/** The player must be the active player in the given phase ('main' by default). */
export function requireActiveTurn(
  state: GameState,
  playerId: PlayerId,
  phase: 'roll' | 'robber' | 'main' = 'main',
): string | undefined {
  const { phase: current } = state.turn;
  if (current === 'ended') return 'The game is over.';
  if (current === 'setup') return 'Finish the setup phase first.';
  const active = activePlayer(state);
  if (!active || active.id !== playerId) {
    return `It is ${active?.name ?? 'someone else'}'s turn.`;
  }
  if (current === phase) return undefined;
  if (current === 'roll') return 'Roll the dice first.';
  if (current === 'robber') return 'Move the robber first.';
  return phase === 'roll' ? 'You have already rolled this turn.' : 'The robber has already moved.';
}

/** Like requireActiveTurn(..., 'main'), for build/upgrade/trade handlers. */
export function requireMainPhase(state: GameState, playerId: PlayerId): string | undefined {
  return requireActiveTurn(state, playerId, 'main');
}

/** "You need 1 more brick and 2 more ore." for a missing cost. */
export function missingText(
  have: Partial<Record<string, number>>,
  need: Partial<Record<string, number>>,
): string {
  const parts: string[] = [];
  for (const [res, n] of Object.entries(need)) {
    const lack = (n ?? 0) - (have[res] ?? 0);
    if (lack > 0) parts.push(`${lack} more ${res}`);
  }
  return `You need ${parts.join(' and ')}.`;
}
