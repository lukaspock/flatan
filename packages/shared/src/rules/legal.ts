// legalActions(view, selection): which commands the UI should offer for the current selection.
// Pure and client-safe: it only reads the PlayerView (what the player knows) and balance.json.
// The server still re-validates everything, so these answers are "probably legal": where the view
// is silent (unexplored hexes, hidden enemies) the helpers are optimistic.
//
// Extension point: every feature is a LegalProvider, a function (ctx) => LegalAction[]. The
// built-in providers are registered at the bottom; other agents (ships, castles, trade routes...)
// call `registerLegalProvider('name', fn)` from their own module instead of editing this file.
import { balance, type BalanceConfig } from '../config';
import { bagGet } from '../bag';
import { hasShips } from './units/stacks';
import {
  edgeBetween,
  edgesOfVertex,
  hexesOfEdge,
  hexesOfVertex,
  neighbourVertices,
  verticesOfEdge,
} from '../coords';
import type { Command } from '../protocol';
import { isCityOrAbove } from '../structures';
import {
  ARCHETYPES,
  RESOURCES,
  SHIP_UNITS,
  STRUCTURE_KINDS,
  type StructureKind,
  type Bag,
  type EdgeId,
  type UnitType,
  type VertexId,
} from '../types';
import type { PlayerView, ViewStack } from '../view';

export type Selection = { kind: 'vertex' | 'edge' | 'hex' | 'stack'; id: string } | null;

export interface LegalAction {
  command: Command;
  label: string;
  enabled: boolean;
  /** Plain-language reason shown in a tooltip when `enabled` is false. */
  reason?: string;
}

/** What a provider gets to look at. */
export interface LegalContext {
  view: PlayerView;
  selection: Selection;
  config: BalanceConfig;
  /** True when the viewer is the active player (setup or normal turn). */
  myTurn: boolean;
}

export type LegalProvider = (ctx: LegalContext) => LegalAction[];

const providers = new Map<string, LegalProvider>();

/** Add (or replace) a provider. Providers must be pure. */
export function registerLegalProvider(name: string, provider: LegalProvider): void {
  providers.set(name, provider);
}

export function legalActions(
  view: PlayerView,
  selection: Selection,
  config: BalanceConfig = balance,
): LegalAction[] {
  const ctx: LegalContext = {
    view,
    selection,
    config,
    myTurn: view.turn.activePlayer === view.me,
  };
  if (view.winner) return [];
  return [...providers.values()].flatMap((p) => p(ctx));
}

// ---------- shared helpers ----------

function action(command: Command, label: string, problem?: string): LegalAction {
  return problem === undefined
    ? { command, label, enabled: true }
    : { command, label, enabled: false, reason: problem };
}

/** Plain-language list of what is missing, e.g. "You need 1 more brick and 2 more ore." */
export function missingText(hand: Bag, cost: Bag): string | undefined {
  const parts = RESOURCES.filter((r) => bagGet(cost, r) > bagGet(hand, r)).map(
    (r) => `${bagGet(cost, r) - bagGet(hand, r)} more ${r}`,
  );
  return parts.length === 0 ? undefined : `You need ${parts.join(' and ')}.`;
}

/** Why a normal (main phase) action cannot be done right now; undefined when it can. */
function mainPhaseProblem(ctx: LegalContext, cost?: Bag): string | undefined {
  const { view, myTurn } = ctx;
  if (!myTurn) return 'It is not your turn.';
  if (view.turn.phase === 'roll') return 'Roll the dice first.';
  if (view.turn.phase !== 'main') return 'You cannot do this right now.';
  return cost ? missingText(view.hand, cost) : undefined;
}

function terrainOf(view: PlayerView, hex: string) {
  return view.explored[hex]?.terrain;
}

/** Known land hexes of a vertex/edge id. */
function touchesLand(view: PlayerView, hexes: string[]): boolean {
  return hexes.some((h) => {
    const t = terrainOf(view, h);
    return t !== undefined && t !== 'sea';
  });
}
function touchesSea(view: PlayerView, hexes: string[]): boolean {
  return hexes.some((h) => terrainOf(view, h) === 'sea');
}

