// Vector drawings of game pieces: roads, structures, unit glyphs, markers, robber.
// Each function draws into a Graphics in local coordinates (origin = the vertex / hex / edge anchor).
import { Container, Graphics, Text } from 'pixi.js';
import type { Segment } from './geometry';
import { TEXT_FONT, shade } from './palette';
import type { UnitType } from '@catan/shared';

const OUTLINE = 0x1d1a16;

// ---------- player markers (colour-blind safe) ----------

function regularPoly(n: number, r: number, rot = -Math.PI / 2): number[] {
  const pts: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = rot + (i * 2 * Math.PI) / n;
    pts.push(Math.cos(a) * r, Math.sin(a) * r);
  }
  return pts;
}

/** Shapes in the same order as the lobby swatches: circle, square, triangle, diamond, star, cross, pentagon, hexagon. */
export function drawMarker(
  g: Graphics,
  shape: number,
  x: number,
  y: number,
  r: number,
  fill: number,
): void {
  const at = (pts: number[]) => pts.map((v, i) => (i % 2 === 0 ? v + x : v + y));
  switch (shape % 8) {
    case 0:
      g.circle(x, y, r);
      break;
    case 1:
      g.roundRect(x - r * 0.85, y - r * 0.85, r * 1.7, r * 1.7, r * 0.2);
      break;
    case 2:
      g.poly(at(regularPoly(3, r * 1.15)));
      break;
    case 3:
      g.poly(at(regularPoly(4, r * 1.2)));
      break;
    case 4:
      g.star(x, y, 5, r * 1.2, r * 0.55);
      break;
    case 5:
      g.poly(
        at(
          [
            -0.35, -1, 0.35, -1, 0.35, -0.35, 1, -0.35, 1, 0.35, 0.35, 0.35, 0.35, 1, -0.35, 1,
            -0.35, 0.35, -1, 0.35, -1, -0.35, -0.35, -0.35,
          ].map((v) => v * r),
        ),
      );
      break;
    case 6:
      g.poly(at(regularPoly(5, r * 1.1)));
      break;
    default:
      g.poly(at(regularPoly(6, r * 1.05, 0)));
  }
  g.fill(fill).stroke({ color: 0xffffff, width: 1.4 });
}

// ---------- roads ----------

/** Plank road along an edge segment. Drawn in world coordinates (anchor at 0,0). */
export function drawRoad(g: Graphics, seg: Segment, colour: number): void {
  const ux = Math.cos(seg.angle);
  const uy = Math.sin(seg.angle);
  const inset = 8.5;
  const ax = seg.a.x + ux * inset;
  const ay = seg.a.y + uy * inset;
  const bx = seg.b.x - ux * inset;
  const by = seg.b.y - uy * inset;
  g.moveTo(ax, ay).lineTo(bx, by).stroke({ color: OUTLINE, width: 10.5, alpha: 0.85 });
  g.moveTo(ax, ay).lineTo(bx, by).stroke({ color: colour, width: 7.5 });
  g.moveTo(ax, ay).lineTo(bx, by).stroke({ color: 0xffffff, width: 1.6, alpha: 0.28 });
  // plank seams: short ticks across the road
  const len = Math.hypot(bx - ax, by - ay);
  const planks = Math.max(2, Math.round(len / 9));
  const px = -uy * 3.7;
  const py = ux * 3.7;
  for (let i = 1; i < planks; i++) {
    const t = i / planks;
    const x = ax + (bx - ax) * t;
    const y = ay + (by - ay) * t;
    g.moveTo(x - px, y - py)
      .lineTo(x + px, y + py)
      .stroke({ color: shade(colour, 0.55), width: 1, alpha: 0.9 });
  }
}

// ---------- structures ----------

