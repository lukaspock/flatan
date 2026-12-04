// Pure helpers that turn a PlayerView into the facts the UI needs. No React, no network.
import { RES_EMOJI } from './emoji';
import {
  isCityOrAbove,
  LAND_UNITS,
  RESOURCES,
  SHIP_UNITS,
  balance,
  bagHas,
  bagTotal,
  legalActions,
  verticesOfHex,
  type Bag,
  type Command,
  type LegalAction,
  type PlayerId,
  type PlayerView,
  type PublicPlayer,
  type Res,
  type Selection,
  type UnitType,
} from '@catan/shared';
import { upgradeRows } from './structures';
import { t } from './text';

export const playerById = (view: PlayerView, id: PlayerId): PublicPlayer | undefined =>
  view.players.find((p) => p.id === id);

export const activePlayerOf = (view: PlayerView) => playerById(view, view.turn.activePlayer);
export const meOf = (view: PlayerView) => playerById(view, view.me);
export const isMyTurn = (view: PlayerView) => view.turn.activePlayer === view.me;

export const canRoll = (view: PlayerView) =>
  !view.winner && isMyTurn(view) && view.turn.phase === 'roll';
export const canEndTurn = (view: PlayerView) =>
  !view.winner && isMyTurn(view) && view.turn.phase === 'main';
export const isRobberPhase = (view: PlayerView) =>
  !view.winner && isMyTurn(view) && view.turn.phase === 'robber';
export const isMySetupStep = (view: PlayerView) =>
  !view.winner && view.setup !== undefined && view.setup.activePlayer === view.me;
export const canBuildNow = (view: PlayerView) =>
  !view.winner && isMyTurn(view) && view.turn.phase === 'main';

export const handSize = (view: PlayerView) => bagTotal(view.hand);

/** Cards a player would lose on a 7: half, rounded down, only above the threshold (Plan 8.3). */
export function cardsLostOnSeven(cards: number): number {
  return cards > balance.discardThreshold ? Math.floor(cards / 2) : 0;
}

/** Bank ratio from the view: 3:1 when I own a port city, else 4:1 (Plan 8.9). */
export function bankRatioFor(view: PlayerView): number {
  const hasPort = Object.values(view.structures).some((s) => s.owner === view.me && s.port);
  return hasPort ? balance.portRatio : balance.bankRatio;
}

/**
 * trade:accept for the open offer. When the server sends an offer id (view.tradeOffer.id) it is
 * passed along as `offerId`, so a late click can never accept a newer offer by mistake. Written
 * against a local type so it compiles whether or not shared declares the field yet.
 */
export function acceptCommand(view: PlayerView): Command {
  const id = (view.tradeOffer as { id?: number } | undefined)?.id;
  return (
    id === undefined ? { type: 'trade:accept' } : { type: 'trade:accept', offerId: id }
  ) as Command;
}

export const affordable = (view: PlayerView, cost: Bag) => bagHas(view.hand, cost);

export function describeBag(bag: Bag): string {
  const parts = RESOURCES.filter((r) => (bag[r] ?? 0) > 0).map((r) => `${bag[r]} ${resLabel(r)}`);
  return parts.length > 0 ? parts.join(', ') : t('menu.free');
}

export const resName = (r: Res) => t(`res.${r}`);
/** Name with its emoji in front, for lists and menus (aria labels keep the plain name). */
export const resLabel = (r: Res) => `${RES_EMOJI[r]} ${resName(r)}`;
export const unitName = (u: UnitType) => t(`unit.${u}`);

/** Players (other than me) who own a structure on one of the hex's corners. */
export function victimsAtHex(view: PlayerView, hexId: string): PublicPlayer[] {
  const owners = new Set<PlayerId>();
  for (const v of verticesOfHex(hexId)) {
    const s = view.structures[v];
    if (s && s.owner !== view.me) owners.add(s.owner);
  }
  return view.players.filter((p) => owners.has(p.id) && p.cardCount > 0);
}

/** True when the hex is land the robber may be moved to as far as this client can tell. */
export function isRobberTarget(view: PlayerView, hexId: string): boolean {
  const hex = view.explored[hexId];
  return !!hex && hex.terrain !== 'sea' && hexId !== view.robber;
}

// ---------- action lists ----------

/** What a menu entry means: which command it sends for a given target. */
export type BuildKind =
  | 'road'
  | 'settlement'
  | 'villagePort'
  | 'villageFortress'
  | 'villageTrade'
  | 'villageGathering'
  | 'city'
  | 'capital';

const VILLAGE_KIND_ARCHETYPE = {
  villagePort: 'port',
  villageFortress: 'fortress',
  villageTrade: 'trade',
  villageGathering: 'gathering',
} as const;

export interface BuildItem {
  kind: BuildKind;
  /** Selection kind it applies to. */
  target: 'vertex' | 'edge';
  cost: Bag;
}

