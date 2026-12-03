// Tiny helpers for resource bags (hands, costs, trades). All pure: they return new bags.
import { RESOURCES, type Bag, type Res } from './types';

export function bagGet(bag: Bag, res: Res): number {
  return bag[res] ?? 0;
}

export function bagTotal(bag: Bag): number {
  return RESOURCES.reduce((sum, r) => sum + bagGet(bag, r), 0);
}

export function bagAdd(a: Bag, b: Bag): Bag {
  const out: Bag = {};
  for (const r of RESOURCES) {
    const n = bagGet(a, r) + bagGet(b, r);
    if (n !== 0) out[r] = n;
  }
  return out;
}

/** a - b. Can go negative: check bagHas first when paying a cost. */
export function bagSub(a: Bag, b: Bag): Bag {
  const out: Bag = {};
  for (const r of RESOURCES) {
    const n = bagGet(a, r) - bagGet(b, r);
    if (n !== 0) out[r] = n;
  }
  return out;
}

/** True when `have` covers `need` in every resource. */
export function bagHas(have: Bag, need: Bag): boolean {
  return RESOURCES.every((r) => bagGet(have, r) >= bagGet(need, r));
}
