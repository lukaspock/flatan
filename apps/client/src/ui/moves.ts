// Selection and command logic for armies and fleets. Pure: no React, no network, no stores.
//
//   planStack()          everything the selected own stack may do (moves, attacks, pillage, load...)
//   resolveStackClick()  what a click on the board means while a stack is selected
//   hintsForStack()      what the board should highlight for that selection
//
// The shared legalActions() providers are the source of truth for move / attack / pillage. Where
// a provider has nothing to say (load, unload and colonize arrive with the ship rules) this file
// offers the same actions itself, so the UI keeps working; the server re-validates everything.
import {
  LAND_UNITS,
  SHIP_UNITS,
  balance,
  edgeBetween,
  hexesOfVertex,
  legalActions,
  neighbourVertices,
  type BalanceConfig,
  type Command,
  type CommandOf,
  type EdgeId,
  type LegalAction,
  type PlayerView,
  type Selection,
  type UnitCounts,
  type UnitType,
  type VertexId,
  type ViewStack,
} from '@catan/shared';
import type { BoardHints } from '../board';
import { t } from './text';
import { translateServerText as tr } from '../i18n.serverText';

/** What the player is about to do with the selected stack (keyboard M / A, or a panel button). */
export type StackMode = 'move' | 'attack' | 'unload' | null;

export interface MovePlan {
  dest: VertexId;
  /** Vertices walked through, excluding the start. */
  path: VertexId[];
  /** Movement points the whole path costs. */
  cost: number;
  action: LegalAction;
}

export interface StackPlan {
  stack: ViewStack;
  ship: boolean;
  moves: Map<VertexId, MovePlan>;
  /** Attackable enemy vertices (a stack or a structure stands there). */
  attacks: Map<VertexId, LegalAction>;
  pillages: Map<EdgeId, LegalAction>;
  loads: LegalAction[];
  /** Adjacent land vertices a ship can unload onto. */
  unloads: Map<VertexId, LegalAction>;
  colonize?: LegalAction;
}

// ---------- small facts about stacks ----------

const countsOf = (units: UnitCounts | undefined): Array<[UnitType, number]> =>
  (Object.entries(units ?? {}) as Array<[UnitType, number]>).filter(([, n]) => n > 0);

export const unitTotal = (units: UnitCounts | undefined): number =>
  countsOf(units).reduce((a, [, n]) => a + n, 0);

export const isShipStack = (stack: ViewStack): boolean =>
  countsOf(stack.units).some(([u]) => (SHIP_UNITS as readonly UnitType[]).includes(u));

/** Supply a bunch of land units takes (cavalry and siege count double). */
export function supplyOf(units: UnitCounts | undefined, config: BalanceConfig = balance): number {
  return countsOf(units).reduce(
    (a, [u, n]) =>
      a + ((LAND_UNITS as readonly UnitType[]).includes(u) ? (config.units[u].supply ?? 0) * n : 0),
    0,
  );
}

/** How much land-unit supply the transports of a ship stack can still carry. */
export function cargoRoom(ship: ViewStack, config: BalanceConfig = balance): number {
  const capacity = (ship.units.transport ?? 0) * (config.units.transport.cargoSupply ?? 0);
  return capacity - supplyOf(ship.cargo, config);
}

export const ownStacks = (view: PlayerView): ViewStack[] =>
  Object.values(view.stacks).filter((s) => s.owner === view.me);

/** Movement points a path costs for this stack: 1 per step, 0.5 on own roads for land units. */
export function pathCost(view: PlayerView, stack: ViewStack, path: readonly VertexId[]): number {
  const ship = isShipStack(stack);
  let at = stack.vertex;
  let cost = 0;
  for (const next of path) {
    const edge = edgeBetween(at, next);
    cost += !ship && edge && view.roads[edge]?.owner === view.me ? 0.5 : 1;
    at = next;
  }
  return cost;
}

/** "1.5" not "1.50", "2" not "2.0". */
export const formatMp = (n: number): string => String(Math.round(n * 10) / 10);

function touchesLand(view: PlayerView, vertex: VertexId): boolean {
  return hexesOfVertex(vertex).some((h) => {
    const terrain = view.explored[h]?.terrain;
    return terrain !== undefined && terrain !== 'sea';
  });
}

function foreignAt(view: PlayerView, vertex: VertexId): boolean {
  const s = view.structures[vertex];
  if (s && s.owner !== view.me) return true;
  return Object.values(view.stacks).some((o) => o.vertex === vertex && o.owner !== view.me);
}

