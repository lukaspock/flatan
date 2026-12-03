// Rules module: upgrade
// Upgrades: city, port city, castle.
// Owns commands: upgrade:city,upgrade:port,upgrade:castle
// Export your handlers in the `handlers` map below; rules/index.ts merges all modules and throws
// on start-up if two modules claim the same command.
import type { HandlerMap } from './types';

export const handlers: HandlerMap = {};
