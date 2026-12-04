// Vector drawings of game pieces: roads, structures, unit glyphs, markers, robber.
// Each function draws into a Graphics in local coordinates (origin = the vertex / hex / edge anchor).
import { Container, Graphics, GraphicsContext, Text } from 'pixi.js';
import type { Segment } from './geometry';
import { TEXT_FONT, shade } from './palette';
import type { Archetype, StructureKind, UnitType } from '@catan/shared';
import { GLYPH_SCALE, glyphDocument } from './unitArt';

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

/**
 * Plank road along an edge segment, drawn corner to corner so neighbouring roads join without a
 * gap. Drawn in world coordinates (anchor at 0,0). The outline can be drawn separately
 * ('outline') on a layer below all road fills, so one road's outline never cuts into the colour of
 * the road it meets; 'all' draws both (used for ghost roads).
 */
export function drawRoad(
  g: Graphics,
  seg: Segment,
  colour: number,
  part: 'all' | 'outline' | 'fill' = 'all',
): void {
  const ux = Math.cos(seg.angle);
  const uy = Math.sin(seg.angle);
  const { a, b } = seg;
  if (part !== 'fill') {
    // soft drop shadow, then the dark outline
    g.moveTo(a.x, a.y + 1.8)
      .lineTo(b.x, b.y + 1.8)
      .stroke({ color: 0x000000, width: 10.5, alpha: 0.22, cap: 'round' });
    g.moveTo(a.x, a.y)
      .lineTo(b.x, b.y)
      .stroke({ color: OUTLINE, width: 10.5, alpha: 0.85, cap: 'round' });
  }
  if (part === 'outline') return;
  // body: shaded base, colour, lit top edge
  g.moveTo(a.x, a.y)
    .lineTo(b.x, b.y)
    .stroke({ color: shade(colour, 0.7), width: 7.6, cap: 'round' });
  g.moveTo(a.x, a.y - 0.5)
    .lineTo(b.x, b.y - 0.5)
    .stroke({ color: colour, width: 6, cap: 'round' });
  g.moveTo(a.x, a.y - 1.4)
    .lineTo(b.x, b.y - 1.4)
    .stroke({ color: 0xffffff, width: 1.5, alpha: 0.32, cap: 'round' });
  // plank seams: short ticks across the road
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  const planks = Math.max(2, Math.round(len / 9));
  const px = -uy * 3.7;
  const py = ux * 3.7;
  for (let i = 1; i < planks; i++) {
    const t = i / planks;
    const x = a.x + (b.x - a.x) * t;
    const y = a.y + (b.y - a.y) * t;
    g.moveTo(x - px, y - py)
      .lineTo(x + px, y + py)
      .stroke({ color: shade(colour, 0.5), width: 1, alpha: 0.9 });
    g.moveTo(x - px + ux, y - py + uy)
      .lineTo(x + px + ux, y + py + uy)
      .stroke({ color: 0xffffff, width: 0.6, alpha: 0.18 });
  }
}

// ---------- structures ----------

const WALL = 0xf3e7c8;
const WALL_SHADE = 0xd4c298;
const STONE = 0xe0d2ad;
const STONE_SHADE = 0xbfae82;
const WOOD_DARK = 0x4a3a28;
const GLOW = 0xffd878;

/** Gabled roof in two tones (lit left, shaded right) with a ridge line. */
function roof(g: Graphics, x: number, y: number, hw: number, h: number, colour: number): void {
  g.poly([x - hw, y, x, y - h, x + hw, y]).fill(shade(colour, 0.78));
  g.poly([x - hw, y, x, y - h, x, y]).fill(shade(colour, 1.18));
  g.poly([x - hw, y, x, y - h, x + hw, y]).stroke({ color: OUTLINE, width: 1.3, join: 'round' });
  g.moveTo(x, y - h)
    .lineTo(x, y)
    .stroke({ color: shade(colour, 0.6), width: 0.7, alpha: 0.7 });
  g.moveTo(x - hw + 1.2, y - 0.6)
    .lineTo(x + hw - 1.2, y - 0.6)
    .stroke({ color: 0x000000, width: 1, alpha: 0.18 });
}