/** Structures the player knows about: live ones plus ghosts of settlements/cities. */
function knownStructureAt(view: PlayerView, vertex: VertexId): boolean {
  if (view.structures[vertex]) return true;
  const g = view.ghosts[vertex];
  return g !== undefined && (STRUCTURE_KINDS as readonly string[]).includes(g.kind);
}

/** Distance rule: no known structure on a neighbouring vertex. */
function breaksDistanceRule(view: PlayerView, vertex: VertexId): boolean {
  return neighbourVertices(vertex).some((n) => knownStructureAt(view, n));
}

function ownRoadAt(view: PlayerView, vertex: VertexId): boolean {
  return edgesOfVertex(vertex).some((e) => view.roads[e]?.owner === view.me);
}

/** One of my ships lies here (a settlement can be founded where it landed). */
function ownShipAt(view: PlayerView, vertex: VertexId): boolean {
  return Object.values(view.stacks).some(
    (s) => s.owner === view.me && s.vertex === vertex && hasShips(s.units),
  );
}

function foreignOccupant(view: PlayerView, vertex: VertexId): boolean {
  const s = view.structures[vertex];
  if (s && s.owner !== view.me) return true;
  return Object.values(view.stacks).some((st) => st.vertex === vertex && st.owner !== view.me);
}

// ---------- setup ----------

const setupProvider: LegalProvider = (ctx) => {
  const { view, selection } = ctx;
  if (view.turn.phase !== 'setup' || !view.setup || !selection) return [];
  const mine = view.setup.activePlayer === view.me;
  const problemTurn = mine ? undefined : 'It is not your turn.';

  if (selection.kind === 'vertex' && view.setup.sub === 'settlement') {
    const hexes = hexesOfVertex(selection.id);
    if (!touchesLand(view, hexes) || knownStructureAt(view, selection.id)) return [];
    if (breaksDistanceRule(view, selection.id)) return [];
    return [action({ type: 'setup:place', vertex: selection.id }, 'Place settlement', problemTurn)];
  }
  if (selection.kind === 'edge' && view.setup.sub === 'road' && view.setup.lastVertex) {
    if (!edgesOfVertex(view.setup.lastVertex).includes(selection.id)) return [];
    if (!touchesLand(view, hexesOfEdge(selection.id)) || view.roads[selection.id]) return [];
    return [action({ type: 'setup:place', edge: selection.id }, 'Place road', problemTurn)];
  }
  return [];
};

// ---------- turn flow (no selection) ----------

const turnProvider: LegalProvider = ({ view, selection, myTurn }) => {
  if (selection !== null || view.turn.phase === 'setup') return [];
  const out: LegalAction[] = [];
  if (view.turn.phase === 'roll') {
    out.push(
      action({ type: 'turn:roll' }, 'Roll dice', myTurn ? undefined : 'It is not your turn.'),
    );
  }
  if (view.turn.phase === 'main') {
    out.push(action({ type: 'turn:end' }, 'End turn', myTurn ? undefined : 'It is not your turn.'));
  }
  return out;
};

// ---------- building and upgrades ----------

