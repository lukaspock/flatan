// Helpers for the land-warfare tests (not used by the game itself).
import { edgeBetween, neighbourVertices } from '../../coords';
import { smallGameLayout } from '../../testing/fixtures';
import type { GameState, PlayerId, UnitCounts, VertexId } from '../../types';
import { isLandEdge } from '../boardQueries';
import { cloneState } from '../guards';
import { movementPointsOf } from './stacks';

/** Add (or replace) a stack. Default movement points = full pace of the units. */
export function putStack(
  state: GameState,
  id: string,
  owner: PlayerId,
  vertex: VertexId,
  units: UnitCounts,
  mpLeft?: number,
): GameState {
  const next = cloneState(state);
  next.stacks[id] = {
    id,
    owner,
    vertex,
    units,
    mpLeft: mpLeft ?? movementPointsOf(units),
    lastActedTurn: -1,
  };
  return next;
}

/** Land neighbours of a vertex (edge touches land), sorted. */
export function landNeighbours(state: GameState, v: VertexId): VertexId[] {
  return neighbourVertices(v)
    .filter((n) => {
      const e = edgeBetween(v, n);
      return e !== undefined && isLandEdge(state, e);
    })
    .sort();
}

/** A walk of `n` land steps from `start` that never revisits a vertex or touches `avoid`. */
export function landWalk(
  state: GameState,
  start: VertexId,
  n: number,
  avoid: ReadonlySet<VertexId> = new Set(),
): VertexId[] {
  const path: VertexId[] = [];
  const seen = new Set<VertexId>([start, ...avoid]);
  let here = start;
  for (let i = 0; i < n; i++) {
    const next = landNeighbours(state, here).find((v) => !seen.has(v));
    if (!next) throw new Error('testHelpers: no land walk of that length');
    path.push(next);
    seen.add(next);
    here = next;
  }
  return path;
}

/** The standard two-player layout: p1's first settlement A, its road to inner vertex X, and a far vertex Y behind X. */
export function arena(state: GameState): { A: VertexId; X: VertexId; Y: VertexId } {
  const layout = smallGameLayout(2)[0];
  if (!layout) throw new Error('no layout');
  const A = layout.settlementA;
  const X = layout.innerA;
  const Y = landNeighbours(state, X).find((v) => v !== A && v !== layout.settlementB);
  if (!Y) throw new Error('no Y');
  return { A, X, Y };
}
