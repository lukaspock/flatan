// Texture factory. Every tile / token texture is drawn ONCE with vector Graphics, baked to a
// texture and then shared by all sprites, so 700+ hexes cost almost nothing per frame.
import {
  Container,
  FillGradient,
  Graphics,
  GraphicsContext,
  Rectangle,
  Text,
  Texture,
} from 'pixi.js';
import type { Renderer } from 'pixi.js';
import { hexNeighbours, hexToPixel } from '@catan/shared';
import type { Terrain } from '@catan/shared';
import { HEX_SIZE } from './geometry';
import { drawIllustration } from './terrainArt';
import { COLOURS, TERRAIN_STYLE, TEXT_FONT, seededRandom } from './palette';

const S = HEX_SIZE;
const SQRT3 = Math.sqrt(3);
export const TILE_W = Math.ceil(SQRT3 * S) + 6;
export const TILE_H = 2 * S + 6;
const TEX_RES = 3;
export const SEA_VARIANTS = 3;

/** Flat [x0,y0,x1,y1,...] corner list of a pointy-top hexagon. */
export function hexPoints(cx: number, cy: number, r: number): number[] {
  const pts: number[] = [];
  for (let k = 0; k < 6; k++) {
    const a = ((60 * k - 30) * Math.PI) / 180;
    pts.push(cx + r * Math.cos(a), cy + r * Math.sin(a));
  }
  return pts;
}

// ---------- shoreline foam ----------

const foamCache = new Map<number, GraphicsContext>();

/** Bit i is set when the i-th neighbour of a sea hex is land. */
export function landMask(isLand: (dq: number, dr: number) => boolean): number {
  let mask = 0;
  hexNeighbours({ q: 0, r: 0 }).forEach((d, i) => {
    if (isLand(d.q, d.r)) mask |= 1 << i;
  });
  return mask;
}

/** Shared vector context with wavy foam lines along every shore edge named in `mask`. */
export function foamContext(mask: number): GraphicsContext {
  const cached = foamCache.get(mask);
  if (cached) return cached;
  const g = new Graphics();
  hexNeighbours({ q: 0, r: 0 }).forEach((d, i) => {
    if (!(mask & (1 << i))) return;
    const p = hexToPixel(d, S);
    const len = Math.hypot(p.x, p.y);
    const nx = p.x / len;
    const ny = p.y / len;
    const tx = -ny;
    const ty = nx;
    const rows: Array<[number, number, number]> = [
      [1.5, 3, 0.55],
      [5, 1.8, 0.3],
      [8.5, 1.1, 0.16],
    ];
    for (const [off, width, alpha] of rows) {
      const half = S * 0.5 - off * 0.55;
      const mx = p.x / 2 - nx * off;
      const my = p.y / 2 - ny * off;
      g.moveTo(mx - tx * half, my - ty * half);
      const bumps = 4;
      for (let k = 0; k < bumps; k++) {
        const a = -half + ((k + 0.5) * 2 * half) / bumps;
        const b = -half + ((k + 1) * 2 * half) / bumps;
        const bow = (k % 2 === 0 ? -1 : 1) * 2.2;
        g.quadraticCurveTo(
          mx + tx * a - nx * bow,
          my + ty * a - ny * bow,
          mx + tx * b,
          my + ty * b,
        );
      }
      g.stroke({ color: 0xffffff, alpha, width, cap: 'round' });
    }
  });
  const ctx = g.context;
  foamCache.set(mask, ctx);
  return ctx;
}

export function destroyFoam(): void {
  for (const ctx of foamCache.values()) ctx.destroy();
  foamCache.clear();
}

export interface BoardTextures {
  /** terrain -> variants (sea has several so the water does not look tiled). */
  tiles: Record<Terrain, Texture[]>;
  /** number 2..12 -> token texture. */
  tokens: Record<number, Texture>;
  /** Translucent hex used to dim explored-but-not-visible hexes. */
  dim: Texture;
  /** Seamless dark parchment for the unexplored background. */
  parchment: Texture;
}

function bake(renderer: Renderer, target: Container, w: number, h: number): Texture {
  const tex = renderer.generateTexture({
    target,
    frame: new Rectangle(0, 0, w, h),
    resolution: TEX_RES,
    antialias: true,
  });
  target.destroy({ children: true });
  return tex;
}

function gradient(top: number, bottom: number): FillGradient {
  return new FillGradient({
    type: 'linear',
    start: { x: 0.2, y: 0 },
    end: { x: 0.8, y: 1 },
    colorStops: [
      { offset: 0, color: top },
      { offset: 1, color: bottom },
    ],
    textureSpace: 'local',
  });
}