/** Why the player cannot act with a stack right now (shared by all of its actions). */
export function stackProblem(view: PlayerView, stack: ViewStack): string | undefined {
  if (view.turn.activePlayer !== view.me) return t('act.notYourTurn');
  if (view.turn.phase === 'roll') return t('act.rollFirst');
  if (view.turn.phase !== 'main') return t('stack.cannotNow');
  if ((stack.mpLeft ?? 0) <= 0) return t('stack.noMp');
  return undefined;
}

// ---------- planning ----------

function extraActions(view: PlayerView, stack: ViewStack, config: BalanceConfig) {
  const problem = stackProblem(view, stack);
  const loads: LegalAction[] = [];
  const unloads = new Map<VertexId, LegalAction>();
  let colonize: LegalAction | undefined;
  const act = (command: Command, label: string, why?: string): LegalAction =>
    why === undefined
      ? { command, label, enabled: true }
      : { command, label, enabled: false, reason: why };

  if (!isShipStack(stack)) {
    const nearby = new Set<VertexId>([stack.vertex, ...neighbourVertices(stack.vertex)]);
    const need = supplyOf(stack.units, config);
    for (const ship of ownStacks(view)) {
      if (!isShipStack(ship) || !nearby.has(ship.vertex) || !(ship.units.transport ?? 0)) continue;
      const room = cargoRoom(ship, config);
      const why = problem ?? (room < need ? t('stack.noRoom', { room, need }) : undefined);
      loads.push(act({ type: 'load', stackId: stack.id, shipId: ship.id }, t('stack.board'), why));
    }
  } else if (unitTotal(stack.cargo) > 0) {
    for (const next of neighbourVertices(stack.vertex)) {
      if (!touchesLand(view, next) || foreignAt(view, next)) continue;
      unloads.set(
        next,
        act({ type: 'unload', shipId: stack.id, vertex: next }, t('stack.unload'), problem),
      );
    }
  }
  if (isShipStack(stack) && (stack.units.transport ?? 0) > 0) {
    colonize = act(
      { type: 'colonize', transportId: stack.id },
      t('stack.colonize'),
      problem ?? (unitTotal(stack.cargo) > 0 ? undefined : t('stack.colonizeEmpty')),
    );
  }
  return { loads, unloads, colonize };
}

/** Everything the player may do with one of their stacks; null for anything else. */
export function planStack(
  view: PlayerView,
  stackId: string,
  config: BalanceConfig = balance,
): StackPlan | null {
  const stack = view.stacks[stackId];
  if (!stack || stack.owner !== view.me) return null;

  const plan: StackPlan = {
    stack,
    ship: isShipStack(stack),
    moves: new Map(),
    attacks: new Map(),
    pillages: new Map(),
    loads: [],
    unloads: new Map(),
  };
  const provided: LegalAction[] = legalActions(view, { kind: 'stack', id: stackId }, config);
  const types = new Set<string>();
  for (const action of provided) {
    types.add(action.command.type);
    const c = action.command;
    if (c.type === 'move') {
      // one-unit "split off" shortcuts of the rules agent would hide the real move: the split dialog covers them
      if (c.split) continue;
      const dest = c.path[c.path.length - 1];
      // deep fog is not offered as a target: nobody knows what is there (sea? land? the map edge?).
      // Go to the edge of what you know; the move reveals more and the points left carry on.
      if (dest && hexesOfVertex(dest).some((h) => view.explored[h] !== undefined)) {
        plan.moves.set(dest, { dest, path: c.path, cost: pathCost(view, stack, c.path), action });
      }
    } else if (c.type === 'attack') plan.attacks.set(c.targetVertex, action);
    else if (c.type === 'pillage') plan.pillages.set(c.edge, action);
    else if (c.type === 'load') plan.loads.push(action);
    else if (c.type === 'unload') plan.unloads.set(c.vertex, action);
    else if (c.type === 'colonize') plan.colonize = action;
  }
  const extra = extraActions(view, stack, config);
  if (!types.has('load')) plan.loads = extra.loads;
  if (!types.has('unload')) plan.unloads = extra.unloads;
  if (!types.has('colonize')) plan.colonize = extra.colonize;
  return plan;
}

// ---------- commands ----------

