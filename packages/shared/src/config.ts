// Typed view of config/balance.json. All costs, stats and map sizes come from here:
// never hard-code balance numbers in rules code.
import raw from '../../../config/balance.json';
import type { Bag, LandUnit, ShipUnit } from './types';

export interface UnitStats {
  atk: number;
  def: number;
  mp: number;
  vision: number;
  supply?: number; // land units only
  structureMult?: number; // siege
  cargoSupply?: number; // transport
}

export type CostKey = 'road' | 'settlement' | 'city' | 'port' | 'castle' | LandUnit | ShipUnit;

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
    settlement: { defense: number; vision: number; supply: number; vp: number; production: number };
    city: { defense: number; vision: number; supply: number; vp: number; production: number };
    port: { visionBonus: number; fleetCap: number };
    castle: { defense: number; vision: number; supplyBonus: number; vpBonus: number };
  };
  combat: {
    loserLossRatio: number;
    amphibiousMult: number;
    pillageThreshold: number;
    terrainBonus: { hills: number; mountains: number; wood: number };
  };
  map: {
    bySize: Array<{ maxPlayers: number; radius: number }>;
    minSeaGap: number;
    homeIslandHexes: [number, number];
    neutralIslandHexes: [number, number];
    neutralIslandsPerPlayer: number;
  };
}

export const balance = raw as unknown as BalanceConfig;
