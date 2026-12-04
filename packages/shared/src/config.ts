// Typed view of config/balance.json. All costs, stats and map sizes come from here:
// never hard-code balance numbers in rules code.
import raw from '../../../config/balance.json';
import type { Bag, DevCardKind, LandUnit, ShipUnit } from './types';

/** Values that grow with the level of an archetype structure (not settlements). */
export type PerLevel = { village: number; city: number; capital: number };
interface StructureStats {
  defense: number;
  vision: number;
  supply: number;
  vp: number;
  production: number;
}

export interface UnitStats {
  atk: number;
  def: number;
  mp: number;
  vision: number;
  supply?: number; // land units only
  structureMult?: number; // siege
  cargoSupply?: number; // transport
}

export type CostKey = 'road' | 'settlement' | 'village' | 'city' | 'capital' | LandUnit | ShipUnit;

export interface BalanceConfig {
  victoryPointsTarget: number;
  turnSeconds: number;
  discardThreshold: number;
  bankRatio: number;
  portRatio: number;
  startKit: Bag & { units: Array<LandUnit | ShipUnit> };
  costs: Record<CostKey, Bag>;
  units: Record<LandUnit | ShipUnit, UnitStats>;
  structures: {
    settlement: StructureStats;
    village: StructureStats;
    city: StructureStats;
    capital: StructureStats;
  };
  archetypes: {
    port: { visionBonus: number; fleetCap: PerLevel; capitalBankRatio: number };
    /** `defense` replaces the structure's own defence; siege engines are needed from `siegeFrom`. */
    fortress: {
      defense: PerLevel;
      supplyBonus: PerLevel;
      visionBonus: number;
      siegeFrom: 'village' | 'city' | 'capital';
    };
    /** protectedCards: cards the robber cannot touch. devCardDraw: cards drawn, best one is kept. */
    trade: { protectedCards: PerLevel; devCardDraw: PerLevel };
    gathering: { production: PerLevel };
  };
  combat: {
    loserLossRatio: number;
    amphibiousMult: number;
    pillageThreshold: number;
    terrainBonus: { hills: number; mountains: number; wood: number };
    /** Winner loses floor(units x enemyRollShare x winnerLossFactor). */
    winnerLossFactor: number;
    /** Attack multiplier of ships bombarding a coastal structure (damage to the garrison only). */
    bombardMult: number;
    /** counters[attackerType][enemyType] = multiplier; missing pairs count as 1. */
    counters: Partial<Record<LandUnit, Partial<Record<LandUnit, number>>>>;
    largestArmy: { minSupply: number; vp: number };
    /** Master of the Seas: strictly the most warship value, at least `minValue` (Plan 8.11). */
    masterOfTheSeas: {
      minValue: number;
      vp: number;
      warshipValue: Partial<Record<ShipUnit, number>>;
    };
  };
  ships: {
    /** Movement points of one step over a sea edge. */
    stepCost: number;
    /** Movement points of the ship when units disembark. */
    unloadCost: number;
    /** Cards per active trade route at the start of the owner's turn. */
    routeIncome: number;
  };
  devCards: {
    /** Price of one card from the deck. */
    cost: Bag;
    /** Cards of each kind in a fresh deck. scoutParty is left out when fog is off. */
    deck: Record<DevCardKind, number>;
    /** Card kinds from most to least valuable (a Trade structure keeps the best card it draws). */
    quality: DevCardKind[];
    /** Cards a player may play in one turn. */
    maxPlayPerTurn: number;
    /** Victory points of one victoryPoint card (counted secretly until the game ends). */
    victoryPointValue: number;
    /** scoutParty: hexes within this distance of the chosen (explored) hex become explored. */
    scoutRadius: number;
    /** seaChart: extra movement points added to every own stack that contains ships. */
    seaChartMp: number;
    /** yearOfPlenty: resources taken from the bank. */
    plentyCount: number;
  };
  map: {
    bySize: Array<{ maxPlayers: number; radius: number }>;
    minSeaGap: number;
    homeIslandHexes: [number, number];
    neutralIslandHexes: [number, number];
    neutralIslandsPerPlayer: number;
    /** Size range of the few very large neutral islands. */
    largeIslandHexes: [number, number];
    /** How many large islands a board has (first row that fits the player count). */
    largeIslandsBySize: Array<{ maxPlayers: number; count: number }>;
  };
}

export const balance = raw as unknown as BalanceConfig;