function drawHouse(g: Graphics, x: number, y: number, w: number, h: number, colour: number): void {
  // walls
  g.roundRect(x - w / 2, y - h / 2, w, h, 1.5)
    .fill(0xf3e7c8)
    .stroke({ color: OUTLINE, width: 1.4 });
  // roof
  g.poly([x - w / 2 - 2.5, y - h / 2 + 1, x, y - h / 2 - h * 0.7, x + w / 2 + 2.5, y - h / 2 + 1])
    .fill(colour)
    .stroke({ color: OUTLINE, width: 1.4, join: 'round' });
  // door
  g.roundRect(x - 2, y + h / 2 - 6, 4, 6, 1).fill(0x6b4a2b);
}

function drawTower(
  g: Graphics,
  x: number,
  baseY: number,
  w: number,
  h: number,
  colour: number,
): void {
  g.rect(x - w / 2, baseY - h, w, h)
    .fill(0xe5d7b4)
    .stroke({ color: OUTLINE, width: 1.3 });
  g.poly([x - w / 2 - 1.5, baseY - h, x, baseY - h - w * 1.1, x + w / 2 + 1.5, baseY - h])
    .fill(colour)
    .stroke({ color: OUTLINE, width: 1.3, join: 'round' });
  g.rect(x - 1, baseY - h + 3, 2, 3.5).fill(0x4a3a28);
}

function drawHarbor(g: Graphics, colour: number): void {
  // basin, planks and a little sailing boat
  g.ellipse(2, 12, 27, 9.5)
    .fill({ color: 0x5ec3f0, alpha: 0.9 })
    .stroke({ color: 0x1f6fa3, width: 1.4 });
  g.moveTo(-18, 12)
    .quadraticCurveTo(-13, 9.5, -8, 12)
    .stroke({ color: 0xffffff, alpha: 0.7, width: 1.1 });
  // pier
  g.rect(-27, 5, 11, 3.2).fill(0x8a5a2b).stroke({ color: OUTLINE, width: 0.9 });
  // boat
  g.poly([8, 11, 24, 11, 21, 17, 11, 17]).fill(0x7a4a22).stroke({ color: OUTLINE, width: 1.1 });
  g.moveTo(16, 11).lineTo(16, 0).stroke({ color: OUTLINE, width: 1.2 });
  g.poly([16.8, 0.5, 16.8, 9.8, 24.5, 9.8]).fill(colour).stroke({ color: OUTLINE, width: 1 });
  g.poly([15.2, 2.5, 15.2, 9.8, 9.5, 9.8]).fill(0xfaf6e8).stroke({ color: OUTLINE, width: 0.9 });
}

/** Settlement / city / castle, optionally with a harbour. `y` pivot is the vertex. */
export function drawStructure(
  g: Graphics,
  kind: 'settlement' | 'city',
  port: boolean,
  castle: boolean,
  colour: number,
): void {
  g.circle(0, 2, 17).fill({ color: 0x000000, alpha: 0.18 }); // soft ground shadow
  if (port) drawHarbor(g, colour);
  if (castle) {
    // curtain wall with crenellations, gate and two towers
    g.rect(-17, -10, 34, 20).fill(0xe0d2ad).stroke({ color: OUTLINE, width: 1.5 });
    for (let i = -2; i <= 2; i++)
      g.rect(i * 6.5 - 2, -14, 4, 4.5)
        .fill(0xe0d2ad)
        .stroke({ color: OUTLINE, width: 1 });
    g.roundRect(-4.5, 0, 9, 10, 4).fill(0x4a3a28);
    drawTower(g, -17, 10, 9, 30, colour);
    drawTower(g, 17, 10, 9, 30, colour);
    // banner
    g.moveTo(0, -14).lineTo(0, -29).stroke({ color: OUTLINE, width: 1.4 });
    g.poly([0, -29, 11, -25.5, 0, -22]).fill(colour).stroke({ color: OUTLINE, width: 1 });
    return;
  }
  if (kind === 'city') {
    g.rect(-9, -2, 21, 11).fill(0xf3e7c8).stroke({ color: OUTLINE, width: 1.4 });
    g.poly([-10.5, -2, 1.5, -12, 13.5, -2])
      .fill(colour)
      .stroke({ color: OUTLINE, width: 1.4, join: 'round' });
    drawTower(g, -13, 9, 9, 20, colour);
    g.rect(2, 2, 3.5, 3.5).fill(0x4a3a28);
    g.rect(7, 2, 3.5, 3.5).fill(0x4a3a28);
  } else {
    drawHouse(g, 0, 1, 15, 11, colour);
  }
}

