// Rules module: production
// Production helpers (resources paid out for a roll, setup payout). Used by turn.ts and setup.ts; usually no commands of its own.
// Owns commands: (none yet)
// Export your handlers in the `handlers` map below; rules/index.ts merges all modules and throws
// on start-up if two modules claim the same command.
import type { HandlerMap } from './types';

export const handlers: HandlerMap = {};
