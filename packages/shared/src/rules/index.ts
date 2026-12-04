// Rules entry point: applyCommand(state, playerId, command) -> Result.
//
// Each area (setup, turn, build, ...) is one module exporting `handlers`. They are merged into a
// registry here. Adding a rule never means editing someone else's file.
import { balance, type BalanceConfig } from '../config';
import type { Command, CommandType } from '../protocol';
import { makeRng } from '../rng';
import type { GameState, LogEntry, PlayerId } from '../types';
import { handlers as build } from './build';
import { handlers as combat } from './combat';
import { handlers as devcards } from './devcards';
import { handlers as move } from './move';
import { handlers as production } from './production';
import { handlers as recruit } from './recruit';
import { handlers as resign } from './resign';
import { handlers as robber } from './robber';
import { handlers as routes } from './routes';
import { handlers as setup } from './setup';
import { handlers as ships } from './ships';
import { handlers as trade } from './trade';
import { handlers as turn } from './turn';
import { handlers as upgrade } from './upgrade';
import { handlers as victory } from './victory';
import { fail, type HandlerMap, type Result } from './types';

export * from './types';
export { legalActions, type LegalAction, type Selection } from './legal';
export { victoryPoints, totalVictoryPoints } from './victory';
export {
  DEV_CARD_NAMES,
  cardPlayProblem,
  deckSize,
  hiddenVictoryPoints,
  playedThisTurn,
} from './devcards';
export { bestDiscard, discardOwed, randomDiscard } from './robber';
import './units/legalUnits'; // registers the land-warfare legal-action providers
import './ships/legalShips'; // registers the ship legal-action providers
export * from './units/hooks';

const MODULES: Record<string, HandlerMap> = {
  setup,
  turn,
  production,
  robber,
  build,
  upgrade,
  trade,
  victory,
  recruit,
  move,
  combat,
  ships,
  routes,
  resign,
  devcards,
};

/** Merge handler maps; two modules claiming the same command is a programming error. */
export function mergeHandlers(modules: Record<string, HandlerMap>): HandlerMap {
  const merged: HandlerMap = {};
  const owner: Partial<Record<CommandType, string>> = {};
  for (const [moduleName, map] of Object.entries(modules)) {
    for (const type of Object.keys(map) as CommandType[]) {
      if (owner[type]) {
        throw new Error(
          `Command "${type}" is handled by both "${owner[type]}" and "${moduleName}"`,
        );
      }
      owner[type] = moduleName;
      merged[type] = map[type];
    }
  }
  return merged;
}

const registry = mergeHandlers(MODULES);

export interface ApplyOptions {
  now?: number;
  config?: BalanceConfig;
}

/**
 * Validate and apply one command. Never throws for bad player input; returns {ok:false,error}.
 * On success: rev is increased by one, events become log entries, and the PRNG state is stored.
 */
export function applyCommand(
  state: GameState,
  playerId: PlayerId,
  command: Command,
  options: ApplyOptions = {},
): Result {
  if (!state.players.some((p) => p.id === playerId)) return fail('You are not in this game.');
  if (state.winner) return fail('The game is over.');

  const handler = registry[command.type];
  if (!handler) return fail('Not implemented yet');

  const rng = makeRng(state.rngState);
  const ctx = { rng, config: options.config ?? balance, now: options.now ?? Date.now() };
  const result = handler(state, playerId, command, ctx);
  if (!result.ok) return result;

  const rev = state.rev + 1;
  const nextId = (state.log[state.log.length - 1]?.id ?? 0) + 1;
  const entries: LogEntry[] = result.events.map((e, i) => ({
    id: nextId + i,
    rev,
    kind: e.kind,
    text: e.text,
    actor: e.actor,
    at: e.at,
    public: e.public ?? false,
  }));
  const next: GameState = {
    ...result.state,
    rev,
    rngState: rng.state,
    log: [...result.state.log, ...entries],
  };
  return { ok: true, state: next, events: result.events };
}
