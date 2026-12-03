// Rules module: turn
// Turn flow: dice roll, end of turn, timers, chat. Calls production.ts after a roll.
// Owns commands: turn:roll,turn:end,chat
// Export your handlers in the `handlers` map below; rules/index.ts merges all modules and throws
// on start-up if two modules claim the same command.
import type { HandlerMap } from './types';

export const handlers: HandlerMap = {};
