// Colours and small colour helpers shared by the drawing code.
import { PLAYER_COLOURS } from '@catan/shared';
import type { Terrain } from '@catan/shared';

export interface TerrainStyle {
  top: number;
  bottom: number;
  edge: number;
  emoji: string;
}

export const TERRAIN_STYLE: Record<Terrain, TerrainStyle> = {
  wood: { top: 0x4a9a52, bottom: 0x1f5a30, edge: 0x123a1e, emoji: '🌲' },
  brick: { top: 0xe0805a, bottom: 0x9c4130, edge: 0x5e2418, emoji: '🧱' },
  wool: { top: 0xb4e272, bottom: 0x6fb046, edge: 0x3f6e2a, emoji: '🐑' },
  grain: { top: 0xf7dc78, bottom: 0xd9a932, edge: 0x8a6414, emoji: '🌾' },
  ore: { top: 0xa9b3c1, bottom: 0x5d6877, edge: 0x353d49, emoji: '⛰️' },
  desert: { top: 0xf3e2ae, bottom: 0xd5b676, edge: 0x8d7340, emoji: '🌵' },
  sea: { top: 0x3b8bc4, bottom: 0x1d5a92, edge: 0x15446f, emoji: '' },
};

export const EMOJI_FONT = '"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';
export const TEXT_FONT = 'system-ui,"Segoe UI",Roboto,sans-serif';

export const COLOURS = {
  parchment: 0x2a2219,
  parchmentSpeck: 0x3b3023,
  fogDim: 0x121a2e,
  hint: 0x7dff9c,
  hintPath: 0xfff1a8,
  selection: 0xffd23f,
  hover: 0xffffff,
  ink: 0x1d1a16,
  paper: 0xf6ecd0,
  hot: 0xc0392b,
  attack: 0xff5a4d,
} as const;

/** "#rrggbb" or "#rgb" to 0xrrggbb. Falls back to grey on bad input. */
export function parseColour(css: string): number {
  let s = css.trim().replace(/^#/, '');
  if (s.length === 3) s = s.replace(/(.)/g, '$1$1');
  const n = Number.parseInt(s, 16);
  return Number.isFinite(n) && s.length === 6 ? n : 0x888888;
}

/** Multiply every channel by `f` (f < 1 darkens, f > 1 lightens up to white). */
export function shade(colour: number, f: number): number {
  const ch = (c: number) => Math.max(0, Math.min(255, Math.round(c * f)));
  return (ch((colour >> 16) & 255) << 16) | (ch((colour >> 8) & 255) << 8) | ch(colour & 255);
}

/** Marker shape index of a player: by colour palette position, else by seat. */
export function shapeIndex(colour: string, seat: number): number {
  const i = PLAYER_COLOURS.indexOf(colour as (typeof PLAYER_COLOURS)[number]);
  return i >= 0 ? i : seat % 8;
}

/** Tiny deterministic hash (FNV-1a) -> unsigned int. */
export function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Small seeded generator (mulberry32) for decorations. */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** True when the OS asks for less motion: camera tweens and pulsing outlines are switched off. */
export function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  );
}
