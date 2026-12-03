// Hex / vertex / edge geometry (Plan section 5).
//
// Pointy-top axial coordinates (q, r). Ids are derived from coordinates, never from array
// positions, so client and server compute the same geometry and the server never has to send it:
//   hex id    "q,r"
//   vertex id the 3 hexes meeting at the corner (off-map hexes allowed), sorted, joined by "|"
//   edge id   the 2 hexes sharing the edge, sorted, joined by "|"
//
// Corner k of a hex sits at angle 60k-30 degrees (screen coordinates, y points down):
//   k=0 upper-right, 1 lower-right, 2 bottom, 3 lower-left, 4 upper-left, 5 top.
// Edge i joins corner i and corner i+1 and is shared with neighbour i (see DIRECTIONS).

import type { EdgeId, HexId, VertexId } from './types';

export interface HexCoord {
  q: number;
  r: number;
}
export interface Point {
  x: number;
  y: number;
}

/** Neighbour directions in the same order as the edges: neighbour i shares edge i. */
export const DIRECTIONS: readonly HexCoord[] = [
  { q: 1, r: 0 }, // edge 0: right
  { q: 0, r: 1 }, // edge 1: lower-right
  { q: -1, r: 1 }, // edge 2: lower-left
  { q: -1, r: 0 }, // edge 3: left
  { q: 0, r: -1 }, // edge 4: upper-left
  { q: 1, r: -1 }, // edge 5: upper-right
];

// ---------- ids ----------

export function hexId(h: HexCoord): HexId {
  return `${h.q},${h.r}`;
}

export function parseHexId(id: HexId): HexCoord {
  const [q, r] = id.split(',');
  const hex = { q: Number(q), r: Number(r) };
  if (q === undefined || r === undefined || !Number.isInteger(hex.q) || !Number.isInteger(hex.r)) {
    throw new Error(`Bad hex id: ${id}`);
  }
  return hex;
}

function sortedJoin(hexes: HexCoord[]): string {
  return hexes.map(hexId).sort().join('|');
}

/** Canonical vertex id from the three hexes touching the vertex (any order). */
export function vertexId(a: HexCoord, b: HexCoord, c: HexCoord): VertexId {
  return sortedJoin([a, b, c]);
}

/** Canonical edge id from the two hexes sharing the edge (any order). */
export function edgeId(a: HexCoord, b: HexCoord): EdgeId {
  return sortedJoin([a, b]);
}

/** The three hex ids of a vertex id. */
export function hexesOfVertex(v: VertexId): HexId[] {
  const parts = v.split('|');
  if (parts.length !== 3) throw new Error(`Bad vertex id: ${v}`);
  return parts;
}

/** The two hex ids of an edge id. */
export function hexesOfEdge(e: EdgeId): HexId[] {
  const parts = e.split('|');
  if (parts.length !== 2) throw new Error(`Bad edge id: ${e}`);
  return parts;
}

export function isVertexId(s: string): boolean {
  return s.split('|').length === 3;
}
export function isEdgeId(s: string): boolean {
  return s.split('|').length === 2;
}

// ---------- hex relations ----------

export function hexNeighbours(h: HexCoord): HexCoord[] {
  return DIRECTIONS.map((d) => ({ q: h.q + d.q, r: h.r + d.r }));
}

/** The 6 corner vertex ids of a hex, ordered k=0..5 (see header comment). */
export function hexCorners(h: HexCoord): VertexId[] {
  const n = hexNeighbours(h);
  return [0, 1, 2, 3, 4, 5].map((k) => vertexId(h, n[(k + 5) % 6] as HexCoord, n[k] as HexCoord));
}

/** The 6 edge ids of a hex; edge i joins corner i and corner i+1. */
export function hexEdges(h: HexCoord): EdgeId[] {
  return hexNeighbours(h).map((n) => edgeId(h, n));
}

export function verticesOfHex(id: HexId): VertexId[] {
  return hexCorners(parseHexId(id));
}

export function edgesOfHex(id: HexId): EdgeId[] {
  return hexEdges(parseHexId(id));
}

