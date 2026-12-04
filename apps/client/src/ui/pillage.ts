// Pillage odds shown in the stack panel: one die (1-6) plus the stack's supply must reach the
// threshold. Display only; the server rolls the die (rules/combat.ts `pillage`).
export interface PillageOdds {
  /** Die roll needed (clamped to 1..6); 7 means it can never succeed. */
  needed: number;
  /** Chance of success, 0..1. */
  chance: number;
}

export function pillageOdds(supply: number, threshold: number): PillageOdds {
  const needed = Math.max(1, threshold - supply);
  const chance = Math.max(0, Math.min(6, 7 - needed)) / 6;
  return { needed: Math.min(needed, 7), chance };
}
