// load, unload and colonize (Plan 8.5 and 8.7).
//
//  load      a land stack next to (or on the same spot as) an own transport boards it. Costs the
//            boarding units all their remaining movement points.
//  unload    cargo steps onto an adjacent land spot. Costs the ship 1 MP. The land units arrive
//            with 0 MP (they act next turn). Onto a spot held by the enemy it is an amphibious
//            assault (attack x0.75), fought like a land battle and able to capture.
//  colonize  a transport on a free coastal spot founds a new settlement there (normal cost).
import { bagHas, bagSub } from '../../bag';
import { neighbourVertices } from '../../coords';
import type { GameEvent, Stack, UnitCounts } from '../../types';
import {
  isCoastalVertex,
  isLandVertex,
  isValidVertex,
  violatesDistanceRule,
} from '../boardQueries';
import { applyBattle } from '../combat';
import { cloneState, getPlayer, missingText, playerName, requireMainPhase } from '../guards';
import {
  addUnits,
  cleanUnits,
  containsUnits,
  describeUnits,
  enemyOccupants,
  hasShips,
  isLandStack,
  landStackAt,
  newStackId,
  placeStack,
  subUnits,
  unitEntries,
  unitSupply,
  unitTotal,
} from '../units/stacks';
import { defineHandler, fail, ok, type HandlerMap } from '../types';
import { isSeaStep, cargoCapacity, cargoUnits, cargoUsed, setCargo } from './shipUtils';

