// Rules module: build
// Building roads and settlements (cost, distance rule, connection rule).
// Owns commands: build:road,build:settlement
// Export your handlers in the `handlers` map below; rules/index.ts merges all modules and throws
// on start-up if two modules claim the same command.
import type { HandlerMap } from './types';

export const handlers: HandlerMap = {};
