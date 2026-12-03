// Rules module: robber
// Robber: moving it and stealing, discarding on a 7.
// Owns commands: robber:move
// Export your handlers in the `handlers` map below; rules/index.ts merges all modules and throws
// on start-up if two modules claim the same command.
import type { HandlerMap } from './types';

export const handlers: HandlerMap = {};
