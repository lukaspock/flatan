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
  isCityOrAbove,
  structureFleetCap,
  supplyOfStructure,
  ARCHETYPES,
  type Archetype,
  type Command,
  type StructureKind,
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
    cap += supplyOfStructure(s, config);
  }
  let used = 0;
  for (const stack of ownStacks(view))
    used += supplyOf(stack.units, config) + supplyOf(stack.cargo, config);
  return { used, cap };
}

/** Ships against the fleet cap of my port cities (3 each). */
export function fleetMeter(view: PlayerView, config: BalanceConfig = balance): Meter {
  let cap = 0;
  for (const s of Object.values(view.structures)) {
    if (s.owner === view.me) cap += structureFleetCap(s, config);
  }
  let used = 0;
  for (const stack of ownStacks(view)) {
    for (const u of SHIP_UNITS) used += stack.units[u] ?? 0;
  }
  return { used, cap };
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
  /** This kind of building can never make the unit (needs a city / a port): hidden in menus. */
  locked: boolean;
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
    let locked = false;
    if (unit === 'cavalry' || unit === 'siege') {
      if (!isCityOrAbove(s.kind)) {
        reason = t('recruit.needsCity');
        locked = true;
      }
    } else if (isShip) {
      if (!s.port) {
        reason = t('recruit.needsPort');
        locked = true;
      } else if (unit === 'galleon' && !isCityOrAbove(s.kind)) {
        reason = t('recruit.needsPortCity');
        locked = true;
      }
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
      ? { unit, cost, enabled: true, locked }
      : { unit, cost, enabled: false, reason, locked };
  });
}

export type UpgradeId =
  'villagePort' | 'villageFortress' | 'villageTrade' | 'villageGathering' | 'city' | 'capital';

export interface UpgradeRow {
  /** Stable key, also the i18n suffix of the label (`menu.<id>`). */
  id: UpgradeId;
  command: Command;
  cost: Bag;
  /** Already built here: shown as a done tick, not as a button. */
  done: boolean;
  enabled: boolean;
  reason?: string;
  /** What the upgrade gives, one short sentence. */
  perk: string;
}

const VILLAGE_ID = {
  port: 'villagePort',
  fortress: 'villageFortress',
  trade: 'villageTrade',
  gathering: 'villageGathering',
} as const satisfies Record<Archetype, string>;

function perkFor(archetype: Archetype, config: BalanceConfig): string {
  const a = config.archetypes;
  switch (archetype) {
    case 'port':
      return t('upgrade.perk.villagePort', {
        v: a.port.fleetCap.village,
        c: a.port.fleetCap.city,
        k: a.port.fleetCap.capital,
      });
    case 'fortress':
      return t('upgrade.perk.villageFortress', {
        v: a.fortress.defense.village,
        c: a.fortress.defense.city,
        k: a.fortress.defense.capital,
      });
    case 'trade':
      return t('upgrade.perk.villageTrade', {
        v: a.trade.protectedCards.village,
        c: a.trade.protectedCards.city,
        k: a.trade.protectedCards.capital,
        dc: a.trade.devCardDraw.city,
        dk: a.trade.devCardDraw.capital,
      });
    case 'gathering':
      return t('upgrade.perk.villageGathering', {
        v: a.gathering.production.village,
        c: a.gathering.production.city,
        k: a.gathering.production.capital,
      });
  }
}

/** The next step of the ladder for one own structure, with prerequisites in plain language. */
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
    id: UpgradeId,
    command: Command,
    cost: Bag,
    prerequisite: string | undefined,
    perk: string,
  ): UpgradeRow => {
    const reason = prerequisite ?? wait ?? missingResources(view.hand, cost);
    return {
      id,
      command,
      cost,
      done: false,
      enabled: reason === undefined,
      perk,
      ...(reason ? { reason } : {}),
    };
  };
  if (s.kind === 'settlement') {
    return ARCHETYPES.map((archetype) =>
      row(
        VILLAGE_ID[archetype],
        { type: 'upgrade:village', vertex, archetype },
        config.costs.village,
        archetype === 'port' && !coastal ? t('upgrade.needsCoast') : undefined,
        perkFor(archetype, config),
      ),
    );
  }
  if (s.kind === 'village') {
    return [
      row(
        'city',
        { type: 'upgrade:city', vertex },
        config.costs.city,
        undefined,
        t('upgrade.perk.city'),
      ),
    ];
  }
  if (s.kind === 'city') {
    const hasCapital = Object.values(view.structures).some(
      (o) => o.owner === view.me && o.kind === 'capital',
    );
    return [
      row(
        'capital',
        { type: 'upgrade:capital', vertex },
        config.costs.capital,
        hasCapital ? t('upgrade.oneCapital') : undefined,
        t('upgrade.perk.capital'),
      ),
    ];
  }
  return [];
}

export const ARCHETYPE_ICON: Record<Archetype, string> = {
  port: '⚓',
  fortress: '🛡️',
  trade: '🪙',
  gathering: '🌾',
};

/** Level order of the ladder, for the progress bar. */
export const LADDER: readonly StructureKind[] = ['settlement', 'village', 'city', 'capital'];

/** "3 / 4 / 5": the archetype's value at village, city and capital. */
export function archetypeTriple(archetype: Archetype, config: BalanceConfig = balance): string {
  const a = config.archetypes;
  const pick = (p: { village: number; city: number; capital: number }) =>
    `${p.village} / ${p.city} / ${p.capital}`;
  switch (archetype) {
    case 'port':
      return pick(a.port.fleetCap);
    case 'fortress':
      return pick(a.fortress.defense);
    case 'trade':
      return pick(a.trade.protectedCards);
    case 'gathering':
      return `+${a.gathering.production.village} / +${a.gathering.production.city} / +${a.gathering.production.capital}`;
  }
}

/** What the archetype does at exactly this level, in one sentence. */
export function archetypeNow(
  archetype: Archetype,
  kind: StructureKind,
  config: BalanceConfig = balance,
): string {
  const a = config.archetypes;
  const lv = kind === 'settlement' ? 'village' : kind;
  switch (archetype) {
    case 'port':
      return t('archetype.now.port', { n: a.port.fleetCap[lv] });
    case 'fortress':
      return t('archetype.now.fortress', { n: a.fortress.defense[lv] });
    case 'trade':
      return t('archetype.now.trade', {
        n: a.trade.protectedCards[lv],
        d: a.trade.devCardDraw[lv],
      });
    case 'gathering':
      return t('archetype.now.gathering', { n: a.gathering.production[lv] });
  }
}

/** The plain stats line of one building level (same numbers as the Help table). */
export function levelLine(kind: StructureKind, config: BalanceConfig = balance): string {
  const s = config.structures[kind];
  return t(`rules.fx.${kind}`, { vp: s.vp, supply: s.supply, vision: s.vision });
}
