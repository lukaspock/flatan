// Rules module: upgrade
// Upgrading structures: city, port, castle (Plan 8.5). Owns commands: upgrade:city,upgrade:port,upgrade:castle
//
// City: own settlement. Port: own coastal settlement or city with a free berth next to it (a
// water vertex a ship can dock at). Castle: own city. Fleet caps and ships live elsewhere.
import { bagHas, bagSub } from '../bag';
import type { CostKey } from '../config';
import type { GameState, PlayerId, Structure, VertexId } from '../types';
import { freeBerths, isCoastalVertex, isValidVertex } from './boardQueries';
import { getPlayer, missingText, playerName, requireMainPhase, cloneState } from './guards';
import { defineHandler, fail, ok, type HandlerMap, type Result, type RuleContext } from './types';

/** Shared flow: check turn and ownership, run `check`, charge the cost and apply the change. */
function upgrade(
  state: GameState,
  playerId: PlayerId,
  vertex: VertexId,
  ctx: RuleContext,
  options: {
    cost: CostKey;
    check: (s: Structure) => string | undefined;
    apply: (s: Structure) => void;
    kind: string;
    text: string;
  },
): Result {
  const err = requireMainPhase(state, playerId);
  if (err) return fail(err);
  if (!isValidVertex(vertex)) return fail('That is not a valid spot.');
  const structure = state.structures[vertex];
  if (!structure || structure.owner !== playerId) return fail('You do not have a building there.');
  const problem = options.check(structure);
  if (problem) return fail(problem);
  const cost = ctx.config.costs[options.cost];
  const me = getPlayer(state, playerId);
  if (!bagHas(me.hand, cost)) return fail(missingText(me.hand, cost));

  const next = cloneState(state);
  const mine = getPlayer(next, playerId);
  mine.hand = bagSub(mine.hand, cost);
  options.apply(next.structures[vertex] as Structure);
  return ok(next, [
    {
      kind: options.kind,
      text: `${playerName(next, playerId)} ${options.text}`,
      actor: playerId,
      at: [vertex],
      public: options.kind === 'upgrade-castle',
    },
  ]);
}

export const handlers: HandlerMap = {
  'upgrade:city': defineHandler<'upgrade:city'>((state, playerId, cmd, ctx) =>
    upgrade(state, playerId, cmd.vertex, ctx, {
      cost: 'city',
      kind: 'upgrade-city',
      text: 'upgraded a settlement to a city.',
      check: (s) => (s.kind === 'city' ? 'That building is already a city.' : undefined),
      apply: (s) => {
        s.kind = 'city';
      },
    }),
  ),

  'upgrade:port': defineHandler<'upgrade:port'>((state, playerId, cmd, ctx) =>
    upgrade(state, playerId, cmd.vertex, ctx, {
      cost: 'port',
      kind: 'upgrade-port',
      text: 'turned a building into a port.',
      check: (s) => {
        if (s.port) return 'That building is already a port.';
        if (!isCoastalVertex(state, cmd.vertex)) return 'Ports can only be built on the coast.';
        if (freeBerths(state, cmd.vertex, playerId).length === 0) {
          return 'A port needs a free sea spot next to it for ships.';
        }
        return undefined;
      },
      apply: (s) => {
        s.port = true;
      },
    }),
  ),

  'upgrade:castle': defineHandler<'upgrade:castle'>((state, playerId, cmd, ctx) =>
    upgrade(state, playerId, cmd.vertex, ctx, {
      cost: 'castle',
      kind: 'upgrade-castle',
      text: 'built a castle.',
      check: (s) => {
        if (s.kind !== 'city') return 'A castle can only be built on a city.';
        if (s.castle) return 'That city already has a castle.';
        return undefined;
      },
      apply: (s) => {
        s.castle = true;
        s.garrisonHeal = true; // flag only: units have no hit points to restore (see README)
      },
    }),
  ),
};
