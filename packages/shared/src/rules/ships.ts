// Rules module: ships
// Embarking and unloading, colonising from a transport, naval rules.
// Owns commands: load,unload,colonize
// Export your handlers in the `handlers` map below; rules/index.ts merges all modules and throws
// on start-up if two modules claim the same command.
import type { HandlerMap } from './types';

export const handlers: HandlerMap = {};