function window(g: Graphics, x: number, y: number, w: number, h: number): void {
  g.roundRect(x - w / 2, y - h / 2, w, h, 0.8)
    .fill(GLOW)
    .stroke({ color: WOOD_DARK, width: 0.8 });
  g.moveTo(x, y - h / 2)
    .lineTo(x, y + h / 2)
    .stroke({ color: WOOD_DARK, width: 0.5 });
}

function drawHouse(g: Graphics, x: number, y: number, w: number, h: number, colour: number): void {
  const top = y - h / 2;
  // walls: lit front + shaded right strip
  g.roundRect(x - w / 2, top, w, h, 1.4)
    .fill(WALL)
    .stroke({ color: OUTLINE, width: 1.3 });
  g.rect(x + w * 0.18, top + 0.8, w * 0.32 - 0.8, h - 1.6).fill({ color: WALL_SHADE, alpha: 0.8 });
  g.rect(x - w / 2 + 0.8, y + h / 2 - 2.2, w - 1.6, 1.4).fill({ color: 0x000000, alpha: 0.12 });
  // chimney
  g.rect(x + w * 0.22, top - h * 0.62, 3.2, h * 0.55)
    .fill(0xb4543c)
    .stroke({ color: OUTLINE, width: 0.9 });
  roof(g, x, top + 1, w / 2 + 2.6, h * 0.78, colour);
  // door (arched) and window
  g.roundRect(x - 4.4, y + h / 2 - 6.4, 4, 6.4, 1.6)
    .fill(0x7a5230)
    .stroke({ color: WOOD_DARK, width: 0.7 });
  window(g, x + 3.4, y + 0.2, 3.4, 3.6);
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
    .fill(STONE)
    .stroke({ color: OUTLINE, width: 1.3 });
  g.rect(x + w * 0.12, baseY - h + 0.7, w * 0.38 - 0.7, h - 1.4).fill({
    color: STONE_SHADE,
    alpha: 0.85,
  });
  // stone courses
  for (let yy = baseY - h + 5; yy < baseY - 2; yy += 5)
    g.moveTo(x - w / 2 + 0.7, yy)
      .lineTo(x + w / 2 - 0.7, yy)
      .stroke({ color: 0x000000, width: 0.5, alpha: 0.16 });
  roof(g, x, baseY - h, w / 2 + 1.7, w * 1.15, colour);
  g.roundRect(x - 1, baseY - h + 3.6, 2, 4, 1)
    .fill(GLOW)
    .stroke({ color: WOOD_DARK, width: 0.6 });
}

function pennant(g: Graphics, x: number, y: number, len: number, colour: number): void {
  g.moveTo(x, y)
    .lineTo(x, y - len)
    .stroke({ color: OUTLINE, width: 1.3, cap: 'round' });
  g.poly([
    x,
    y - len,
    x + 10,
    y - len + 2.4,
    x + 7.4,
    y - len + 4.2,
    x + 10.4,
    y - len + 6.2,
    x,
    y - len + 6.6,
  ])
    .fill(colour)
    .stroke({ color: OUTLINE, width: 0.9, join: 'round' });
  g.poly([x, y - len, x + 10, y - len + 2.4, x, y - len + 3]).fill({ color: 0xffffff, alpha: 0.3 });
}

