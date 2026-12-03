// Rules module: ships (Plan 8.5 to 8.8)
// Owns commands: load, unload, colonize. Also replaces the default ship hooks of
// units/hooks.ts, so recruit / move / attack with ships (shipyard, sailing, naval combat and
// bombardment) are implemented in rules/ships/navy.ts. Boarding, landing and colonies live in
// rules/ships/cargo.ts, shared helpers (berths, blockade, fleet cap) in rules/ships/shipUtils.ts.
import { handlers as cargoHandlers } from './ships/cargo';
import { attackFromSea, moveShips, recruitShip } from './ships/navy';
import { registerShipHooks } from './units/hooks';
import type { HandlerMap } from './types';

registerShipHooks({ recruit: recruitShip, move: moveShips, attack: attackFromSea });

export const handlers: HandlerMap = { ...cargoHandlers };
