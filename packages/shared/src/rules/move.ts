// Rules module: move
// Movement of unit stacks along vertices and edges, ambush, split and merge.
// Owns commands: move
// Export your handlers in the `handlers` map below; rules/index.ts merges all modules and throws
// on start-up if two modules claim the same command.
import type { HandlerMap } from './types';

export const handlers: HandlerMap = {};
