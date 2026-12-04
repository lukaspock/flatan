// Legal-action providers for ships (client-safe: they only read the PlayerView).
//   'ship-load'      a land stack next to an own transport: board it
//   'ship-unload'    a ship with cargo: land on a neighbouring land spot (or assault what is there)
//   'ship-colonize'  a transport on a free coastal spot: found a colony
//   'ship-route'     a trade ship next to an own port: open a trade route to another own port
// Ship moves, naval attacks and bombardment use the generic 'stack' provider of legal.ts (the
// commands are the same `move` / `attack`). Registered when rules/index.ts imports this file.
import { edgeBetween, hexesOfEdge, hexesOfVertex, neighbourVertices } from '../../coords';
import { SHIP_UNITS, STRUCTURE_KINDS, type UnitCounts, type VertexId } from '../../types';
import type { PlayerView, ViewStack } from '../../view';
import {
  missingText,
  registerLegalProvider,
  type LegalAction,
  type LegalContext,
  type LegalProvider,
} from '../legal';
import { unitSupply, unitTotal } from '../units/stacks';

function problemOf(
  ctx: LegalContext,
  cost?: Parameters<typeof missingText>[1],
): string | undefined {
  const { view, myTurn } = ctx;
  if (!myTurn) return 'It is not your turn.';
  if (view.turn.phase === 'roll') return 'Roll the dice first.';
  if (view.turn.phase !== 'main') return 'You cannot do this right now.';
  return cost ? missingText(view.hand, cost) : undefined;
}

function act(command: LegalAction['command'], label: string, problem?: string): LegalAction {
  return problem === undefined
    ? { command, label, enabled: true }
    : { command, label, enabled: false, reason: problem };
}

const isShipStack = (s: ViewStack): boolean => SHIP_UNITS.some((u) => (s.units[u] ?? 0) > 0);

const terrainOf = (view: PlayerView, hex: string) => view.explored[hex]?.terrain;

/** Known land hexes around a vertex. */
function landCount(view: PlayerView, v: VertexId): number {
  return hexesOfVertex(v).filter((h) => {
    const t = terrainOf(view, h);
    return t !== undefined && t !== 'sea';
  }).length;
}

/** Edge touches water: a known sea hex, or a hex we know nothing about (optimistic). */
function edgeTouchesSea(view: PlayerView, a: VertexId, b: VertexId): boolean {
  const e = edgeBetween(a, b);
  return e !== undefined && hexesOfEdge(e).some((h) => terrainOf(view, h) === 'sea');
}

function foreignAt(view: PlayerView, v: VertexId) {
  const structure = view.structures[v];
  const stacks = Object.values(view.stacks).filter((s) => s.vertex === v && s.owner !== view.me);
  return {
    structure: structure && structure.owner !== view.me ? structure : undefined,
    ships: stacks.some(isShipStack),
    land: stacks.some((s) => !isShipStack(s)),
  };
}

function capacityLeft(ship: ViewStack, config: LegalContext['config']): number {
  const cap = (ship.units.transport ?? 0) * (config.units.transport.cargoSupply ?? 0);
  return cap - unitSupply((ship.cargo ?? {}) as UnitCounts, config);
}

const loadProvider: LegalProvider = (ctx) => {
  const { view, selection, config } = ctx;
  if (selection?.kind !== 'stack') return [];
  const land = view.stacks[selection.id];
  if (!land || land.owner !== view.me || isShipStack(land)) return [];
  const out: LegalAction[] = [];
  for (const ship of Object.values(view.stacks)) {
    if (ship.owner !== view.me || (ship.units.transport ?? 0) === 0) continue;
    const near =
      ship.vertex === land.vertex ||
      (neighbourVertices(land.vertex).includes(ship.vertex) &&
        edgeTouchesSea(view, land.vertex, ship.vertex));
    if (!near) continue;
    const free = capacityLeft(ship, config);
    const need = unitSupply(land.units, config);
    const problem =
      problemOf(ctx) ??
      ((land.mpLeft ?? 0) <= 0
        ? 'These units have no movement points left.'
        : need > free
          ? `The transport has room for ${free} more supply.`
          : undefined);
    out.push(act({ type: 'load', stackId: land.id, shipId: ship.id }, 'Board transport', problem));
  }
  return out;
};

const unloadProvider: LegalProvider = (ctx) => {
  const { view, selection, config } = ctx;
  if (selection?.kind !== 'stack') return [];
  const ship = view.stacks[selection.id];
  if (!ship || ship.owner !== view.me || unitTotal((ship.cargo ?? {}) as UnitCounts) === 0)
    return [];
  const out: LegalAction[] = [];
  for (const target of neighbourVertices(ship.vertex)) {
    if (landCount(view, target) === 0) continue;
    const there = foreignAt(view, target);
    if (there.ships) continue;
    const assault = there.structure !== undefined || there.land;
    const problem =
      problemOf(ctx) ??
      ((ship.mpLeft ?? 0) < config.ships.unloadCost
        ? 'The ship has no movement points left.'
        : undefined);
    out.push(
      act(
        { type: 'unload', shipId: ship.id, vertex: target },
        assault ? 'Land and attack here' : 'Unload here',
        problem,
      ),
    );
  }
  return out;
};

const colonizeProvider: LegalProvider = (ctx) => {
  const { view, selection, config } = ctx;
  if (selection?.kind !== 'stack') return [];
  const ship = view.stacks[selection.id];
  if (!ship || ship.owner !== view.me || (ship.units.transport ?? 0) === 0) return [];
  const land = landCount(view, ship.vertex);
  if (land < 1 || land > 2 || view.structures[ship.vertex]) return [];
  const crowded =
    view.ghosts[ship.vertex] !== undefined ||
    neighbourVertices(ship.vertex).some(
      (n) =>
        view.structures[n] !== undefined ||
        (STRUCTURE_KINDS as readonly string[]).includes(view.ghosts[n]?.kind ?? ''),
    );
  if (crowded) return [];
  return [
    act(
      { type: 'colonize', transportId: ship.id },
      'Found colony',
      problemOf(ctx, config.costs.settlement),
    ),
  ];
};

const routeProvider: LegalProvider = (ctx) => {
  const { view, selection } = ctx;
  if (selection?.kind !== 'stack') return [];
  const ship = view.stacks[selection.id];
  if (!ship || ship.owner !== view.me || (ship.units.tradeShip ?? 0) === 0) return [];
  const ports = Object.entries(view.structures)
    .filter(([, s]) => s.owner === view.me && s.port)
    .map(([v]) => v)
    .sort();
  const out: LegalAction[] = [];
  for (const here of ports) {
    if (!neighbourVertices(ship.vertex).includes(here) || !edgeTouchesSea(view, ship.vertex, here))
      continue;
    ports.forEach((other, i) => {
      if (other === here) return;
      out.push(
        act(
          { type: 'route:assign', shipId: ship.id, portA: here, portB: other },
          `Trade route to port ${i + 1}`,
          problemOf(ctx),
        ),
      );
    });
  }
  return out;
};

registerLegalProvider('ship-load', loadProvider);
registerLegalProvider('ship-unload', unloadProvider);
registerLegalProvider('ship-colonize', colonizeProvider);
registerLegalProvider('ship-route', routeProvider);