/** The two vertex ids at the ends of an edge. */
export function verticesOfEdge(e: EdgeId): [VertexId, VertexId] {
  const [aId, bId] = hexesOfEdge(e);
  const a = parseHexId(aId as string);
  const b = parseHexId(bId as string);
  const i = hexNeighbours(a).findIndex((n) => n.q === b.q && n.r === b.r);
  if (i < 0) throw new Error(`Hexes of edge are not adjacent: ${e}`);
  const corners = hexCorners(a);
  return [corners[i] as VertexId, corners[(i + 1) % 6] as VertexId];
}

/** The 3 edges that meet at a vertex. */
export function edgesOfVertex(v: VertexId): EdgeId[] {
  const [a, b, c] = hexesOfVertex(v).map(parseHexId) as [HexCoord, HexCoord, HexCoord];
  return [edgeId(a, b), edgeId(b, c), edgeId(c, a)];
}

/** The 3 vertices one step away (the other end of each edge). */
export function neighbourVertices(v: VertexId): VertexId[] {
  return edgesOfVertex(v).map((e) => {
    const [x, y] = verticesOfEdge(e);
    return x === v ? y : x;
  });
}

/** Edge between two adjacent vertices, or undefined if they are not neighbours. */
export function edgeBetween(v1: VertexId, v2: VertexId): EdgeId | undefined {
  return edgesOfVertex(v1).find((e) => verticesOfEdge(e).includes(v2));
}

// ---------- distances ----------

export function hexDistance(a: HexCoord, b: HexCoord): number {
  const dq = a.q - b.q;
  const dr = a.r - b.r;
  return (Math.abs(dq) + Math.abs(dr) + Math.abs(dq + dr)) / 2;
}

/** All hexes with distance <= n from the centre (n=0 gives just the centre). */
export function hexesWithin(center: HexCoord, n: number): HexCoord[] {
  const out: HexCoord[] = [];
  for (let dq = -n; dq <= n; dq++) {
    for (let dr = Math.max(-n, -dq - n); dr <= Math.min(n, -dq + n); dr++) {
      out.push({ q: center.q + dq, r: center.r + dr });
    }
  }
  return out;
}

// ---------- pixels ----------

const SQRT3 = Math.sqrt(3);

export function hexToPixel(h: HexCoord, size: number): Point {
  return { x: SQRT3 * (h.q + h.r / 2) * size, y: 1.5 * h.r * size };
}

/** Nearest hex to a pixel position (cube rounding). */
export function pixelToHex(p: Point, size: number): HexCoord {
  const qf = ((SQRT3 / 3) * p.x - (1 / 3) * p.y) / size;
  const rf = ((2 / 3) * p.y) / size;
  let q = Math.round(qf);
  let r = Math.round(rf);
  const s = Math.round(-qf - rf);
  const dq = Math.abs(q - qf);
  const dr = Math.abs(r - rf);
  const ds = Math.abs(s - (-qf - rf));
  if (dq > dr && dq > ds) q = -r - s;
  else if (dr > ds) r = -q - s;
  return { q: q + 0, r: r + 0 }; // "+ 0" turns -0 into 0
}

/** Corner pixel positions of a hex, same order as hexCorners. */
export function hexCornerPixels(h: HexCoord, size: number): Point[] {
  const c = hexToPixel(h, size);
  return [0, 1, 2, 3, 4, 5].map((k) => {
    const angle = ((60 * k - 30) * Math.PI) / 180;
    return { x: c.x + size * Math.cos(angle), y: c.y + size * Math.sin(angle) };
  });
}

/** A vertex is the centre of its three hexes. */
export function vertexToPixel(v: VertexId, size: number): Point {
  const pts = hexesOfVertex(v).map((id) => hexToPixel(parseHexId(id), size));
  return {
    x: pts.reduce((s, p) => s + p.x, 0) / 3,
    y: pts.reduce((s, p) => s + p.y, 0) / 3,
  };
}

/** Midpoint of the two hex centres = midpoint of the edge. */
export function edgeToPixel(e: EdgeId, size: number): Point {
  const pts = hexesOfEdge(e).map((id) => hexToPixel(parseHexId(id), size));
  return {
    x: ((pts[0] as Point).x + (pts[1] as Point).x) / 2,
    y: ((pts[0] as Point).y + (pts[1] as Point).y) / 2,
  };
}
