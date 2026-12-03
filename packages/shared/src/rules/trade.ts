// Rules module: trade
// Trading: bank, harbour ratios, player offers.
// Owns commands: trade:bank,trade:offer,trade:accept,trade:cancel
// Export your handlers in the `handlers` map below; rules/index.ts merges all modules and throws
// on start-up if two modules claim the same command.
import type { HandlerMap } from './types';

export const handlers: HandlerMap = {};
