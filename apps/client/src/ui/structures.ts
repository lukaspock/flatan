// Facts for the recruit and upgrade menus of one own structure: what each entry costs, whether it
// can be done right now and, when it cannot, a plain-language reason. Pure (PlayerView in, rows
// out). The server re-validates everything; these rows only decide what the buttons say.
import {
  LAND_UNITS,
  RESOURCES,
  SHIP_UNITS,
  balance,
  bagGet,
  hexesOfVertex,
  type Bag,
  type BalanceConfig,
  type PlayerView,
  type Structure,
  type UnitType,
  type VertexId,
} from '@catan/shared';
import { resName } from './derive';
import { ownStacks, supplyOf } from './moves';
import { t } from './text';

export interface Meter {
  used: number;
  cap: number;
}

/** Supply (land units) against what my buildings provide (Plan 8.6). */
export function supplyMeter(view: PlayerView, config: BalanceConfig = balance): Meter {
  let cap = 0;
  for (const s of Object.values(view.structures)) {
    if (s.owner !== view.me) continue;
    cap += config.structures[s.kind].supply + (s.castle ? config.structures.castle.supplyBonus : 0);
  }
  let used = 0;
  for (const stack of ownStacks(view))
    used += supplyOf(stack.units, config) + supplyOf(stack.cargo, config);
  return { used, cap };
}

/** Ships against the fleet cap of my port cities (3 each). */
export function fleetMeter(view: PlayerView, config: BalanceConfig = balance): Meter {
  const ports = Object.values(view.structures).filter((s) => s.owner === view.me && s.port).length;
  let used = 0;
  for (const stack of ownStacks(view)) {
    for (const u of SHIP_UNITS) used += stack.units[u] ?? 0;
  }
  return { used, cap: ports * config.structures.port.fleetCap };
}

/** "You need 1 more brick and 2 more ore." or undefined when the hand covers the cost. */
export function missingResources(hand: Bag, cost: Bag): string | undefined {
  const parts = RESOURCES.filter((r) => bagGet(cost, r) > bagGet(hand, r)).map(
    (r) => `${bagGet(cost, r) - bagGet(hand, r)} ${resName(r).toLowerCase()}`,
  );
  return parts.length === 0 ? undefined : t('menu.missing', { list: parts.join(', ') });
}

function turnProblem(view: PlayerView): string | undefined {
  if (view.turn.activePlayer !== view.me) return t('act.notYourTurn');
  if (view.turn.phase === 'roll') return t('act.rollFirst');
  if (view.turn.phase !== 'main') return t('stack.cannotNow');
  return undefined;
}

const scale = (cost: Bag, n: number): Bag =>
  Object.fromEntries(
    RESOURCES.filter((r) => bagGet(cost, r) > 0).map((r) => [r, bagGet(cost, r) * n]),
  );

export interface RecruitRow {
  unit: UnitType;
  /** Cost of ONE unit. */
  cost: Bag;
  enabled: boolean;
  /** Plain-language reason when `enabled` is false. */
  reason?: string;
}

/** Every unit type with its requirement check for recruiting `count` of them at `vertex`. */
export function recruitRows(
  view: PlayerView,
  vertex: VertexId,
  count = 1,
  config: BalanceConfig = balance,
): RecruitRow[] {
  const s: Structure | undefined = view.structures[vertex];
  if (!s || s.owner !== view.me) return [];
  const supply = supplyMeter(view, config);
  const fleet = fleetMeter(view, config);
  const wait = turnProblem(view);
  return [...LAND_UNITS, ...SHIP_UNITS].map((unit) => {
    const cost = config.costs[unit];
    const isShip = (SHIP_UNITS as readonly UnitType[]).includes(unit);
    let reason: string | undefined;
    if (unit === 'cavalry' || unit === 'siege') {
      if (s.kind !== 'city') reason = t('recruit.needsCity');
    } else if (isShip) {
      if (!s.port) reason = t('recruit.needsPort');
      else if (unit === 'galleon' && s.kind !== 'city') reason = t('recruit.needsPortCity');
    }
    reason ??= wait;
    reason ??= missingResources(view.hand, scale(cost, count));
    if (reason === undefined && !isShip) {
      const need = (config.units[unit].supply ?? 0) * count;
      if (supply.used + need > supply.cap) {
        reason = t('recruit.supplyFull', { used: supply.used, cap: supply.cap });
      }
    }
    if (reason === undefined && isShip && fleet.used + count > fleet.cap) {
      reason = t('recruit.fleetFull', { used: fleet.used, cap: fleet.cap });
    }
    return reason === undefined
      ? { unit, cost, enabled: true }
      : { unit, cost, enabled: false, reason };
  });
}

export type UpgradeKind = 'city' | 'port' | 'castle';

export interface UpgradeRow {
  kind: UpgradeKind;
  cost: Bag;
  /** Already built here: shown as a done tick, not as a button. */
  done: boolean;
  enabled: boolean;
  reason?: string;
  /** What the upgrade gives, one short sentence. */
  perk: string;
}

/** City, port city and castle for one own structure, with the prerequisites in plain language. */
export function upgradeRows(
  view: PlayerView,
  vertex: VertexId,
  config: BalanceConfig = balance,
): UpgradeRow[] {
  const s = view.structures[vertex];
  if (!s || s.owner !== view.me) return [];
  const coastal = hexesOfVertex(vertex).some((h) => view.explored[h]?.terrain === 'sea');
  const wait = turnProblem(view);
  const row = (
    kind: UpgradeKind,
    done: boolean,
    prerequisite: string | undefined,
    perk: string,
  ): UpgradeRow => {
    const cost = config.costs[kind];
    const reason = done ? undefined : (prerequisite ?? wait ?? missingResources(view.hand, cost));
    return {
      kind,
      cost,
      done,
      enabled: !done && reason === undefined,
      perk,
      ...(reason ? { reason } : {}),
    };
  };
  return [
    row('city', s.kind === 'city', undefined, t('upgrade.perk.city')),
    row(
      'port',
      s.port,
      coastal ? undefined : t('upgrade.needsCoast'),
      t('upgrade.perk.port', { cap: config.structures.port.fleetCap }),
    ),
    row(
      'castle',
      s.castle,
      s.kind === 'city' ? undefined : t('upgrade.needsCity'),
      t('upgrade.perk.castle'),
    ),
  ];
}