function drawHarbor(g: Graphics, colour: number): void {
  // basin: dark rim, deep water, lighter surface, ripples
  g.ellipse(2, 12.6, 28, 10.2).fill({ color: 0x000000, alpha: 0.2 });
  g.ellipse(2, 12, 27, 9.5).fill(0x2b84b8).stroke({ color: 0x174f78, width: 1.5 });
  g.ellipse(1, 10.8, 24, 7).fill({ color: 0x6fd1f6, alpha: 0.75 });
  g.ellipse(-6, 9, 11, 2.6).fill({ color: 0xffffff, alpha: 0.18 });
  for (const [x, y] of [
    [-18, 13],
    [-2, 16],
    [14, 8],
  ] as const) {
    g.moveTo(x - 4, y)
      .quadraticCurveTo(x - 2, y - 2, x, y)
      .quadraticCurveTo(x + 2, y + 2, x + 4, y)
      .stroke({ color: 0xffffff, alpha: 0.65, width: 1 });
  }
  // pier with planks and posts
  g.rect(-28, 5, 13, 3.4).fill(0x9a6a36).stroke({ color: OUTLINE, width: 0.9 });
  for (let x = -26; x < -16; x += 3)
    g.moveTo(x, 5.2).lineTo(x, 8.2).stroke({ color: 0x5a3a1a, width: 0.5 });
  g.rect(-28.5, 4, 1.8, 6).fill(0x5a3a1a);
  g.rect(-17, 4, 1.8, 6).fill(0x5a3a1a);
  // boat: wooden hull with a lit strip, two sails
  g.poly([7, 10.5, 25, 10.5, 21.6, 17.4, 10.4, 17.4])
    .fill(0x7a4a22)
    .stroke({ color: OUTLINE, width: 1.1, join: 'round' });
  g.poly([7.6, 11.6, 24.4, 11.6, 23.6, 13, 8.4, 13]).fill({ color: 0xd8a060, alpha: 0.85 });
  g.moveTo(16, 11).lineTo(16, -1).stroke({ color: OUTLINE, width: 1.3, cap: 'round' });
  g.poly([16.8, -0.4, 16.8, 9.6, 25, 9.6])
    .fill(colour)
    .stroke({ color: OUTLINE, width: 1, join: 'round' });
  g.poly([16.8, -0.4, 16.8, 9.6, 19.5, 9.6]).fill({ color: 0xffffff, alpha: 0.28 });
  g.poly([15.2, 2.4, 15.2, 9.6, 9, 9.6])
    .fill(0xfaf6e8)
    .stroke({ color: OUTLINE, width: 0.9, join: 'round' });
  g.poly([15.2, 2.4, 15.2, 9.6, 12.4, 9.6]).fill({ color: 0xd9cfae, alpha: 0.7 });
}

const GOLD = 0xf2c14e;
const GOLD_DARK = 0xb8892a;
const STRAW = 0xe3c15c;

/** Archetype emblem drawn next to / on a village, city or capital (small, readable at a glance). */
function drawArchetype(g: Graphics, archetype: Archetype, scale: number, colour: number): void {
  const x = 15;
  const y = 3;
  const k = scale;
  if (archetype === 'trade') {
    // market stall: striped awning on two posts, with a crate and a coin
    g.rect(x - 6 * k, y - 1 * k, 1.4, 8 * k).fill(WOOD_DARK);
    g.rect(x + 5 * k, y - 1 * k, 1.4, 8 * k).fill(WOOD_DARK);
    for (let i = 0; i < 4; i++) {
      g.poly([
        x - 7 * k + i * 3.6 * k,
        y - 2 * k,
        x - 3.4 * k + i * 3.6 * k,
        y - 2 * k,
        x - 3.4 * k + i * 3.6 * k,
        y + 2.4 * k,
        x - 7 * k + i * 3.6 * k,
        y + 2.4 * k,
      ])
        .fill(i % 2 === 0 ? colour : 0xf6efe0)
        .stroke({ color: OUTLINE, width: 0.8 });
    }
    g.rect(x - 4 * k, y + 5 * k, 8 * k, 3.4 * k)
      .fill(0x9a6a3a)
      .stroke({ color: OUTLINE, width: 0.8 });
    g.circle(x + 7 * k, y + 8 * k, 2.4 * k)
      .fill(GOLD)
      .stroke({ color: GOLD_DARK, width: 0.8 });
  } else if (archetype === 'gathering') {
    // sheaves and a haystack on a patch of field
    g.ellipse(x, y + 7 * k, 9 * k, 3 * k).fill({ color: STRAW, alpha: 0.55 });
    g.poly([x - 5 * k, y + 8 * k, x, y - 3 * k, x + 5 * k, y + 8 * k])
      .fill(STRAW)
      .stroke({ color: OUTLINE, width: 1 });
    g.moveTo(x, y - 3 * k)
      .lineTo(x, y + 8 * k)
      .stroke({ color: GOLD_DARK, width: 0.7, alpha: 0.7 });
    for (const dx of [-8, 8]) {
      g.moveTo(x + dx * k, y + 8 * k)
        .lineTo(x + dx * k, y + 1 * k)
        .stroke({ color: GOLD_DARK, width: 1.2 });
      g.ellipse(x + dx * k, y + 1 * k, 1.6 * k, 3 * k).fill(GOLD);
    }
  } else if (archetype === 'fortress') {
    // stone wall piece with crenellations and a small tower
    g.rect(x - 7 * k, y + 1 * k, 14 * k, 7 * k)
      .fill(STONE)
      .stroke({ color: OUTLINE, width: 1.1 });
    for (let i = -1; i <= 1; i++)
      g.rect(x + i * 5 * k - 1.6, y - 2 * k, 3.2, 3.4)
        .fill(STONE_SHADE)
        .stroke({ color: OUTLINE, width: 0.8 });
    drawTower(g, x + 8 * k, y + 8 * k, 5 * k, 16 * k, colour);
  }
}

