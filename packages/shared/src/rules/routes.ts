// Rules module: routes
// Trade routes for trade ships.
// Owns commands: route:assign
// Export your handlers in the `handlers` map below; rules/index.ts merges all modules and throws
// on start-up if two modules claim the same command.
import type { HandlerMap } from './types';

export const handlers: HandlerMap = {};
