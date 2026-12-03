// Rules module: recruit
// Recruiting land units and building ships (supply and fleet caps).
// Owns commands: recruit
// Export your handlers in the `handlers` map below; rules/index.ts merges all modules and throws
// on start-up if two modules claim the same command.
import type { HandlerMap } from './types';

export const handlers: HandlerMap = {};