/**
 * One structure: settlement, village (house + cottage), city (hall and tower) or capital (city with
 * a golden dome and a big banner), plus the archetype's mark. A fortress city or capital is drawn
 * as a castle. `y` pivot is the vertex.
 */
export function drawStructure(
  g: Graphics,
  kind: StructureKind,
  archetype: Archetype | undefined,
  colour: number,
): void {
  drawStructureBody(g, kind, archetype, colour);
  if (archetype) drawArchetypeBadge(g, archetype, 22, -16);
}

const BADGE_COLOUR: Record<Archetype, number> = {
  port: 0x2f7fb8,
  fortress: 0x6b6f7a,
  trade: 0xd9a62e,
  gathering: 0x5e9f44,
};

/** Small round emblem (anchor, shield, coin, wheat) so the archetype reads at any zoom. */
function drawArchetypeBadge(g: Graphics, archetype: Archetype, x: number, y: number): void {
  g.circle(x + 0.5, y + 1, 7.6).fill({ color: 0x000000, alpha: 0.3 });
  g.circle(x, y, 7.2).fill(BADGE_COLOUR[archetype]).stroke({ color: 0xffffff, width: 1 });
  const w = 0xffffff;
  if (archetype === 'port') {
    g.circle(x, y - 3, 1.3).stroke({ color: w, width: 1 });
    g.moveTo(x, y - 1.7)
      .lineTo(x, y + 3.6)
      .stroke({ color: w, width: 1.2 });
    g.moveTo(x - 2.2, y)
      .lineTo(x + 2.2, y)
      .stroke({ color: w, width: 1.1 });
    g.moveTo(x - 3.4, y + 1.2)
      .quadraticCurveTo(x, y + 6, x + 3.4, y + 1.2)
      .stroke({ color: w, width: 1.1 });
  } else if (archetype === 'fortress') {
    g.poly([x - 3, y - 3.6, x + 3, y - 3.6, x + 3, y + 0.6, x, y + 4, x - 3, y + 0.6]).fill(w);
  } else if (archetype === 'trade') {
    g.circle(x, y, 3.6).fill(w);
    g.circle(x, y, 1.5).fill(BADGE_COLOUR.trade);
  } else {
    g.moveTo(x, y + 3.8)
      .lineTo(x, y - 3.4)
      .stroke({ color: w, width: 1 });
    g.ellipse(x - 1.7, y - 0.6, 1, 1.9).fill(w);
    g.ellipse(x + 1.7, y - 0.6, 1, 1.9).fill(w);
    g.ellipse(x, y - 3.3, 1, 1.8).fill(w);
  }
}

