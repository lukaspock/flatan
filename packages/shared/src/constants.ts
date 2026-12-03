// Small constants that are not game balance (balance numbers live in config/balance.json).

/** Eight colour-blind-safe player colours (Plan section 9). Always pair with a shape marker in the UI. */
export const PLAYER_COLOURS = [
  '#d94040',
  '#3b82d9',
  '#e8a21c',
  '#3fae5a',
  '#8e5bd4',
  '#19b3b3',
  '#e26bb0',
  '#8a8f98',
] as const;

export const MIN_PLAYERS = 1; // 1 allowed for solo testing (Plan 8.2)
export const MAX_PLAYERS = 8;

/** Join code alphabet: A-Z and 2-9 without the ambiguous letters I, L, O. */
export const JOIN_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const JOIN_CODE_LENGTH = 6;

export const MAX_NAME_LENGTH = 20;
export const MAX_CHAT_LENGTH = 200;
