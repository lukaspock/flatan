// Legal-action providers for land warfare (client-safe: they only read the PlayerView).
//   'recruit'      replaces the basic provider of legal.ts: same actions, plus supply-cap checks
//                  and a clear message when a unit needs a city.
//   'unit-split'   "split off one unit" moves to neighbouring vertices of a mixed or larger stack.
// Registered when rules/index.ts imports this file.
import { edgeBetween, neighbourVertices } from '../../coords';
import { LAND_UNITS, type UnitType, type VertexId } from '../../types';
import type { PlayerView } from '../../view';
import {
  missingText,
  recruitableUnits,
  registerLegalProvider,
  type LegalAction,
  type LegalContext,
  type LegalProvider,
} from '../legal';
import { stackSupply, structureSupply, unitEntries, unitName, unitTotal } from './stacks';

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

function supplyOf(view: PlayerView, config: LegalContext['config']): { used: number; cap: number } {
  let cap = 0;
  for (const s of Object.values(view.structures)) {
    if (s.owner === view.me) cap += structureSupply(s, config);
  }
  let used = 0;
  for (const st of Object.values(view.stacks)) {
    if (st.owner === view.me) used += stackSupply(st, config);
  }
  return { used, cap };
}

const recruitProvider: LegalProvider = (ctx) => {
  const { view, selection, config } = ctx;
  if (selection?.kind !== 'vertex' || view.turn.phase === 'setup') return [];
  const s = view.structures[selection.id];
  if (!s || s.owner !== view.me) return [];
  const { used, cap } = supplyOf(view, config);
  return recruitableUnits(s).map((unit) => {
    const isLand = (LAND_UNITS as readonly UnitType[]).includes(unit);
    let problem = problemOf(ctx, config.costs[unit]);
    if (problem === undefined && isLand) {
      const need = config.units[unit].supply ?? 0;
      if (used + need > cap) {
        problem = `Not enough supply (${used} of ${cap} used). Build a city or castle for more.`;
      }
    }
    return act(
      { type: 'recruit', vertex: selection.id, unit, count: 1 },
      `Recruit ${unit}`,
      problem,
    );
  });
};

const splitProvider: LegalProvider = (ctx) => {
  const { view, selection } = ctx;
  if (selection?.kind !== 'stack') return [];
  const stack = view.stacks[selection.id];
  if (!stack || stack.owner !== view.me) return [];
  const entries = unitEntries(stack.units);
  if (entries.some(([t]) => !(LAND_UNITS as readonly UnitType[]).includes(t))) return [];
  if (unitTotal(stack.units) < 2) return [];
  const mp = stack.mpLeft ?? 0;
  const out: LegalAction[] = [];
  for (const [type] of entries) {
    for (const next of neighbourVertices(stack.vertex) as VertexId[]) {
      const edge = edgeBetween(stack.vertex, next);
      if (!edge) continue;
      const blocked =
        (view.structures[next] && view.structures[next]?.owner !== view.me) ||
        Object.values(view.stacks).some((st) => st.vertex === next && st.owner !== view.me);
      if (blocked) continue;
      const known = edge.split('|').map((h) => view.explored[h]?.terrain);
      if (known.every((t) => t === 'sea')) continue;
      const cost = view.roads[edge]?.owner === view.me ? 0.5 : 1;
      const problem = problemOf(ctx) ?? (mp < cost ? 'No movement points left.' : undefined);
      out.push(
        act(
          { type: 'move', stackId: stack.id, path: [next], split: { [type]: 1 } },
          `Split off 1 ${unitName(type)} (${cost} MP)`,
          problem,
        ),
      );
    }
  }
  return out;
};

registerLegalProvider('recruit', recruitProvider);
registerLegalProvider('unit-split', splitProvider);
