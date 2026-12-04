// Hand-drawn vector illustrations for the resource tiles (replaces the platform emoji).
// Each function draws around (ox, oy) in a box of roughly 36 x 30 px, using two-tone faces
// (lit left / shaded right), soft ground shadows and dark outlines so the pictures read well at
// every zoom level and look identical on every platform.
import type { Graphics } from 'pixi.js';
import type { Terrain } from '@catan/shared';
import { shade } from './palette';

const INK = 0x1d1a16;

function shadow(g: Graphics, x: number, y: number, rx: number, ry: number, a = 0.28): void {
  g.ellipse(x, y, rx, ry).fill({ color: 0x000000, alpha: a });
}

function pine(g: Graphics, x: number, base: number, h: number, w: number): void {
  shadow(g, x + 1, base + 0.5, w * 0.55, w * 0.2);
  g.rect(x - w * 0.07, base - h * 0.16, w * 0.14, h * 0.18).fill(0x5a3c22);
  const tiers = 3;
  for (let i = 0; i < tiers; i++) {
    const t = i / tiers;
    const top = base - h + h * 0.78 * t * 0.9;
    const bottom = base - h * 0.14 - h * 0.3 * (tiers - 1 - i) * 0.9;
    const half = w * (0.36 + 0.14 * i);
    g.poly([x, top, x + half, bottom, x - half, bottom])
      .fill(0x1b6a36)
      .stroke({ color: 0x0c3a1c, width: 0.9, join: 'round' });
    g.poly([x, top, x, bottom, x - half, bottom]).fill({ color: 0x4cc06a, alpha: 0.5 });
  }
}

function wood(g: Graphics, ox: number, oy: number): void {
  pine(g, ox - 11, oy + 12, 18, 12);
  pine(g, ox + 12, oy + 13, 20, 13);
  pine(g, ox + 0.5, oy + 14, 29, 18);
}

function brick(g: Graphics, ox: number, oy: number): void {
  shadow(g, ox + 1, oy + 13, 19, 4.5, 0.3);
  const one = (x: number, y: number, shadeF = 1): void => {
    const w = 12;
    const h = 6.4;
    g.roundRect(x - w / 2, y - h / 2, w, h, 1.2)
      .fill(shade(0xc9573a, shadeF))
      .stroke({ color: 0x4c1d12, width: 0.9 });
    g.rect(x - w / 2 + 1, y - h / 2 + 0.9, w - 2, 1.5).fill({ color: 0xffd0b0, alpha: 0.45 });
    g.rect(x - w / 2 + 1, y + h / 2 - 1.9, w - 2, 1).fill({ color: 0x000000, alpha: 0.2 });
  };
  const rows: Array<[number, number[]]> = [
    [oy + 9, [-13, 0, 13]],
    [oy + 2.4, [-6.5, 6.5]],
    [oy - 4.2, [0]],
  ];
  rows.forEach(([y, xs], r) => xs.forEach((x, i) => one(ox + x, y, 1 - r * 0.04 + (i % 2) * 0.05)));
  // loose brick on the ground
  one(ox + 21, oy + 12, 0.92);
}

function sheep(g: Graphics, ox: number, oy: number): void {
  shadow(g, ox, oy + 12, 15, 3.8, 0.28);
  // legs
  for (const lx of [-7, -2.5, 3.5, 8]) {
    g.rect(ox + lx - 0.9, oy + 5, 1.8, 7).fill(0x2f2a2e);
  }
  // fluffy body: overlapping discs, darker underneath, lighter on top
  const puffs: Array<[number, number, number]> = [
    [-8, 1, 5.6],
    [-3, -3, 6.6],
    [4, -3.5, 6.4],
    [9, 1, 5.4],
    [-1, 3.5, 6.2],
    [5, 4, 5],
    [-6, 4.5, 4.6],
  ];
  for (const [x, y, r] of puffs) {
    g.circle(ox + x, oy + y, r)
      .fill(0xe4e1da)
      .stroke({ color: 0x7c776c, width: 0.9 });
  }
  for (const [x, y, r] of puffs) g.circle(ox + x, oy + y, r - 0.7).fill(0xf6f4ee);
  g.circle(ox - 3.5, oy - 5.5, 3.2).fill({ color: 0xffffff, alpha: 0.9 });
  // head
  g.ellipse(ox + 14.5, oy - 0.5, 4.4, 4.9)
    .fill(0x3a3438)
    .stroke({ color: INK, width: 0.8 });
  g.ellipse(ox + 11.2, oy - 4, 2.3, 1.4).fill(0x3a3438);
  g.circle(ox + 15.6, oy - 1.6, 0.95).fill(0xfff1c4);
  g.circle(ox + 15.9, oy - 1.6, 0.4).fill(INK);
}