/** Small round badge (shape marker) drawn on a structure to tell players apart without colour. */
export function drawOwnerBadge(
  g: Graphics,
  shape: number,
  colour: number,
  x: number,
  y: number,
): void {
  g.circle(x, y, 7.6).fill({ color: 0x14110d, alpha: 0.85 });
  drawMarker(g, shape, x, y, 4.6, colour);
}

// ---------- units ----------

export const UNIT_PRIORITY: readonly UnitType[] = [
  'galleon',
  'frigate',
  'transport',
  'tradeShip',
  'scoutShip',
  'siege',
  'cavalry',
  'archer',
  'infantry',
  'scout',
];

const SHIPS = new Set<UnitType>(['galleon', 'frigate', 'transport', 'tradeShip', 'scoutShip']);
export function isShip(type: UnitType): boolean {
  return SHIPS.has(type);
}

const INK = 0xfdf6e3;

/** Distinct silhouette per unit type, drawn in ivory on the player's colour disc, radius ~9. */
export function drawUnitGlyph(g: Graphics, type: UnitType): void {
  const ink = { color: INK, width: 1.4, cap: 'round', join: 'round' } as const;
  switch (type) {
    case 'scout': // four-pointed compass star
      g.star(0, 0, 4, 9, 2.6, 0).fill(INK);
      break;
    case 'infantry': // heater shield with a boss
      g.poly([-6.5, -7, 6.5, -7, 6.5, 0, 0, 8.5, -6.5, 0]).fill(INK);
      g.circle(0, -1, 2.2).fill(0x2b2118);
      break;
    case 'archer': // bow and arrow
      g.moveTo(-3, -8)
        .quadraticCurveTo(8, 0, -3, 8)
        .stroke({ ...ink, width: 1.8 });
      g.moveTo(-3, -8).lineTo(-3, 8).stroke({ color: INK, width: 0.9 });
      g.moveTo(-8, 0).lineTo(7, 0).stroke(ink);
      g.poly([7, -2.8, 10, 0, 7, 2.8]).fill(INK);
      break;
    case 'cavalry': // horse head silhouette
      g.poly([-6, 8, -5, 0, -8, -2, -2, -9, 3, -9, 4, -6, 8, -2, 7, 1, 3, 0, 4, 8]).fill(INK);
      g.circle(1.2, -5, 1).fill(0x2b2118);
      break;
    case 'siege': // catapult: frame, wheel and throwing arm
      g.moveTo(-8, 6)
        .lineTo(8, 6)
        .stroke({ ...ink, width: 2 });
      g.circle(-4, 6.5, 2.6).fill(INK);
      g.circle(5, 6.5, 2.6).fill(INK);
      g.moveTo(-5, 4)
        .lineTo(6, -7)
        .stroke({ ...ink, width: 2 });
      g.circle(7.5, -8, 2.3).fill(INK);
      break;
    case 'scoutShip': // small sailboat, single pennant sail
      g.poly([-7, 4, 7, 4, 4, 8, -4, 8]).fill(INK);
      g.moveTo(0, 4).lineTo(0, -8).stroke({ color: INK, width: 1.2 });
      g.poly([1.2, -8, 1.2, 2.5, 8, 2.5]).fill(INK);
      break;
    case 'tradeShip': // hull with a coin
      g.poly([-8, 3, 8, 3, 5, 8, -5, 8]).fill(INK);
      g.circle(0, -2.5, 4.6).fill(0xf6c445).stroke({ color: INK, width: 1.2 });
      g.rect(-0.8, -4.6, 1.6, 4.2).fill(0x8a6414);
      break;
    case 'transport': // wide hull carrying two crates
      g.poly([-9, 2.5, 9, 2.5, 6, 8, -6, 8]).fill(INK);
      g.rect(-7, -4.5, 6, 6.5).fill(0xd2a05a).stroke({ color: INK, width: 1 });
      g.rect(0.5, -4.5, 6, 6.5).fill(0xd2a05a).stroke({ color: INK, width: 1 });
      break;
    case 'frigate': // two sails and a cannon port
      g.poly([-8, 3.5, 8, 3.5, 5, 8, -5, 8]).fill(INK);
      g.moveTo(-2.5, 3.5).lineTo(-2.5, -8).stroke({ color: INK, width: 1.1 });
      g.moveTo(3.5, 3.5).lineTo(3.5, -6).stroke({ color: INK, width: 1.1 });
      g.poly([-8, 2, -3.4, 2, -3.4, -7]).fill(INK);
      g.poly([4.4, 2, 9, 2, 4.4, -5.5]).fill(INK);
      g.circle(0, 5.7, 1).fill(0x2b2118);
      break;
    case 'galleon': // three masts, stern castle
      g.poly([-9, 3.5, 9, 3.5, 6, 8.5, -6, 8.5]).fill(INK);
      g.rect(4.5, -0.5, 4.5, 4).fill(INK);
      g.moveTo(-4.5, 3.5).lineTo(-4.5, -9).stroke({ color: INK, width: 1 });
      g.moveTo(0, 3.5).lineTo(0, -10).stroke({ color: INK, width: 1 });
      g.moveTo(4.2, 0).lineTo(4.2, -6).stroke({ color: INK, width: 1 });
      g.poly([-9.2, 2, -5.3, 2, -5.3, -8]).fill(INK);
      g.poly([-3.7, 2, 3.2, 2, -3.7, -9]).fill(INK);
      g.poly([4.7, 0, 8, 0, 4.7, -5]).fill(INK);
      break;
  }
}

