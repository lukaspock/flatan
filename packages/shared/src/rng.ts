// Seeded PRNG (mulberry32). The whole generator state is one 32-bit number, so it can live in
// GameState.rngState and a game can be replayed from "seed + command log".
//
// Every function takes an Rng handle and ADVANCES it (handle.state changes). Handlers get a
// handle from ctx.rng; applyCommand writes the final state back into the game state.

export interface Rng {
  state: number;
}

export function makeRng(seed: number): Rng {
  return { state: seed >>> 0 };
}

/** Float in [0, 1). */
export function nextFloat(rng: Rng): number {
  rng.state = (rng.state + 0x6d2b79f5) >>> 0;
  let t = rng.state;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/** Integer in [0, maxExclusive). */
export function nextInt(rng: Rng, maxExclusive: number): number {
  return Math.floor(nextFloat(rng) * maxExclusive);
}

/** One die roll, 1..sides (default 6). */
export function rollDie(rng: Rng, sides = 6): number {
  return nextInt(rng, sides) + 1;
}

/** Returns a shuffled COPY (Fisher-Yates). The input array is left alone. */
export function shuffle<T>(rng: Rng, items: readonly T[]): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = nextInt(rng, i + 1);
    [out[i], out[j]] = [out[j] as T, out[i] as T];
  }
  return out;
}

/** Random element. Throws on an empty array (caller bug). */
export function pick<T>(rng: Rng, items: readonly T[]): T {
  if (items.length === 0) throw new Error('pick() called with an empty list');
  return items[nextInt(rng, items.length)] as T;
}