export const BUILD_ITEMS: BuildItem[] = [
  { kind: 'road', target: 'edge', cost: balance.costs.road },
  { kind: 'settlement', target: 'vertex', cost: balance.costs.settlement },
];
export const UPGRADE_ITEMS: BuildItem[] = [
  { kind: 'villagePort', target: 'vertex', cost: balance.costs.village },
  { kind: 'villageFortress', target: 'vertex', cost: balance.costs.village },
  { kind: 'villageTrade', target: 'vertex', cost: balance.costs.village },
  { kind: 'villageGathering', target: 'vertex', cost: balance.costs.village },
  { kind: 'city', target: 'vertex', cost: balance.costs.city },
  { kind: 'capital', target: 'vertex', cost: balance.costs.capital },
];

export function buildCommand(kind: BuildKind, id: string): Command {
  switch (kind) {
    case 'road':
      return { type: 'build:road', edge: id };
    case 'settlement':
      return { type: 'build:settlement', vertex: id };
    case 'city':
      return { type: 'upgrade:city', vertex: id };
    case 'capital':
      return { type: 'upgrade:capital', vertex: id };
    default:
      return { type: 'upgrade:village', vertex: id, archetype: VILLAGE_KIND_ARCHETYPE[kind] };
  }
}

/** Units this player may recruit at a structure, by structure level and port (Plan 8.6). */
export function recruitableAt(view: PlayerView, vertex: string): { unit: UnitType; cost: Bag }[] {
  const s = view.structures[vertex];
  if (!s || s.owner !== view.me) return [];
  const out: UnitType[] = [];
  for (const u of LAND_UNITS) {
    const needsCity = u === 'cavalry' || u === 'siege';
    if (!needsCity || isCityOrAbove(s.kind)) out.push(u);
  }
  if (s.port) {
    for (const u of SHIP_UNITS) {
      if (u !== 'galleon' || isCityOrAbove(s.kind)) out.push(u);
    }
  }
  return out.map((unit) => ({ unit, cost: balance.costs[unit] }));
}

function labelWithCost(label: string, cost: Bag) {
  return `${label} (${describeBag(cost)})`;
}

/**
 * Actions for the current selection. Uses the shared legalActions() when it knows anything;
 * otherwise falls back to "everything that fits the selection, enabled by affordability" so the
 * UI stays usable while rules are still being written. The server re-validates every command.
 */
export function actionsFor(view: PlayerView, selection: Selection): LegalAction[] {
  if (!selection) return [];
  const fromRules = legalActions(view, selection);
  if (fromRules.length > 0) return fromRules;
  return fallbackActions(view, selection);
}

export function fallbackActions(view: PlayerView, selection: Selection): LegalAction[] {
  if (!selection) return [];
  const myTurnMain = canBuildNow(view);
  const gate = (cost: Bag): { enabled: boolean; reason?: string } => {
    if (!myTurnMain) return { enabled: false, reason: t('act.notYourTurn') };
    if (!affordable(view, cost)) return { enabled: false, reason: t('act.needAffordable') };
    return { enabled: true };
  };
  const out: LegalAction[] = [];

  if (isMySetupStep(view) && (selection.kind === 'vertex' || selection.kind === 'edge')) {
    const sub = view.setup?.sub;
    if (sub === 'settlement' && selection.kind === 'vertex') {
      out.push({
        command: { type: 'setup:place', vertex: selection.id },
        label: t('act.placeHere'),
        enabled: true,
      });
    }
    if (sub === 'road' && selection.kind === 'edge') {
      out.push({
        command: { type: 'setup:place', edge: selection.id },
        label: t('act.placeHere'),
        enabled: true,
      });
    }
    return out;
  }

  if (selection.kind === 'edge') {
    out.push({
      command: { type: 'build:road', edge: selection.id },
      label: labelWithCost(t('menu.road'), balance.costs.road),
      ...gate(balance.costs.road),
    });
  }

  if (selection.kind === 'vertex') {
    const s = view.structures[selection.id];
    if (!s) {
      out.push({
        command: { type: 'build:settlement', vertex: selection.id },
        label: labelWithCost(t('menu.settlement'), balance.costs.settlement),
        ...gate(balance.costs.settlement),
      });
    } else if (s.owner === view.me) {
      for (const row of upgradeRows(view, selection.id)) {
        out.push({
          command: row.command,
          label: labelWithCost(t(`menu.${row.id}`), row.cost),
          ...gate(row.cost),
        });
      }
      for (const { unit, cost } of recruitableAt(view, selection.id)) {
        out.push({
          command: { type: 'recruit', vertex: selection.id, unit, count: 1 },
          label: labelWithCost(`${t('menu.recruit')} ${unitName(unit)}`, cost),
          ...gate(cost),
        });
      }
    }
  }

  if (selection.kind === 'hex' && isRobberPhase(view) && isRobberTarget(view, selection.id)) {
    out.push({
      command: { type: 'robber:move', hex: selection.id },
      label: t('act.moveHere'),
      enabled: true,
    });
  }
  return out;
}