export const handlers: HandlerMap = {
  load: defineHandler<'load'>((state, playerId, cmd, ctx) => {
    const err = requireMainPhase(state, playerId);
    if (err) return fail(err);
    const land = state.stacks[cmd.stackId];
    if (!land || land.owner !== playerId) return fail('You do not have that stack.');
    const ship = state.stacks[cmd.shipId];
    if (!ship || ship.owner !== playerId) return fail('You do not have that ship.');
    if (!isLandStack(land)) return fail('Only land units can board a ship.');
    if (isLandStack(ship) || (ship.units.transport ?? 0) === 0) {
      return fail('Only a transport can carry land units.');
    }
    if (land.vertex !== ship.vertex && !isSeaStep(state, land.vertex, ship.vertex)) {
      return fail(
        'The transport must be on the same spot as your units or right next to it, by the water.',
      );
    }
    if (land.mpLeft <= 0) return fail('Those units have no movement points left.');

    let part: UnitCounts = cleanUnits(land.units);
    if (cmd.units && unitTotal(cmd.units) > 0) {
      part = cleanUnits(cmd.units);
      if (!containsUnits(land.units, part)) return fail('The stack does not have that many units.');
    }
    if (
      unitEntries(part).some(
        ([t]) => !(['scout', 'infantry', 'archer', 'cavalry', 'siege'] as string[]).includes(t),
      )
    ) {
      return fail('Only land units can board a ship.');
    }
    const free = cargoCapacity(ship, ctx.config) - cargoUsed(ship, ctx.config);
    const need = unitSupply(part, ctx.config);
    if (need > free) {
      return fail(
        `The transport has room for ${free} more supply, but those units need ${need}. Add a transport or board fewer units.`,
      );
    }

    const next = cloneState(state);
    const nLand = next.stacks[land.id] as Stack;
    const nShip = next.stacks[ship.id] as Stack;
    const rest = subUnits(nLand.units, part);
    if (unitTotal(rest) === 0) delete next.stacks[nLand.id];
    else nLand.units = rest;
    setCargo(nShip, addUnits(cargoUnits(nShip), part));
    return ok(next, [
      {
        kind: 'embark',
        text: `${playerName(next, playerId)} loaded ${describeUnits(part)} onto a transport.`,
        actor: playerId,
        at: [land.vertex, ship.vertex],
      },
    ]);
  }),

  unload: defineHandler<'unload'>((state, playerId, cmd, ctx) => {
    const err = requireMainPhase(state, playerId);
    if (err) return fail(err);
    const ship = state.stacks[cmd.shipId];
    if (!ship || ship.owner !== playerId || !hasShips(ship.units)) {
      return fail('You do not have that ship.');
    }
    const cargo = cargoUnits(ship);
    if (unitTotal(cargo) === 0) return fail('That ship carries nothing.');
    if (!isValidVertex(cmd.vertex)) return fail('That is not a valid spot.');
    const unloadCost = ctx.config.ships.unloadCost;
    if (ship.mpLeft < unloadCost) return fail('That ship has no movement points left to unload.');
    const target = cmd.vertex;
    const ok0 =
      isLandVertex(state, target) &&
      (target === ship.vertex || neighbourVertices(ship.vertex).includes(target));
    if (!ok0) return fail('Units can only be unloaded onto a land spot right next to the ship.');

    let part: UnitCounts = cargo;
    if (cmd.units && unitTotal(cmd.units) > 0) {
      part = cleanUnits(cmd.units);
      if (!containsUnits(cargo, part)) return fail('The ship does not carry that many units.');
    }
    const enemy = enemyOccupants(state, target, playerId);
    if (enemy.shipStack) return fail('You cannot unload there.');
    const assault = enemy.landStack !== undefined || enemy.structure !== undefined;
    if (assault && !unitEntries(part).some(([t]) => ctx.config.units[t].atk > 0)) {
      return fail('These units cannot attack.');
    }

    const next = cloneState(state);
    const nShip = next.stacks[ship.id] as Stack;
    nShip.mpLeft -= unloadCost;
    nShip.lastActedTurn = next.turn.n;
    setCargo(nShip, subUnits(cargoUnits(nShip), part));
    const who = playerName(next, playerId);
    const events: GameEvent[] = [];

    if (!assault) {
      placeStack(next, {
        id: newStackId(next),
        owner: playerId,
        vertex: target,
        units: part,
        mpLeft: 0, // they can act from the next turn on
        lastActedTurn: next.turn.n,
      });
      events.push({
        kind: 'disembark',
        text: `${who} landed ${describeUnits(part)}.`,
        actor: playerId,
        at: [ship.vertex, target],
      });
      return ok(next, events);
    }

    // amphibious assault
    const before = landStackAt(next, ship.vertex, playerId);
    const snapshot = before
      ? { units: { ...before.units }, mpLeft: before.mpLeft, lastActedTurn: before.lastActedTurn }
      : undefined;
    const attacker: Stack = {
      id: newStackId(next),
      owner: playerId,
      vertex: ship.vertex,
      units: part,
      mpLeft: 1,
      lastActedTurn: next.turn.n,
    };
    events.push({
      kind: 'assault',
      text: `${who} attacks from the sea with ${describeUnits(part)}.`,
      actor: playerId,
      at: [ship.vertex, target],
    });
    const report = applyBattle(next, attacker, target, ctx, { amphibious: true });
    events.push(...report.events);
    const placed = report.attackerStack;
    if (placed && placed.vertex !== target) {
      // the assault failed: the survivors climb back on board
      let survivors = placed.units;
      if (snapshot && placed.id !== attacker.id) {
        survivors = subUnits(placed.units, snapshot.units);
        placed.units = snapshot.units;
        placed.mpLeft = snapshot.mpLeft;
        placed.lastActedTurn = snapshot.lastActedTurn;
      } else {
        delete next.stacks[placed.id];
      }
      const back = next.stacks[ship.id];
      if (back) setCargo(back, addUnits(cargoUnits(back), survivors));
    }
    return ok(next, events);
  }),

  colonize: defineHandler<'colonize'>((state, playerId, cmd, ctx) => {
    const err = requireMainPhase(state, playerId);
    if (err) return fail(err);
    const ship = state.stacks[cmd.transportId];
    if (!ship || ship.owner !== playerId || !hasShips(ship.units)) {
      return fail('You do not have that ship.');
    }
    if ((ship.units.transport ?? 0) === 0) return fail('Only a transport can found a colony.');
    const v = ship.vertex;
    if (state.structures[v]) return fail('There is already a building there.');
    if (!isCoastalVertex(state, v)) return fail('A colony needs a spot on a coast.');
    if (violatesDistanceRule(state, v)) return fail('Too close to another building.');
    const cost = ctx.config.costs.settlement;
    const me = getPlayer(state, playerId);
    if (!bagHas(me.hand, cost)) return fail(missingText(me.hand, cost));

    const next = cloneState(state);
    const mine = getPlayer(next, playerId);
    mine.hand = bagSub(mine.hand, cost);
    next.structures[v] = { owner: playerId, kind: 'settlement', port: false, castle: false };
    const nShip = next.stacks[ship.id] as Stack;
    nShip.mpLeft = 0;
    nShip.lastActedTurn = next.turn.n;
    return ok(next, [
      {
        kind: 'colonize',
        text: `${playerName(next, playerId)} founded a new colony.`,
        actor: playerId,
        at: [v],
      },
    ]);
  }),
};