function drawStructureBody(
  g: Graphics,
  kind: StructureKind,
  archetype: Archetype | undefined,
  colour: number,
): void {
  // soft ground shadow, then a little patch of lighter ground to ground the building
  g.ellipse(2.5, 9, 19, 7).fill({ color: 0x000000, alpha: 0.14 });
  g.ellipse(2, 8, 15, 5.4).fill({ color: 0x000000, alpha: 0.2 });
  if (archetype === 'port') drawHarbor(g, colour);
  const big = kind === 'city' || kind === 'capital';
  if (archetype === 'fortress' && big) {
    // stone curtain wall with courses, crenellations, gate and two towers
    g.rect(-17, -10, 34, 20).fill(STONE).stroke({ color: OUTLINE, width: 1.5 });
    g.rect(2, -9.2, 14.2, 18.4).fill({ color: STONE_SHADE, alpha: 0.7 });
    for (let yy = -5; yy < 9; yy += 5)
      g.moveTo(-16.2, yy).lineTo(16.2, yy).stroke({ color: 0x000000, width: 0.5, alpha: 0.18 });
    for (let i = -2; i <= 2; i++)
      g.rect(i * 6.5 - 2, -14, 4, 4.5)
        .fill(i > 0 ? STONE_SHADE : STONE)
        .stroke({ color: OUTLINE, width: 1 });
    g.roundRect(-4.5, 0, 9, 10, 4).fill(WOOD_DARK);
    for (let xx = -2.4; xx <= 2.5; xx += 2.4)
      g.moveTo(xx, 1).lineTo(xx, 10).stroke({ color: 0x8a6a40, width: 0.6, alpha: 0.8 });
    drawTower(g, -17, 10, 9, 30, colour);
    drawTower(g, 17, 10, 9, 30, colour);
    pennant(g, 0, -14, 15, colour);
    if (kind === 'capital') {
      // golden crown on the keep and a second banner
      g.poly([-6, -14, -6, -20, -3, -17, 0, -22, 3, -17, 6, -20, 6, -14])
        .fill(GOLD)
        .stroke({ color: GOLD_DARK, width: 1, join: 'round' });
      pennant(g, 17, -20, 12, colour);
    }
    return;
  }
  if (big) {
    // great hall with two windows, a chimney house and a tower
    g.rect(-9, -2, 21, 11).fill(WALL).stroke({ color: OUTLINE, width: 1.4 });
    g.rect(5, -1.2, 6.6, 9.4).fill({ color: WALL_SHADE, alpha: 0.8 });
    g.rect(-8.2, 6.6, 19.4, 1.6).fill({ color: 0x000000, alpha: 0.12 });
    roof(g, 1.5, -2, 12.8, 11, colour);
    drawTower(g, -13, 9, 9, 20, colour);
    window(g, 0.8, 3, 3.4, 3.8);
    window(g, 7.4, 3, 3.4, 3.8);
    g.roundRect(-3.4, 5.2, 3.6, 3.8, 1.4).fill(0x7a5230).stroke({ color: WOOD_DARK, width: 0.6 });
    if (kind === 'capital') {
      // golden dome with a banner above the hall
      g.moveTo(-5, -9)
        .quadraticCurveTo(1.5, -22, 8, -9)
        .closePath()
        .fill(GOLD)
        .stroke({ color: GOLD_DARK, width: 1.2 });
      g.rect(-5.6, -10, 14, 2).fill(GOLD_DARK);
      pennant(g, 1.5, -19, 13, colour);
    }
    if (archetype) drawArchetype(g, archetype, 0.8, colour);
    return;
  }
  if (kind === 'village') {
    drawHouse(g, -7, 1, 14, 10, colour);
    // a second, smaller cottage makes it read as a village
    g.rect(2.5, 1.5, 9, 7.5).fill(WALL).stroke({ color: OUTLINE, width: 1.1 });
    roof(g, 7, 1.5, 6.6, 6, colour);
    if (archetype) drawArchetype(g, archetype, 0.7, colour);
    return;
  }
  drawHouse(g, 0, 1, 15, 11, colour);
}