const buildProvider: LegalProvider = (ctx) => {
  const { view, selection, config } = ctx;
  if (!selection || view.turn.phase === 'setup') return [];
  const out: LegalAction[] = [];

  if (selection.kind === 'edge') {
    const edge: EdgeId = selection.id;
    if (view.roads[edge] || !touchesLand(view, hexesOfEdge(edge))) return [];
    const connected = verticesOfEdge(edge).some((v) => {
      const s = view.structures[v];
      if (s?.owner === view.me) return true;
      if (foreignOccupant(view, v)) return false;
      return ownRoadAt(view, v);
    });
    if (!connected) return [];
    out.push(
      action({ type: 'build:road', edge }, 'Build road', mainPhaseProblem(ctx, config.costs.road)),
    );
  }

  if (selection.kind === 'vertex') {
    const vertex: VertexId = selection.id;
    const s = view.structures[vertex];
    const hexes = hexesOfVertex(vertex);
    if (!s) {
      if (touchesLand(view, hexes) && !knownStructureAt(view, vertex)) {
        if (
          !breaksDistanceRule(view, vertex) &&
          (ownRoadAt(view, vertex) || ownShipAt(view, vertex))
        ) {
          out.push(
            action(
              { type: 'build:settlement', vertex },
              'Build settlement',
              mainPhaseProblem(ctx, config.costs.settlement),
            ),
          );
        }
      }
    } else if (s.owner === view.me) {
      if (s.kind === 'settlement') {
        for (const archetype of ARCHETYPES) {
          const problem =
            archetype === 'port' && !touchesSea(view, hexes)
              ? 'Ports can only be built on the coast.'
              : mainPhaseProblem(ctx, config.costs.village);
          out.push(
            action(
              { type: 'upgrade:village', vertex, archetype },
              `Village: ${archetype}`,
              problem,
            ),
          );
        }
      } else if (s.kind === 'village') {
        out.push(
          action(
            { type: 'upgrade:city', vertex },
            'Upgrade to city',
            mainPhaseProblem(ctx, config.costs.city),
          ),
        );
      } else if (s.kind === 'city') {
        const hasCapital = Object.values(view.structures).some(
          (o) => o.owner === view.me && o.kind === 'capital',
        );
        out.push(
          action(
            { type: 'upgrade:capital', vertex },
            'Upgrade to capital',
            hasCapital
              ? 'You can only have one capital.'
              : mainPhaseProblem(ctx, config.costs.capital),
          ),
        );
      }
    }
  }
  return out;
};

// ---------- recruiting ----------

const LAND_BASIC: UnitType[] = ['scout', 'infantry', 'archer'];

/** Which unit types an own structure can recruit (Plan 8.6). Berth and cap checks stay server-side. */
export function recruitableUnits(s: { kind: StructureKind; port: boolean }): UnitType[] {
  const big = isCityOrAbove(s.kind);
  const out: UnitType[] = big ? [...LAND_BASIC, 'cavalry', 'siege'] : [...LAND_BASIC];
  if (s.port) {
    out.push('scoutShip', 'tradeShip', 'transport', 'frigate');
    if (big) out.push('galleon');
  }
  return out;
}

const recruitProvider: LegalProvider = (ctx) => {
  const { view, selection, config } = ctx;
  if (selection?.kind !== 'vertex' || view.turn.phase === 'setup') return [];
  const s = view.structures[selection.id];
  if (!s || s.owner !== view.me) return [];
  return recruitableUnits(s).map((unit) =>
    action(
      { type: 'recruit', vertex: selection.id, unit, count: 1 },
      `Recruit ${unit}`,
      mainPhaseProblem(ctx, config.costs[unit]),
    ),
  );
};

// ---------- robber ----------

const robberProvider: LegalProvider = (ctx) => {
  const { view, selection } = ctx;
  if (selection?.kind !== 'hex' || view.turn.phase !== 'robber') return [];
  const t = terrainOf(view, selection.id);
  if (t === undefined || t === 'sea' || view.robber === selection.id) return [];
  const problem = ctx.myTurn ? undefined : 'It is not your turn.';
  const victims = new Set<string>();
  for (const [vertex, s] of Object.entries(view.structures)) {
    if (s.owner !== view.me && hexesOfVertex(vertex).includes(selection.id)) victims.add(s.owner);
  }
  if (victims.size === 0) {
    return [action({ type: 'robber:move', hex: selection.id }, 'Move robber here', problem)];
  }
  return [...victims].map((victim) => {
    const name = view.players.find((p) => p.id === victim)?.name ?? 'player';
    return action(
      { type: 'robber:move', hex: selection.id, victim },
      `Move robber, steal from ${name}`,
      problem,
    );
  });
};

// ---------- stacks: move, attack, pillage ----------