/** The part of a stack that moves, or undefined when the whole stack moves. */
export function splitOf(stack: ViewStack, chosen: UnitCounts | null): UnitCounts | undefined {
  if (!chosen) return undefined;
  const part: UnitCounts = {};
  for (const [u, n] of countsOf(stack.units)) {
    const take = Math.min(n, Math.max(0, chosen[u] ?? 0));
    if (take > 0) part[u] = take;
  }
  const whole = countsOf(stack.units).every(([u, n]) => part[u] === n);
  return whole ? undefined : part;
}

/** True when `chosen` would move nothing at all (every count is zero). */
export const isEmptySplit = (stack: ViewStack, chosen: UnitCounts | null): boolean =>
  chosen !== null && unitTotal(splitOf(stack, chosen) ?? stack.units) === 0;

export function moveCommand(
  plan: StackPlan,
  dest: VertexId,
  chosen: UnitCounts | null,
): CommandOf<'move'> | null {
  const move = plan.moves.get(dest);
  if (!move) return null;
  const split = splitOf(plan.stack, chosen);
  return { type: 'move', stackId: plan.stack.id, path: move.path, ...(split ? { split } : {}) };
}

/** Units of a stack that may be split off: the ships for a move, the cargo for an unload. */
export function splittableUnits(stack: ViewStack, mode: StackMode): UnitCounts {
  return mode === 'unload' ? { ...(stack.cargo ?? {}) } : { ...stack.units };
}

/** MP the stack has left after walking to `dest`, or null when `dest` is not reachable. */
export function mpAfter(plan: StackPlan, dest: VertexId): number | null {
  const move = plan.moves.get(dest);
  return move ? Math.max(0, (plan.stack.mpLeft ?? 0) - move.cost) : null;
}

// ---------- clicks ----------

export interface ClickContext {
  mode: StackMode;
  /** Attack target picked earlier and waiting for a second click. */
  target: VertexId | null;
  /** Units chosen in the split dialog (null = the whole stack). */
  moveUnits: UnitCounts | null;
}

export type ClickIntent =
  | { kind: 'select' }
  | { kind: 'command'; command: Command }
  | { kind: 'target'; vertex: VertexId }
  /** The click was meant for a stack action that is not possible right now. */
  | { kind: 'blocked'; reason: string };

/**
 * What a click means while one of my stacks is selected:
 *   reachable vertex -> move, red enemy (stack or building) -> pick as target, click it again to
 *   attack, red road -> pillage, anything else -> normal selection.
 */
export function resolveStackClick(
  view: PlayerView,
  current: Selection,
  clicked: NonNullable<Selection>,
  ctx: ClickContext,
  config: BalanceConfig = balance,
): ClickIntent {
  if (current?.kind !== 'stack') return { kind: 'select' };
  const plan = planStack(view, current.id, config);
  if (!plan || (clicked.kind === 'stack' && clicked.id === current.id)) return { kind: 'select' };

  const run = (action: LegalAction | undefined, command: Command): ClickIntent =>
    !action
      ? { kind: 'select' }
      : action.enabled
        ? { kind: 'command', command }
        : { kind: 'blocked', reason: action.reason ? tr(action.reason) : t('stack.cannotNow') };

  const attackAt = (vertex: VertexId): ClickIntent => {
    const action = plan.attacks.get(vertex);
    if (!action) return { kind: 'select' };
    if (ctx.target === vertex) return run(action, action.command);
    return { kind: 'target', vertex };
  };

  if (clicked.kind === 'edge') {
    const action = plan.pillages.get(clicked.id);
    return ctx.mode === 'move' ? { kind: 'select' } : run(action, action?.command as Command);
  }

  if (clicked.kind === 'stack') {
    const other = view.stacks[clicked.id];
    if (!other) return { kind: 'select' };
    if (other.owner !== view.me)
      return ctx.mode === 'move' ? { kind: 'select' } : attackAt(other.vertex);
    // clicking one of my other stacks selects it, unless I am in move mode and it is a destination
    return ctx.mode === 'move' && plan.moves.has(other.vertex)
      ? run(
          plan.moves.get(other.vertex)?.action,
          moveCommand(plan, other.vertex, ctx.moveUnits) as Command,
        )
      : { kind: 'select' };
  }

  if (clicked.kind === 'vertex') {
    const v = clicked.id;
    if (ctx.mode === 'unload' || (ctx.mode === null && !plan.moves.has(v) && plan.unloads.has(v))) {
      const action = plan.unloads.get(v);
      if (action && action.command.type === 'unload') {
        const units = splitOf({ ...plan.stack, units: plan.stack.cargo ?? {} }, ctx.moveUnits);
        return run(action, { ...action.command, ...(units ? { units } : {}) });
      }
    }
    if (ctx.mode !== 'move' && plan.attacks.has(v)) return attackAt(v);
    if (ctx.mode !== 'attack' && plan.moves.has(v)) {
      if (isEmptySplit(plan.stack, ctx.moveUnits))
        return { kind: 'blocked', reason: t('stack.splitEmpty') };
      return run(plan.moves.get(v)?.action, moveCommand(plan, v, ctx.moveUnits) as Command);
    }
  }
  return { kind: 'select' };
}