/** Small round badge (shape marker) drawn on a structure to tell players apart without colour. */
export function drawOwnerBadge(
  g: Graphics,
  shape: number,
  colour: number,
  x: number,
  y: number,
): void {
  g.circle(x + 0.5, y + 1, 7.8).fill({ color: 0x000000, alpha: 0.3 });
  g.circle(x, y, 7.6)
    .fill({ color: 0x14110d, alpha: 0.9 })
    .stroke({ color: 0xffffff, width: 0.8, alpha: 0.35 });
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

/** One parsed glyph per unit type, shared by every Graphics that draws it. */
const glyphContexts = new Map<UnitType, GraphicsContext>();

/** Distinct silhouette per unit type (see unitArt.ts), centred on 0,0 and about 24 px tall. */
export function drawUnitGlyph(g: Graphics, type: UnitType): void {
  let ctx = glyphContexts.get(type);
  if (!ctx) {
    ctx = new GraphicsContext().svg(glyphDocument(type));
    glyphContexts.set(type, ctx);
  }
  g.context = ctx;
  const k = GLYPH_SCALE[type];
  if (k) g.scale.set(k);
}

/** Badge plate for a unit type: a round disc for land units, a boat-shaped pill for ships. */
function drawPlate(g: Graphics, type: UnitType, colour: number, r: number, line: number): void {
  const ship = isShip(type);
  const k = r / 13.5;
  const rr = r * (ship ? 1.05 : 1);
  g.circle(0.8 * k, 2 * k, rr + 0.5).fill({ color: 0x000000, alpha: 0.32 });
  if (ship) {
    g.roundRect(-r * 1.1, -r * 0.95, r * 2.2, r * 1.9, r * 0.75)
      .fill(shade(colour, 0.7))
      .stroke({ color: 0xffffff, width: line });
    g.roundRect(
      -r * 1.1 + line,
      -r * 0.95 + line * 0.6,
      r * 2.2 - line * 2,
      r * 1.9 - line * 2,
      r * 0.68,
    ).fill(colour);
    g.roundRect(-r * 0.86, -r * 0.8, r * 1.72, r * 0.62, r * 0.3).fill({
      color: 0xffffff,
      alpha: 0.2,
    });
    // little waves along the keel
    g.moveTo(-r * 0.7, r * 0.74)
      .quadraticCurveTo(-r * 0.35, r * 0.52, 0, r * 0.74)
      .quadraticCurveTo(r * 0.35, r * 0.96, r * 0.7, r * 0.74)
      .stroke({ color: 0xffffff, width: 0.9 * Math.max(k, 0.7), alpha: 0.5 });
  } else {
    g.circle(0, 0, r).fill(shade(colour, 0.7)).stroke({ color: 0xffffff, width: line });
    g.circle(0, -r * 0.06, r - line * 0.9).fill(colour);
    g.ellipse(0, -r * 0.52, r * 0.62, r * 0.32).fill({ color: 0xffffff, alpha: 0.22 });
  }
}

function drawBadgeInto(parent: Container, type: UnitType, colour: number, scale: number): void {
  const plate = new Graphics();
  drawPlate(plate, type, colour, 13.5 * scale, 1.8 * Math.max(scale, 0.7));
  parent.addChild(plate);
  // dark drop shadow of the glyph (same shared geometry, tinted), then the glyph itself
  const sh = new Graphics();
  drawUnitGlyph(sh, type);
  sh.tint = 0x000000;
  sh.alpha = 0.38;
  sh.scale.set(sh.scale.x * scale * 1.08);
  sh.position.set(0.7 * scale, 0.9 * scale);
  parent.addChild(sh);
  const glyph = new Graphics();
  drawUnitGlyph(glyph, type);
  glyph.scale.set(glyph.scale.x * scale * 1.08);
  parent.addChild(glyph);
}

function label(text: string, size: number, fill: number, x: number, y: number): Text {
  const t = new Text({
    text,
    style: { fontFamily: TEXT_FONT, fontWeight: '800', fontSize: size, fill },
    resolution: 3,
  });
  t.anchor.set(0.5);
  t.position.set(x, y);
  return t;
}

/** Cream disc with a number, used for counts. */
function countBadge(root: Container, text: string, x: number, y: number, size = 11): void {
  const tag = new Graphics();
  tag.position.set(x, y);
  tag.circle(0, 0, 8.5).fill(0xfdf6e3).stroke({ color: OUTLINE, width: 1.4 });
  root.addChild(tag, label(text, size, OUTLINE, x, y));
}

/**
 * Full stack marker, centred on its main badge:
 *   main badge (strongest unit type) | owner shape marker top left | count top right
 *   cargo badge bottom right | small chips for up to three more unit types below.
 * A ghost (last seen, contents unknown) uses the same plate with a "?" and a dashed ring.
 */
export function buildStackArt(
  types: readonly UnitType[],
  total: number,
  colour: number,
  shape: number,
  cargo: number,
  ghost: boolean,
): Container {
  const root = new Container();
  const main = types[0];
  if (main && !ghost) {
    const base = new Container();
    root.addChild(base);
    drawBadgeInto(base, main, colour, 1);
    const extra = types.slice(1, 4);
    extra.forEach((t, i) => {
      const small = new Container();
      small.position.set((i - (extra.length - 1) / 2) * 15, 22);
      root.addChild(small);
      drawBadgeInto(small, t, colour, 0.55);
    });
  } else {
    const plate = new Graphics();
    plate.circle(0.8, 1.6, 13.5).fill({ color: 0x000000, alpha: 0.3 });
    plate
      .circle(0, 0, 13.5)
      .fill({ color: colour, alpha: 0.8 })
      .stroke({ color: 0xffffff, width: 1.8 });
    root.addChild(plate);
    root.addChild(label('?', 16, 0xfdf6e3, 0, 0.5));
    const ring = new Graphics();
    drawGhostRing(ring, 17.5);
    root.addChild(ring);
  }
  const mark = new Graphics();
  mark.circle(-14, -13, 8).fill({ color: 0x14110d, alpha: 0.85 });
  drawMarker(mark, shape, -14, -13, 4.8, colour);
  root.addChild(mark);
  if (total > 1 || ghost)
    countBadge(root, ghost ? `~${total}` : String(total), 14, -13, ghost ? 9 : 11);
  if (cargo > 0 && !ghost) {
    const crate = new Graphics();
    crate.position.set(14, 11);
    crate.roundRect(-7.5, -6.5, 15, 13, 2).fill(0xd2a05a).stroke({ color: OUTLINE, width: 1.2 });
    crate.moveTo(-7.5, 0).lineTo(7.5, 0).stroke({ color: OUTLINE, width: 0.8 });
    root.addChild(crate, label(String(cargo), 9, OUTLINE, 14, 11.5));
  }
  return root;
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
  g.ellipse(0, 12.5, 12, 4.2).fill({ color: 0x000000, alpha: 0.38 });
  // cloak: dark body with lit left edge and a pale rim so it stands out on any terrain
  const rim = { color: 0xffffff, width: 1.3, alpha: 0.85, join: 'round' } as const;
  g.poly([-10, 12.5, -5.5, -2, 5.5, -2, 10, 12.5]).fill(0x2a2a33).stroke(rim);
  g.poly([-10, 12.5, -5.5, -2, -1.5, -2, -3, 12.5]).fill({ color: 0x5a5a6c, alpha: 0.55 });
  g.poly([3, 12.5, 2.6, -1, 5.5, -2, 10, 12.5]).fill({ color: 0x000000, alpha: 0.3 });
  g.moveTo(-6, 6).quadraticCurveTo(0, 9, 6, 6).stroke({ color: 0x000000, width: 1, alpha: 0.35 });
  // hood and face
  g.circle(0, -8, 6.6).fill(0x2a2a33).stroke(rim);
  g.circle(-1.8, -9.6, 2.6).fill({ color: 0x5a5a6c, alpha: 0.5 });
  g.ellipse(0, -7.6, 3.9, 3).fill(0x0e0e12);
  for (const x of [-1.9, 1.9]) {
    g.circle(x, -7.8, 1.5).fill({ color: 0xffe27a, alpha: 0.35 });
    g.circle(x, -7.8, 0.95).fill(0xffe27a);
  }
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

/** Pillageable enemy road: red glow plus a marker in the middle so it reads as a target. */
export function drawPillageHint(g: Graphics, seg: Segment, colour: number): void {
  drawEdgeHint(g, seg, colour);
  const mx = (seg.a.x + seg.b.x) / 2;
  const my = (seg.a.y + seg.b.y) / 2;
  g.circle(mx, my, 8).fill({ color: 0x2a0d0a, alpha: 0.85 }).stroke({ color: colour, width: 2 });
  g.moveTo(mx - 3.5, my - 3.5)
    .lineTo(mx + 3.5, my + 3.5)
    .stroke({ color: 0xffffff, width: 2 });
  g.moveTo(mx + 3.5, my - 3.5)
    .lineTo(mx - 3.5, my + 3.5)
    .stroke({ color: 0xffffff, width: 2 });
}

export function drawRing(g: Graphics, r: number, colour: number, alpha = 1, width = 3): void {
  g.circle(0, 0, r).stroke({ color: colour, width, alpha });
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