/** Terrain specific little decorations scattered inside the hex (deterministic per variant). */
function drawDecor(g: Graphics, terrain: Terrain, cx: number, cy: number, variant: number): void {
  const rnd = seededRandom(terrain.length * 977 + variant * 131 + 7);
  const spot = (): [number, number] => {
    const a = rnd() * Math.PI * 2;
    const d = Math.sqrt(rnd()) * S * 0.7;
    return [cx + Math.cos(a) * d, cy + Math.sin(a) * d * 0.9];
  };
  switch (terrain) {
    case 'wood':
      for (let i = 0; i < 9; i++) {
        const [x, y] = spot();
        g.poly([x, y - 5, x + 3.5, y + 2, x - 3.5, y + 2]).fill({ color: 0x0f3d1d, alpha: 0.28 });
      }
      break;
    case 'brick':
      for (let i = 0; i < 8; i++) {
        const [x, y] = spot();
        g.roundRect(x - 4, y - 2, 8, 4, 1).fill({ color: 0x5e2418, alpha: 0.22 });
      }
      break;
    case 'wool':
      for (let i = 0; i < 10; i++) {
        const [x, y] = spot();
        g.circle(x, y, 2 + rnd() * 2).fill({ color: 0xffffff, alpha: 0.16 });
      }
      break;
    case 'grain':
      for (let i = -3; i <= 3; i++) {
        g.moveTo(cx - 34, cy + i * 9 + 4)
          .lineTo(cx + 34, cy + i * 9 - 8)
          .stroke({ color: 0x8a6414, alpha: 0.16, width: 2 });
      }
      break;
    case 'ore':
      for (let i = 0; i < 6; i++) {
        const [x, y] = spot();
        g.poly([x, y - 7, x + 6, y + 4, x - 6, y + 4]).fill({ color: 0x2d3540, alpha: 0.2 });
      }
      break;
    case 'desert':
      for (let i = 0; i < 4; i++) {
        const y = cy - 20 + i * 13;
        g.moveTo(cx - 26, y)
          .quadraticCurveTo(cx - 8, y - 6, cx + 4, y)
          .quadraticCurveTo(cx + 16, y + 6, cx + 28, y)
          .stroke({ color: 0xa8864a, alpha: 0.28, width: 1.6 });
      }
      break;
    case 'sea': {
      for (let i = 0; i < 4; i++) {
        const [x, y] = spot();
        g.moveTo(x - 7, y)
          .quadraticCurveTo(x - 3.5, y - 3.5, x, y)
          .quadraticCurveTo(x + 3.5, y + 3.5, x + 7, y)
          .stroke({ color: 0xffffff, alpha: 0.16, width: 1.4 });
      }
      break;
    }
  }
}

function makeTile(renderer: Renderer, terrain: Terrain, variant: number): Texture {
  const st = TERRAIN_STYLE[terrain];
  const cx = TILE_W / 2;
  const cy = TILE_H / 2;
  const root = new Container();
  const g = new Graphics();
  g.poly(hexPoints(cx, cy, S + 0.7)).fill(gradient(st.top, st.bottom));
  // soft light from the top left, then darker edges (inner vignette)
  g.poly(hexPoints(cx, cy, S + 0.7)).fill(
    new FillGradient({
      type: 'radial',
      center: { x: 0.36, y: 0.28 },
      innerRadius: 0,
      outerCenter: { x: 0.36, y: 0.28 },
      outerRadius: 0.85,
      colorStops: [
        { offset: 0, color: 'rgba(255,255,255,0.24)' },
        { offset: 1, color: 'rgba(255,255,255,0)' },
      ],
      textureSpace: 'local',
    }),
  );
  for (const [inset, alpha] of [
    [2, 0.16],
    [5, 0.09],
    [8.5, 0.05],
  ] as const) {
    g.poly(hexPoints(cx, cy, S - inset)).stroke({ color: st.edge, alpha, width: 4 });
  }
  drawDecor(g, terrain, cx, cy, variant);
  if (terrain === 'sea') {
    g.poly(hexPoints(cx, cy, S - 0.5)).stroke({ color: 0xffffff, alpha: 0.07, width: 1 });
  } else {
    // soft bevel: light inner rim, dark outer outline
    g.poly(hexPoints(cx, cy, S - 3.5)).stroke({ color: 0xffffff, alpha: 0.22, width: 1.6 });
    g.poly(hexPoints(cx, cy, S - 0.4)).stroke({ color: st.edge, alpha: 0.7, width: 1.8 });
    drawIllustration(g, terrain, cx, cy - 13);
  }
  root.addChild(g);
  return bake(renderer, root, TILE_W, TILE_H);
}