function isShipStack(stack: ViewStack): boolean {
  return SHIP_UNITS.some((u) => (stack.units[u] ?? 0) > 0);
}

/** Can this kind of stack cross the edge? Unexplored hexes count as possible (optimistic). */
function edgePassable(view: PlayerView, edge: EdgeId, ship: boolean): boolean {
  return hexesOfEdge(edge).some((h) => {
    const t = terrainOf(view, h);
    return t === undefined || (ship ? t === 'sea' : t !== 'sea');
  });
}

function stepCost(view: PlayerView, edge: EdgeId, ship: boolean): number {
  return !ship && view.roads[edge]?.owner === view.me ? 0.5 : 1;
}

/** Cheapest reachable vertices within `mp`, with the path to each (Dijkstra on a tiny graph). */
export function reachableVertices(
  view: PlayerView,
  stack: ViewStack,
  mp: number,
): Map<VertexId, { cost: number; path: VertexId[] }> {
  const ship = isShipStack(stack);
  const best = new Map<VertexId, { cost: number; path: VertexId[] }>([
    [stack.vertex, { cost: 0, path: [] }],
  ]);
  const open: VertexId[] = [stack.vertex];
  while (open.length > 0) {
    open.sort((a, b) => (best.get(a)?.cost ?? 0) - (best.get(b)?.cost ?? 0));
    const here = open.shift() as VertexId;
    const cur = best.get(here) as { cost: number; path: VertexId[] };
    for (const next of neighbourVertices(here)) {
      if (foreignOccupant(view, next)) continue; // entering needs an attack, not a move
      const edge = edgeBetween(here, next);
      if (!edge || !edgePassable(view, edge, ship)) continue;
      const cost = cur.cost + stepCost(view, edge, ship);
      if (cost > mp) continue;
      const known = best.get(next);
      if (known && known.cost <= cost) continue;
      best.set(next, { cost, path: [...cur.path, next] });
      if (!open.includes(next)) open.push(next);
    }
  }
  best.delete(stack.vertex);
  return best;
}

const stackProvider: LegalProvider = (ctx) => {
  const { view, selection, config } = ctx;
  if (selection?.kind !== 'stack') return [];
  const stack = view.stacks[selection.id];
  if (!stack || stack.owner !== view.me) return [];
  const ship = isShipStack(stack);
  const mp = stack.mpLeft ?? 0;
  const turnProblem = mainPhaseProblem(ctx);
  const out: LegalAction[] = [];

  for (const { cost, path } of reachableVertices(view, stack, mp).values()) {
    out.push(
      action({ type: 'move', stackId: stack.id, path }, `Move here (${cost} MP)`, turnProblem),
    );
  }

  const canAttack = (Object.entries(stack.units) as Array<[UnitType, number]>).some(
    ([u, n]) => n > 0 && config.units[u].atk > 0,
  );
  const attackProblem =
    turnProblem ??
    (mp <= 0 ? 'No movement points left.' : canAttack ? undefined : 'These units cannot attack.');
  for (const next of neighbourVertices(stack.vertex)) {
    const edge = edgeBetween(stack.vertex, next);
    if (!edge || !edgePassable(view, edge, ship) || !foreignOccupant(view, next)) continue;
    out.push(
      action({ type: 'attack', stackId: stack.id, targetVertex: next }, 'Attack', attackProblem),
    );
  }

  if (!ship) {
    for (const edge of edgesOfVertex(stack.vertex)) {
      const road = view.roads[edge];
      if (road && road.owner !== view.me) {
        out.push(
          action(
            { type: 'pillage', stackId: stack.id, edge },
            'Pillage road',
            turnProblem ?? (mp <= 0 ? 'No movement points left.' : undefined),
          ),
        );
      }
    }
  }
  return out;
};

registerLegalProvider('setup', setupProvider);
registerLegalProvider('turn', turnProvider);
registerLegalProvider('build', buildProvider);
registerLegalProvider('recruit', recruitProvider);
registerLegalProvider('robber', robberProvider);
registerLegalProvider('stack', stackProvider);