/** Full stack marker: main badge, secondary types, count badge and optional ghost styling. */
export function buildStackArt(
  types: readonly UnitType[],
  total: number,
  colour: number,
  shape: number,
  hasCargo: boolean,
  ghost: boolean,
): Container {
  const root = new Container();
  const main = types[0];
  if (main) {
    const base = new Container();
    root.addChild(base);
    drawBadgeInto(base, main, colour, 1);
    const extra = types.slice(1, 4);
    extra.forEach((t, i) => {
      const small = new Container();
      small.position.set(-12 + i * 12, 19);
      root.addChild(small);
      drawBadgeInto(small, t, colour, 0.55);
    });
  }
  if (hasCargo) {
    const crate = new Graphics();
    crate.rect(-20, -16, 8, 8).fill(0xd2a05a).stroke({ color: OUTLINE, width: 1.1 });
    root.addChild(crate);
  }
  // count badge top right (always shown when more than one unit), shape marker bottom right
  const tag = new Graphics();
  tag.position.set(13, -13);
  tag.circle(0, 0, 8.5).fill(0xfdf6e3).stroke({ color: OUTLINE, width: 1.4 });
  root.addChild(tag);
  const label = new Text({
    text: ghost ? `~${total}` : String(total),
    style: { fontFamily: TEXT_FONT, fontWeight: '800', fontSize: ghost ? 9 : 11, fill: 0x1d1a16 },
    resolution: 3,
  });
  label.anchor.set(0.5);
  label.position.set(13, -13);
  root.addChild(label);
  const mark = new Graphics();
  drawMarker(mark, shape, 14, 11, 5, colour);
  root.addChild(mark);
  return root;
}

function drawBadgeInto(parent: Container, type: UnitType, colour: number, scale: number): void {
  const g = new Graphics();
  parent.addChild(g);
  const R = 13.5 * scale;
  g.circle(0.8 * scale, 1.5 * scale, R).fill({ color: 0x000000, alpha: 0.3 });
  if (isShip(type)) {
    g.roundRect(-R * 1.1, -R, R * 2.2, R * 2, R * 0.9)
      .fill(colour)
      .stroke({ color: 0xffffff, width: 1.8 * scale });
  } else {
    g.circle(0, 0, R)
      .fill(colour)
      .stroke({ color: 0xffffff, width: 1.8 * scale });
  }
  const glyph = new Graphics();
  drawUnitGlyph(glyph, type);
  glyph.scale.set(scale * 1.15);
  parent.addChild(glyph);
}

