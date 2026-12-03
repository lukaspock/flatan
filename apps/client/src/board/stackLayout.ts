// Where the stack markers of ONE vertex are drawn. Pure, so it can be unit tested.
// A marker is ~27 px wide plus a count badge and a row of small chips below, so neighbours are
// kept 42 px apart (they never overlap at any zoom) and wrap after three per row.
import type { Point } from '@catan/shared';

export const STACK_SPACING_X = 42;
export const STACK_SPACING_Y = 50;
export const STACKS_PER_ROW = 3;
/** Markers on a building are pushed up and to the right so they do not hide it. */
export const STRUCTURE_OFFSET: Point = { x: 27, y: -17 };

/** Anchor (centre of the main badge) of every marker at a vertex, in draw order. */
export function stackAnchors(base: Point, count: number, onStructure: boolean): Point[] {
  const out: Point[] = [];
  for (let i = 0; i < count; i++) {
    const row = Math.floor(i / STACKS_PER_ROW);
    const col = i % STACKS_PER_ROW;
    const inRow = Math.min(STACKS_PER_ROW, count - row * STACKS_PER_ROW);
    const dx = onStructure ? col * STACK_SPACING_X : (col - (inRow - 1) / 2) * STACK_SPACING_X;
    const dy = row * STACK_SPACING_Y;
    out.push({
      x: base.x + (onStructure ? STRUCTURE_OFFSET.x : 0) + dx,
      y: base.y + (onStructure ? STRUCTURE_OFFSET.y : 0) + dy,
    });
  }
  return out;
}