function grain(g: Graphics, ox: number, oy: number): void {
  shadow(g, ox, oy + 13, 15, 3.2, 0.24);
  const stalks = [-30, -15, 0, 15, 30];
  for (const deg of stalks) {
    const a = (deg * Math.PI) / 180;
    const len = 25 - Math.abs(deg) * 0.12;
    const bx = ox;
    const by = oy + 13;
    const tx = bx + Math.sin(a) * len;
    const ty = by - Math.cos(a) * len;
    g.moveTo(bx, by).lineTo(tx, ty).stroke({ color: 0x9a7418, width: 1.5, cap: 'round' });
    const dx = Math.sin(a);
    const dy = -Math.cos(a);
    for (let k = 0; k < 4; k++) {
      const t = 1 - k * 0.075;
      const px = bx + (tx - bx) * t;
      const py = by + (ty - by) * t;
      for (const side of [-1, 1]) {
        const ex = px + dx * 3.6 + -dy * side * 2.4;
        const ey = py + dy * 3.6 + dx * side * 2.4;
        g.moveTo(px, py).lineTo(ex, ey).stroke({ color: 0x8a6414, width: 3.4, cap: 'round' });
        g.moveTo(px, py)
          .lineTo(ex, ey)
          .stroke({ color: k % 2 ? 0xf2c43c : 0xfbdc6a, width: 2.2, cap: 'round' });
      }
    }
    g.circle(tx + dx * 2, ty + dy * 2, 1.8)
      .fill(0xfbdc6a)
      .stroke({ color: 0x8a6414, width: 0.8 });
  }
  // binding
  g.roundRect(ox - 4.6, oy + 6.5, 9.2, 2.8, 1.2)
    .fill(0xb4452e)
    .stroke({ color: 0x5e2418, width: 0.8 });
}

function peak(
  g: Graphics,
  x: number,
  base: number,
  w: number,
  h: number,
  light: number,
  dark: number,
): void {
  const apexX = x;
  const apexY = base - h;
  const left = x - w / 2;
  const right = x + w / 2;
  g.poly([left, base, apexX, apexY, right, base])
    .fill(dark)
    .stroke({ color: 0x232a33, width: 1, join: 'round' });
  g.poly([left, base, apexX, apexY, apexX + w * 0.06, base - h * 0.35, x - w * 0.05, base]).fill(
    light,
  );
  // ridge shading
  g.poly([
    apexX,
    apexY,
    apexX + w * 0.06,
    base - h * 0.35,
    right - w * 0.12,
    base - h * 0.05,
    right,
    base,
  ]).fill({
    color: 0x000000,
    alpha: 0.12,
  });
  // snow cap
  const sy = apexY + h * 0.34;
  g.poly([
    apexX,
    apexY,
    apexX + w * 0.19,
    sy,
    apexX + w * 0.08,
    sy - h * 0.06,
    apexX,
    sy + h * 0.04,
    apexX - w * 0.1,
    sy - h * 0.07,
    apexX - w * 0.19,
    sy,
  ]).fill(0xf6f9fc);
  g.poly([
    apexX,
    apexY,
    apexX + w * 0.19,
    sy,
    apexX + w * 0.08,
    sy - h * 0.06,
    apexX + 1,
    apexY + h * 0.2,
  ]).fill({
    color: 0xaac0d8,
    alpha: 0.6,
  });
}