/** Highest-priority-first list of unit types present in a stack. */
export function stackTypes(units: Partial<Record<UnitType, number>>): UnitType[] {
  return UNIT_PRIORITY.filter((t) => (units[t] ?? 0) > 0);
}

export function stackTotal(units: Partial<Record<UnitType, number>>): number {
  let n = 0;
  for (const v of Object.values(units)) n += v ?? 0;
  return n;
}

// ---------- robber ----------

export function drawRobber(g: Graphics): void {
  g.ellipse(0, 12, 11, 4).fill({ color: 0x000000, alpha: 0.35 });
  g.poly([-9, 12, -5, -2, 5, -2, 9, 12])
    .fill(0x2a2a33)
    .stroke({ color: 0xffffff, width: 1.3, alpha: 0.85, join: 'round' });
  g.circle(0, -8, 6.2).fill(0x2a2a33).stroke({ color: 0xffffff, width: 1.3, alpha: 0.85 });
  g.circle(-2.2, -8.5, 1.1).fill(0xffe27a);
  g.circle(2.2, -8.5, 1.1).fill(0xffe27a);
}

// ---------- overlays ----------

export function drawEdgeHint(g: Graphics, seg: Segment, colour: number): void {
  g.moveTo(seg.a.x, seg.a.y)
    .lineTo(seg.b.x, seg.b.y)
    .stroke({ color: colour, width: 13, alpha: 0.35, cap: 'round' });
  g.moveTo(seg.a.x + (seg.b.x - seg.a.x) * 0.25, seg.a.y + (seg.b.y - seg.a.y) * 0.25)
    .lineTo(seg.a.x + (seg.b.x - seg.a.x) * 0.75, seg.a.y + (seg.b.y - seg.a.y) * 0.75)
    .stroke({ color: colour, width: 3.5, cap: 'round' });
}

export function drawRing(g: Graphics, r: number, colour: number, alpha = 1, width = 3): void {
  g.circle(0, 0, r).stroke({ color: colour, width, alpha });
}

/** Last-seen stack: a faded disc with a question mark, since the unit types are no longer known. */
export function buildGhostStackArt(total: number, colour: number, shape: number): Container {
  const root = new Container();
  const g = new Graphics();
  g.circle(0, 0, 12.5)
    .fill({ color: colour, alpha: 0.75 })
    .stroke({ color: 0xffffff, width: 1.6, alpha: 0.8 });
  root.addChild(g);
  const q = new Text({
    text: '?',
    style: { fontFamily: TEXT_FONT, fontWeight: '800', fontSize: 15, fill: 0xfdf6e3 },
    resolution: 3,
  });
  q.anchor.set(0.5);
  root.addChild(q);
  const tag = new Graphics();
  tag.circle(13, -13, 7.5).fill(0xfdf6e3).stroke({ color: OUTLINE, width: 1.2 });
  root.addChild(tag);
  const n = new Text({
    text: String(total),
    style: { fontFamily: TEXT_FONT, fontWeight: '800', fontSize: 10, fill: 0x1d1a16 },
    resolution: 3,
  });
  n.anchor.set(0.5);
  n.position.set(13, -13);
  root.addChild(n);
  const mark = new Graphics();
  drawMarker(mark, shape, 14, 11, 4.6, colour);
  root.addChild(mark);
  return root;
}

/** Dashed ring drawn around ghosts so they read as "last seen". */
export function drawGhostRing(g: Graphics, r: number): void {
  const dashes = 14;
  for (let i = 0; i < dashes; i++) {
    const a0 = (i / dashes) * Math.PI * 2;
    const a1 = a0 + (Math.PI * 2) / dashes / 2;
    g.moveTo(Math.cos(a0) * r, Math.sin(a0) * r)
      .arc(0, 0, r, a0, a1)
      .stroke({ color: 0xffffff, width: 1.6, alpha: 0.7 });
  }
}
