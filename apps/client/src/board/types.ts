// Public types of the board component.
import type { EdgeId, HexId, VertexId } from '@catan/shared';

export type SelectionKind = 'vertex' | 'edge' | 'hex' | 'stack';

/** What the player clicked / what is currently selected. */
export interface BoardSelection {
  kind: SelectionKind;
  id: string;
}

/** Legal targets to highlight (computed by the rules module, passed in by the Game screen). */
export interface BoardHints {
  vertices?: readonly VertexId[];
  edges?: readonly EdgeId[];
  hexes?: readonly HexId[];
  stacks?: readonly string[];
  /** Ordered vertex ids of a movement path preview (drawn as a dotted line). */
  path?: readonly VertexId[];
  /** Text drawn next to the end of `path`, e.g. "1.5 MP left". */
  pathLabel?: string;
  /** Enemy vertices the selected stack may attack (drawn red). */
  attackVertices?: readonly VertexId[];
  /** Enemy stacks the selected stack may attack (red ring). */
  attackStacks?: readonly string[];
  /** Enemy road edges that may be pillaged (red). */
  pillageEdges?: readonly EdgeId[];
  /** The attack target the player picked but has not confirmed yet (crosshair). */
  focusVertex?: VertexId;
}

/** Imperative handle (use with a ref). */
export interface BoardHandle {
  /** Smoothly centre the camera on a hex, vertex or edge id. */
  focusOn(id: string, options?: { zoom?: number; animate?: boolean; offsetY?: number }): void;
  /** Centre on the player's capital (first beacon, else best own structure). */
  focusCapital(options?: { animate?: boolean }): void;
  /** Zoom in (factor > 1) or out (< 1) around the screen centre. */
  zoomBy(factor: number): void;
  /** Fit everything explored into the viewport. */
  fitExplored(): void;
}