// ---------- board hints ----------

export interface HoverInfo {
  /** Path from the selected stack to the hovered destination, start included. */
  path: VertexId[];
  remaining: number;
}

export function hoverPath(plan: StackPlan, hover: Selection): HoverInfo | null {
  const move = hover?.kind === 'vertex' ? plan.moves.get(hover.id) : undefined;
  if (!move) return null;
  return {
    path: [plan.stack.vertex, ...move.path],
    remaining: Math.max(0, (plan.stack.mpLeft ?? 0) - move.cost),
  };
}

/** What the board should highlight while one of my stacks is selected. */
export function hintsForStack(
  view: PlayerView,
  plan: StackPlan,
  ctx: ClickContext,
  hover: Selection,
): BoardHints {
  const showMoves = ctx.mode !== 'attack' && ctx.mode !== 'unload';
  const showAttacks = ctx.mode !== 'move' && ctx.mode !== 'unload';
  const attackVertices = showAttacks ? [...plan.attacks.keys()] : [];
  const hints: BoardHints = {
    vertices: [
      ...(showMoves
        ? [...plan.moves.values()].filter((m) => m.action.enabled).map((m) => m.dest)
        : []),
      ...(ctx.mode === 'unload' || ctx.mode === null ? [...plan.unloads.keys()] : []),
    ],
    attackVertices,
    attackStacks: Object.values(view.stacks)
      .filter((s) => s.owner !== view.me && attackVertices.includes(s.vertex))
      .map((s) => s.id),
    pillageEdges: showAttacks ? [...plan.pillages.keys()] : [],
    ...(ctx.target && plan.attacks.has(ctx.target) ? { focusVertex: ctx.target } : {}),
  };
  const info = showMoves ? hoverPath(plan, hover) : null;
  if (info) {
    hints.path = info.path;
    hints.pathLabel = t('stack.mpLeftHint', { mp: formatMp(info.remaining) });
  }
  return hints;
}

/** Own ports for the trade route picker. */
export function ownPorts(view: PlayerView): VertexId[] {
  return Object.entries(view.structures)
    .filter(([, s]) => s.owner === view.me && s.port)
    .map(([v]) => v)
    .sort();
}

// ---------- keyboard ----------

export type AttackKeyStep =
  | { kind: 'none' }
  /** Switch attack mode on (or off again). */
  | { kind: 'mode' }
  /** Only one enemy is in reach: pick it as the target straight away. */
  | { kind: 'target'; vertex: VertexId }
  /** A target is already picked: attack it. */
  | { kind: 'command'; command: Command };

/**
 * What the A key does: with a picked target it attacks; with a single enemy in reach it picks
 * that enemy (press A again to attack); otherwise it toggles attack mode.
 */
export function attackKeyStep(
  view: PlayerView,
  selection: Selection,
  ctx: Pick<ClickContext, 'target'>,
  config: BalanceConfig = balance,
): AttackKeyStep {
  if (selection?.kind !== 'stack') return { kind: 'none' };
  const plan = planStack(view, selection.id, config);
  if (!plan || plan.attacks.size === 0) return { kind: 'none' };
  const picked = ctx.target ? plan.attacks.get(ctx.target) : undefined;
  if (picked)
    return picked.enabled ? { kind: 'command', command: picked.command } : { kind: 'none' };
  const only = plan.attacks.size === 1 ? [...plan.attacks.keys()][0] : undefined;
  return only ? { kind: 'target', vertex: only } : { kind: 'mode' };
}

/** What the M key does: toggle move mode when the selected own stack can go anywhere. */
export function canMoveStack(view: PlayerView, selection: Selection, config = balance): boolean {
  if (selection?.kind !== 'stack') return false;
  const plan = planStack(view, selection.id, config);
  return !!plan && [...plan.moves.values()].some((m) => m.action.enabled);
}
