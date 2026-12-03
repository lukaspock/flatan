// Rules module: setup
// Setup phase: snake-order placement of the two starting settlements and roads (setup:place), beacon, starting kit.
// Owns commands: setup:place
// Export your handlers in the `handlers` map below; rules/index.ts merges all modules and throws
// on start-up if two modules claim the same command.
import type { HandlerMap } from './types';

export const handlers: HandlerMap = {};