const TOKEN_R = 14.5;
const TOKEN_SIZE = 36;

function makeToken(renderer: Renderer, n: number): Texture {
  const c = TOKEN_SIZE / 2;
  const hot = n === 6 || n === 8;
  const root = new Container();
  const g = new Graphics();
  g.circle(c + 0.8, c + 1.4, TOKEN_R).fill({ color: 0x000000, alpha: 0.28 });
  g.circle(c, c, TOKEN_R).fill(COLOURS.paper).stroke({ color: 0x5a4020, width: 1.6 });
  g.circle(c, c, TOKEN_R - 1.6).fill({ color: 0xe3d3a6, alpha: 0.55 });
  g.circle(c, c - 0.5, TOKEN_R - 2.6).fill(0xfaf2da);
  g.circle(c, c, TOKEN_R - 2.6).stroke({ color: 0x6b4f2a, alpha: 0.3, width: 0.8 });
  g.ellipse(c - 2, c - 8, 8, 3.6).fill({ color: 0xffffff, alpha: 0.5 });
  const pips = 6 - Math.abs(7 - n);
  const pipColour = hot ? COLOURS.hot : 0x3a2f22;
  for (let i = 0; i < pips; i++) {
    g.circle(c + (i - (pips - 1) / 2) * 3.3, c + 8.3, 1.25).fill(pipColour);
  }
  root.addChild(g);
  const label = new Text({
    text: String(n),
    style: {
      fontFamily: TEXT_FONT,
      fontWeight: '800',
      fontSize: n >= 10 ? 14 : 16,
      fill: hot ? COLOURS.hot : 0x2b2118,
    },
  });
  label.anchor.set(0.5);
  label.position.set(c, c - 2.2);
  root.addChild(label);
  return bake(renderer, root, TOKEN_SIZE, TOKEN_SIZE);
}

function makeDim(renderer: Renderer): Texture {
  const cx = TILE_W / 2;
  const cy = TILE_H / 2;
  const g = new Graphics();
  g.poly(hexPoints(cx, cy, S + 0.9)).fill({ color: COLOURS.fogDim, alpha: 0.55 });
  const root = new Container();
  root.addChild(g);
  return bake(renderer, root, TILE_W, TILE_H);
}

/** Dark parchment: warm brown with speckles and a few fibres, drawn on a 2D canvas. */
function makeParchment(): Texture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return Texture.WHITE;
  ctx.fillStyle = '#2a2219';
  ctx.fillRect(0, 0, size, size);
  const rnd = seededRandom(1234);
  for (let i = 0; i < 1400; i++) {
    const v = rnd();
    ctx.fillStyle = v < 0.5 ? 'rgba(255,230,180,0.045)' : 'rgba(0,0,0,0.12)';
    const r = 1 + rnd() * 3.5;
    ctx.beginPath();
    ctx.arc(rnd() * size, rnd() * size, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.strokeStyle = 'rgba(255,230,180,0.05)';
  ctx.lineWidth = 1;
  for (let i = 0; i < 40; i++) {
    const x = rnd() * size;
    const y = rnd() * size;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + (rnd() - 0.5) * 40, y + (rnd() - 0.5) * 40);
    ctx.stroke();
  }
  return Texture.from(canvas);
}

export function buildTextures(renderer: Renderer): BoardTextures {
  const terrains = Object.keys(TERRAIN_STYLE) as Terrain[];
  const tiles = {} as Record<Terrain, Texture[]>;
  for (const t of terrains) {
    const variants = t === 'sea' ? SEA_VARIANTS : t === 'wood' || t === 'wool' ? 2 : 1;
    tiles[t] = Array.from({ length: variants }, (_, i) => makeTile(renderer, t, i));
  }
  const tokens: Record<number, Texture> = {};
  for (const n of [2, 3, 4, 5, 6, 8, 9, 10, 11, 12]) tokens[n] = makeToken(renderer, n);
  return { tiles, tokens, dim: makeDim(renderer), parchment: makeParchment() };
}

export function destroyTextures(tex: BoardTextures): void {
  for (const list of Object.values(tex.tiles)) for (const t of list) t.destroy(true);
  for (const t of Object.values(tex.tokens)) t.destroy(true);
  tex.dim.destroy(true);
  tex.parchment.destroy(true);
  destroyFoam();
}