function ore(g: Graphics, ox: number, oy: number): void {
  shadow(g, ox + 2, oy + 13, 20, 4, 0.28);
  peak(g, ox + 13, oy + 13, 20, 20, 0x8794a6, 0x4a5565);
  peak(g, ox - 5, oy + 13.5, 30, 29, 0x9aa7b8, 0x56627a);
  // glinting ore nuggets at the foot
  for (const [x, y, c] of [
    [-14, 11, 0xf6c445],
    [9, 12, 0x6fd0ff],
    [-9, 13, 0xf6c445],
  ] as const) {
    g.poly([ox + x, oy + y - 2.6, ox + x + 2.4, oy + y, ox + x, oy + y + 1.8, ox + x - 2.4, oy + y])
      .fill(c)
      .stroke({ color: INK, width: 0.7 });
  }
}

function desert(g: Graphics, ox: number, oy: number): void {
  shadow(g, ox, oy + 12.5, 18, 4, 0.2);
  // dunes
  g.moveTo(ox - 20, oy + 13)
    .quadraticCurveTo(ox - 8, oy + 2, ox + 3, oy + 11)
    .quadraticCurveTo(ox + 12, oy + 5, ox + 21, oy + 13)
    .closePath()
    .fill({ color: 0xc89a4e, alpha: 0.45 });
  // saguaro cactus
  const body = 0x4e9a48;
  const lit = 0x78c466;
  g.roundRect(ox - 3.2, oy - 12, 6.4, 25, 3.2)
    .fill(body)
    .stroke({ color: 0x1f4a1c, width: 1 });
  g.roundRect(ox - 3.2, oy - 12, 2.6, 25, 1.3).fill({ color: lit, alpha: 0.75 });
  // arms
  g.moveTo(ox - 3.2, oy + 3)
    .lineTo(ox - 10, oy + 3)
    .lineTo(ox - 10, oy - 6)
    .stroke({ color: 0x1f4a1c, width: 6.4, cap: 'round', join: 'round' });
  g.moveTo(ox - 3.2, oy + 3)
    .lineTo(ox - 10, oy + 3)
    .lineTo(ox - 10, oy - 6)
    .stroke({ color: body, width: 4.2, cap: 'round', join: 'round' });
  g.moveTo(ox + 3.2, oy - 1)
    .lineTo(ox + 10, oy - 1)
    .lineTo(ox + 10, oy - 9)
    .stroke({ color: 0x1f4a1c, width: 6.4, cap: 'round', join: 'round' });
  g.moveTo(ox + 3.2, oy - 1)
    .lineTo(ox + 10, oy - 1)
    .lineTo(ox + 10, oy - 9)
    .stroke({ color: body, width: 4.2, cap: 'round', join: 'round' });
  // flower and spines
  g.circle(ox, oy - 12.5, 1.7).fill(0xf08aa8);
  for (const [x, y] of [
    [-1, -6],
    [1.2, -1],
    [-1, 5],
    [1, 9],
  ] as const) {
    g.moveTo(ox + x, oy + y)
      .lineTo(ox + x + 0.1, oy + y)
      .stroke({ color: 0xf3e9c8, width: 1, cap: 'round' });
  }
  // sun-bleached rock
  g.ellipse(ox + 14.5, oy + 11.5, 4.2, 2.6)
    .fill(0xb29668)
    .stroke({ color: 0x6d5632, width: 0.8 });
}

const DRAW: Partial<Record<Terrain, (g: Graphics, ox: number, oy: number) => void>> = {
  wood,
  brick,
  wool: sheep,
  grain,
  ore,
  desert,
};

/** Draw the picture for a resource tile, centred on (ox, oy). Sea has none. */
export function drawIllustration(g: Graphics, terrain: Terrain, ox: number, oy: number): void {
  DRAW[terrain]?.(g, ox, oy);
}
