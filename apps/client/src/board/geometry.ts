// Pure board geometry: ids -> world pixels, nearest-target lookups, bounds.
// Everything is derived from ids through @catan/shared coords (the server never sends geometry).
import {
  edgeToPixel,
  hexCorners,
  hexEdges,
  hexToPixel,
  hexesOfEdge,
  hexesOfVertex,
  parseHexId,
  pixelToHex,
  verticesOfEdge,
  vertexToPixel,
} from '@catan/shared';
import type { EdgeId, HexCoord, HexId, Point, VertexId } from '@catan/shared';

/** World size of one hex (corner radius). All art is drawn for this size. */
export const HEX_SIZE = 48;
const SQRT3 = Math.sqrt(3);

export interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface Segment {
  a: Point;
  b: Point;
  mid: Point;
  /** Angle of a -> b in radians. */
  angle: number;
  length: number;
}

const hexCache = new Map<HexId, Point>();
const vertexCache = new Map<VertexId, Point>();
const edgeCache = new Map<EdgeId, Segment>();

export function hexPos(id: HexId): Point {
  let p = hexCache.get(id);
  if (!p) {
    p = hexToPixel(parseHexId(id), HEX_SIZE);
    hexCache.set(id, p);
  }
  return p;
}

export function vertexPos(id: VertexId): Point {
  let p = vertexCache.get(id);
  if (!p) {
    p = vertexToPixel(id, HEX_SIZE);
    vertexCache.set(id, p);
  }
  return p;
}

export function edgeSegment(id: EdgeId): Segment {
  let s = edgeCache.get(id);
  if (!s) {
    const [v1, v2] = verticesOfEdge(id);
    const a = vertexPos(v1);
    const b = vertexPos(v2);
    s = {
      a,
      b,
      mid: edgeToPixel(id, HEX_SIZE),
      angle: Math.atan2(b.y - a.y, b.x - a.x),
      length: Math.hypot(b.x - a.x, b.y - a.y),
    };
    edgeCache.set(id, s);
  }
  return s;
}

/** Center of a hex, vertex or edge id (told apart by the number of "|" separators). */
export function anyPos(id: string): Point {
  const parts = id.split('|').length;
  if (parts === 3) return vertexPos(id);
  if (parts === 2) return edgeSegment(id).mid;
  return hexPos(id);
}

// ---------- bounds ----------

/** World rectangle that contains a hex map of the given radius (plus one hex of margin). */
export function mapBounds(radius: number): Rect {
  const halfW = SQRT3 * (radius + 1) * HEX_SIZE;
  const halfH = (1.5 * radius + 2) * HEX_SIZE;
  return { x0: -halfW, y0: -halfH, x1: halfW, y1: halfH };
}

export function hexDistanceFromOrigin(id: HexId): number {
  const { q, r } = parseHexId(id);
  return (Math.abs(q) + Math.abs(r) + Math.abs(q + r)) / 2;
}

export function rectCenter(r: Rect): Point {
  return { x: (r.x0 + r.x1) / 2, y: (r.y0 + r.y1) / 2 };
}

// ---------- nearest-target lookups ----------

export function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function distanceToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

export function hexAt(p: Point): HexCoord {
  return pixelToHex(p, HEX_SIZE);
}

/** Nearest vertex (a corner of the hex that contains the point) and its distance. */
export function nearestVertex(p: Point): { id: VertexId; dist: number } {
  let best = { id: '', dist: Infinity };
  for (const v of hexCorners(hexAt(p))) {
    const d = distance(p, vertexPos(v));
    if (d < best.dist) best = { id: v, dist: d };
  }
  return best;
}

/** Nearest edge (one of the 6 edges of the hex that contains the point) and distance to its segment. */
export function nearestEdge(p: Point): { id: EdgeId; dist: number } {
  let best = { id: '', dist: Infinity };
  for (const e of hexEdges(hexAt(p))) {
    const s = edgeSegment(e);
    const d = distanceToSegment(p, s.a, s.b);
    if (d < best.dist) best = { id: e, dist: d };
  }
  return best;
}

/** All hex ids that touch a vertex or edge id. */
export function hexIdsOf(id: string): string[] {
  const parts = id.split('|').length;
  return parts === 3 ? hexesOfVertex(id) : parts === 2 ? hexesOfEdge(id) : [id];
}
