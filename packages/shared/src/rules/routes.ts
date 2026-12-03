// Rules module: routes (Plan 8.9)
// Trade routes for trade ships. Owns command: route:assign.
//
// A route joins two of the owner's ports. The trade ship must lie at a berth (the water spot next
// to a port) of one of them. At the START of each of the owner's turns every active route pays
// `config.ships.routeIncome` card(s) of the resource chosen with the route (`choice`), or, when
// none was chosen, the resource the owner holds least of (ties: wood, brick, wool, grain, ore).
//
// A route is SUSPENDED (pays nothing, kept) while one of its ports is blockaded, the ship is away
// from both ports, or there is no open sea between the ports. It is BROKEN (removed) when the
// ship stack is gone or has no trade ship left, or a port is lost. Ports of other players are not
// used for routes in this version (no alliances).
import { bagAdd, bagGet } from '../bag';
import type { BalanceConfig } from '../config';
import {
  RESOURCES,
  type GameEvent,
  type GameState,
  type PlayerId,
  type Res,
  type TradeRoute,
  type VertexId,
} from '../types';
import { isValidVertex } from './boardQueries';
import { cloneState, getPlayer, playerName, requireMainPhase } from './guards';
import { berthsOf, isBlockaded, seaPath } from './ships/shipUtils';
import { defineHandler, fail, ok, type HandlerMap } from './types';

export type RouteIssue = 'broken' | 'blockade' | 'away' | 'no-sea';

function isOwnPort(state: GameState, owner: PlayerId, v: VertexId): boolean {
  const s = state.structures[v];
  return s !== undefined && s.owner === owner && s.port;
}

function openSea(state: GameState, owner: PlayerId, a: VertexId, b: VertexId): boolean {
  return seaPath(state, owner, berthsOf(state, a), new Set(berthsOf(state, b))) !== undefined;
}

/**
 * Why a route pays nothing right now (undefined = it is active). `stackLoad` counts how many
 * routes already claimed each stack in this pass: a stack with 1 trade ship serves 1 route.
 */
export function routeIssue(
  state: GameState,
  route: TradeRoute,
  stackLoad: Map<string, number> = new Map(),
): RouteIssue | undefined {
  const stack = state.stacks[route.shipStack];
  const ships = stack && stack.owner === route.owner ? (stack.units.tradeShip ?? 0) : 0;
  const used = stackLoad.get(route.shipStack) ?? 0;
  if (!stack || ships <= used) return 'broken';
  if (!isOwnPort(state, route.owner, route.portA) || !isOwnPort(state, route.owner, route.portB)) {
    return 'broken';
  }
  stackLoad.set(route.shipStack, used + 1);
  if (isBlockaded(state, route.portA) || isBlockaded(state, route.portB)) return 'blockade';
  const docked =
    berthsOf(state, route.portA).includes(stack.vertex) ||
    berthsOf(state, route.portB).includes(stack.vertex);
  if (!docked) return 'away';
  if (!openSea(state, route.owner, route.portA, route.portB)) return 'no-sea';
  return undefined;
}

/** The resource a route pays: its choice, else the one the player has least of. */
function routeResource(route: TradeRoute, hand: Partial<Record<Res, number>>): Res {
  if (route.choice) return route.choice;
  let best: Res = RESOURCES[0] as Res;
  for (const r of RESOURCES) if (bagGet(hand, r) < bagGet(hand, best)) best = r;
  return best;
}

/**
 * Start-of-turn income for the active player's routes (called from turn.ts beginTurn). Removes
 * broken routes and pays the active ones. Pure: returns a new state.
 */
export function applyRouteIncome(
  state: GameState,
  playerId: PlayerId,
  config: BalanceConfig,
): { state: GameState; events: GameEvent[] } {
  if (!state.tradeRoutes.some((r) => r.owner === playerId)) return { state, events: [] };
  const next = cloneState(state);
  const events: GameEvent[] = [];
  const me = getPlayer(next, playerId);
  const load = new Map<string, number>();
  const kept: TradeRoute[] = [];
  for (const route of next.tradeRoutes) {
    if (route.owner !== playerId) {
      kept.push(route);
      continue;
    }
    const issue = routeIssue(next, route, load);
    if (issue === 'broken') {
      events.push({
        kind: 'route-broken',
        text: `${playerName(next, playerId)} lost a trade route: its ship or port is gone.`,
        actor: playerId,
        at: [route.portA, route.portB],
      });
      continue;
    }
    kept.push(route);
    if (issue) continue; // suspended
    const res = routeResource(route, me.hand);
    const n = config.ships.routeIncome;
    me.hand = bagAdd(me.hand, { [res]: n });
    events.push({
      kind: 'route-income',
      text: `A trade route brought ${playerName(next, playerId)} ${n} ${res}.`,
      actor: playerId,
      at: [route.portA, route.portB],
    });
  }
  next.tradeRoutes = kept;
  return { state: next, events };
}

export const handlers: HandlerMap = {
  'route:assign': defineHandler<'route:assign'>((state, playerId, cmd) => {
    const err = requireMainPhase(state, playerId);
    if (err) return fail(err);
    const ship = state.stacks[cmd.shipId];
    if (!ship || ship.owner !== playerId) return fail('You do not have that ship.');
    if ((ship.units.tradeShip ?? 0) === 0) return fail('Only a trade ship can work a trade route.');
    if (!isValidVertex(cmd.portA) || !isValidVertex(cmd.portB))
      return fail('That is not a valid spot.');
    if (cmd.portA === cmd.portB) return fail('A route needs two different ports.');
    if (!isOwnPort(state, playerId, cmd.portA) || !isOwnPort(state, playerId, cmd.portB)) {
      return fail('Both ends of a trade route must be your own ports.');
    }
    if (isBlockaded(state, cmd.portA) || isBlockaded(state, cmd.portB)) {
      return fail('Enemy warships blockade one of these ports.');
    }
    if (
      !berthsOf(state, cmd.portA).includes(ship.vertex) &&
      !berthsOf(state, cmd.portB).includes(ship.vertex)
    ) {
      return fail('Move the trade ship to the water spot next to one of the two ports first.');
    }
    if (!openSea(state, playerId, cmd.portA, cmd.portB)) {
      return fail('There is no open sea between those two ports.');
    }

    const next = cloneState(state);
    const same = (r: TradeRoute): boolean =>
      r.shipStack === ship.id &&
      ((r.portA === cmd.portA && r.portB === cmd.portB) ||
        (r.portA === cmd.portB && r.portB === cmd.portA));
    const existing = next.tradeRoutes.find(same);
    let text: string;
    if (existing) {
      if (cmd.choice) existing.choice = cmd.choice;
      else delete existing.choice;
      text = 'changed what a trade route brings in';
    } else {
      const route: TradeRoute = {
        owner: playerId,
        shipStack: ship.id,
        portA: cmd.portA,
        portB: cmd.portB,
      };
      if (cmd.choice) route.choice = cmd.choice;
      const mine = next.tradeRoutes.filter((r) => r.shipStack === ship.id);
      if (mine.length >= (ship.units.tradeShip ?? 0)) {
        // every trade ship of this fleet already has a route: replace the oldest one
        next.tradeRoutes = next.tradeRoutes.filter((r) => r !== mine[0]);
      }
      next.tradeRoutes.push(route);
      text = 'opened a trade route';
    }
    return ok(next, [
      {
        kind: 'route-assign',
        text: `${playerName(next, playerId)} ${text}.`,
        actor: playerId,
        at: [cmd.portA, cmd.portB],
      },
    ]);
  }),
};
