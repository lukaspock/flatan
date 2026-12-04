// Rules module: build
// Building roads and settlements (Plan 8.5). Owns commands: build:road,build:settlement
//
// Road: a land edge, free, connected to the player's own network (see edgeConnectsToNetwork).
// Settlement: a free land vertex that obeys the distance rule and touches one of the player's
// own roads. Costs come from config.costs; the setup phase has its own (free) placement rules.
import { bagHas, bagSub } from '../bag';
import {
  edgeConnectsToNetwork,
  hasOwnRoadAtVertex,
  hasOwnShipAtVertex,
  isLandEdge,
  isLandVertex,
  isValidEdge,
  isValidVertex,
  violatesDistanceRule,
} from './boardQueries';
import { getPlayer, missingText, playerName, requireMainPhase, cloneState } from './guards';
import { defineHandler, fail, ok, type HandlerMap } from './types';

export const handlers: HandlerMap = {
  'build:road': defineHandler<'build:road'>((state, playerId, cmd, ctx) => {
    const err = requireMainPhase(state, playerId);
    if (err) return fail(err);
    if (!isValidEdge(cmd.edge) || !isLandEdge(state, cmd.edge))
      return fail('Roads can only be built on land.');
    if (state.roads[cmd.edge]) return fail('There is already a road there.');
    if (!edgeConnectsToNetwork(state, cmd.edge, playerId)) {
      return fail('A road must connect to your own roads or buildings.');
    }
    const cost = ctx.config.costs.road;
    const me = getPlayer(state, playerId);
    if (!bagHas(me.hand, cost)) return fail(missingText(me.hand, cost));

    const next = cloneState(state);
    const mine = getPlayer(next, playerId);
    mine.hand = bagSub(mine.hand, cost);
    next.roads[cmd.edge] = { owner: playerId };
    return ok(next, [
      {
        kind: 'build-road',
        text: `${playerName(next, playerId)} built a road.`,
        actor: playerId,
        at: [cmd.edge],
      },
    ]);
  }),

  'build:settlement': defineHandler<'build:settlement'>((state, playerId, cmd, ctx) => {
    const err = requireMainPhase(state, playerId);
    if (err) return fail(err);
    const vertex = cmd.vertex;
    if (!isValidVertex(vertex) || !isLandVertex(state, vertex))
      return fail('Settlements can only be built on land.');
    if (state.structures[vertex]) return fail('There is already a building there.');
    if (violatesDistanceRule(state, vertex)) {
      return fail(
        'Too close to another settlement. Settlements need at least two edges between them.',
      );
    }
    if (
      !hasOwnRoadAtVertex(state, vertex, playerId) &&
      !hasOwnShipAtVertex(state, vertex, playerId)
    ) {
      return fail(
        'A settlement must be connected to one of your roads or reached by one of your ships.',
      );
    }
    const cost = ctx.config.costs.settlement;
    const me = getPlayer(state, playerId);
    if (!bagHas(me.hand, cost)) return fail(missingText(me.hand, cost));

    const next = cloneState(state);
    const mine = getPlayer(next, playerId);
    mine.hand = bagSub(mine.hand, cost);
    next.structures[vertex] = { owner: playerId, kind: 'settlement', port: false, castle: false };
    return ok(next, [
      {
        kind: 'build-settlement',
        text: `${playerName(next, playerId)} built a settlement.`,
        actor: playerId,
        at: [vertex],
      },
    ]);
  }),
};
