// Wire protocol (Plan section 10). Every inbound payload is validated with these zod schemas
// on the server. Clients may also use them to build well-formed commands.
//
// Socket.IO namespace: /game
//   Lobby events   room:create, room:join, room:rejoin, room:settings, room:start, room:leave
//   Game commands  one event named "command" carrying the Command union below
//   Server events  view, room, error, notice
import { z } from 'zod';
import {
  JOIN_CODE_ALPHABET,
  JOIN_CODE_LENGTH,
  MAX_CHAT_LENGTH,
  MAX_NAME_LENGTH,
} from './constants';
import { balance } from './config';
import type { PlayerView } from './view';

// ---------- small building blocks ----------

const id = z.string().min(1).max(120); // hex/vertex/edge/stack/player id
const resCount = z.number().int().min(0).max(99);

export const bagSchema = z
  .object({
    wood: resCount.optional(),
    brick: resCount.optional(),
    wool: resCount.optional(),
    grain: resCount.optional(),
    ore: resCount.optional(),
  })
  .strict();

const unitTypeSchema = z.enum([
  'scout',
  'infantry',
  'archer',
  'cavalry',
  'siege',
  'scoutShip',
  'tradeShip',
  'transport',
  'frigate',
  'galleon',
]);

/** Part of a stack: unit type -> how many. */
const unitCountsSchema = z.partialRecord(unitTypeSchema, z.number().int().min(0).max(99));

// ---------- game commands (Plan 10) ----------
// One schema per command, grouped by feature. To add a command: add a schema here, add it to
// `commandSchema`, then handle it in exactly one rules/*.ts module.

// Setup
const setupPlace = z.object({
  type: z.literal('setup:place'),
  vertex: id.optional(), // settlement step
  edge: id.optional(), // road step
});

// Turn flow
const turnRoll = z.object({ type: z.literal('turn:roll') });
const turnEnd = z.object({ type: z.literal('turn:end') });
const gameResign = z.object({ type: z.literal('game:resign') });
const chat = z.object({ type: z.literal('chat'), text: z.string().min(1).max(MAX_CHAT_LENGTH) });

// Robber
const robberMove = z.object({
  type: z.literal('robber:move'),
  hex: id,
  victim: id.optional(), // who to steal from when several players have a building there
});

const robberDiscard = z.object({ type: z.literal('robber:discard'), cards: bagSchema });

// Building and upgrades
const buildRoad = z.object({ type: z.literal('build:road'), edge: id });
const buildSettlement = z.object({ type: z.literal('build:settlement'), vertex: id });
const upgradeCity = z.object({ type: z.literal('upgrade:city'), vertex: id });
const upgradeVillage = z.object({
  type: z.literal('upgrade:village'),
  vertex: id,
  archetype: z.enum(['port', 'fortress', 'trade', 'gathering']),
});
const upgradeCapital = z.object({ type: z.literal('upgrade:capital'), vertex: id });

// Units and ships
const recruit = z.object({
  type: z.literal('recruit'),
  vertex: id,
  unit: unitTypeSchema,
  count: z.number().int().min(1).max(20).default(1),
});
const move = z.object({
  type: z.literal('move'),
  stackId: id,
  path: z.array(id).min(1).max(40), // vertex ids to walk through, excluding the start
  split: unitCountsSchema.optional(), // move only this part of the stack
});
const attack = z.object({ type: z.literal('attack'), stackId: id, targetVertex: id });
const pillage = z.object({ type: z.literal('pillage'), stackId: id, edge: id });
const load = z.object({
  type: z.literal('load'),
  stackId: id,
  shipId: id,
  units: unitCountsSchema.optional(), // default: the whole stack (must fit on board)
});
const unload = z.object({
  type: z.literal('unload'),
  shipId: id,
  vertex: id, // adjacent land vertex to unload onto
  units: unitCountsSchema.optional(), // default: everything on board
});
const colonize = z.object({ type: z.literal('colonize'), transportId: id });

// Development cards. card:play carries the choices of whichever card is played; the rules check
// that the right ones are present (knight: hex+victim, roadBuilding: edges, yearOfPlenty:
// resources, monopoly: resource, scoutParty: hex, levy: vertex+unit, seaChart: nothing).
const resSchema = z.enum(['wood', 'brick', 'wool', 'grain', 'ore']);
const devKindSchema = z.enum([
  'knight',
  'victoryPoint',
  'roadBuilding',
  'yearOfPlenty',
  'monopoly',
  'scoutParty',
  'levy',
  'seaChart',
]);
const cardBuy = z.object({ type: z.literal('card:buy') });
const cardPlay = z.object({
  type: z.literal('card:play'),
  card: devKindSchema,
  hex: id.optional(),
  victim: id.optional(),
  edges: z.array(id).min(1).max(2).optional(),
  resources: z.array(resSchema).min(1).max(2).optional(),
  resource: resSchema.optional(),
  vertex: id.optional(),
  unit: unitTypeSchema.optional(),
});

// Trade
const tradeBank = z.object({ type: z.literal('trade:bank'), give: bagSchema, get: bagSchema });
const tradeOffer = z.object({
  type: z.literal('trade:offer'),
  give: bagSchema,
  get: bagSchema,
  /** Offer to these players only (absent or empty = everybody). */
  to: z.array(id).max(8).optional(),
});
const tradeAccept = z.object({
  type: z.literal('trade:accept'),
  /** Id of the offer being accepted (tradeOffer.id in the view). Optional for old clients. */
  offerId: z.number().int().min(0).optional(),
});
const tradeCancel = z.object({ type: z.literal('trade:cancel') });
const routeAssign = z.object({
  type: z.literal('route:assign'),
  shipId: id,
  portA: id,
  portB: id,
  /** Resource this route pays each turn (default: the one you hold least of). */
  choice: z.enum(['wood', 'brick', 'wool', 'grain', 'ore']).optional(),
});

export const commandSchema = z.discriminatedUnion('type', [
  setupPlace,
  turnRoll,
  turnEnd,
  gameResign,
  chat,
  robberMove,
  robberDiscard,
  buildRoad,
  buildSettlement,
  upgradeCity,
  upgradeVillage,
  upgradeCapital,
  recruit,
  move,
  attack,
  pillage,
  load,
  unload,
  colonize,
  cardBuy,
  cardPlay,
  tradeBank,
  tradeOffer,
  tradeAccept,
  tradeCancel,
  routeAssign,
]);

/** Every game command a client may send. Discriminated by `type`. */
export type Command = z.infer<typeof commandSchema>;
export type CommandType = Command['type'];
/** The command with a given type, e.g. CommandOf<'build:road'>. */
export type CommandOf<T extends CommandType> = Extract<Command, { type: T }>;

// ---------- lobby messages ----------

const playerName = z.string().trim().min(1).max(MAX_NAME_LENGTH);
const password = z.string().max(64);

export const joinCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .length(JOIN_CODE_LENGTH)
  .refine((c) => [...c].every((ch) => JOIN_CODE_ALPHABET.includes(ch)), 'Invalid room code');

export const settingsSchema = z.object({
  maxPlayers: z.number().int().min(2).max(8),
  seed: z.number().int().min(0).max(0xffffffff).optional(),
  vpTarget: z.number().int().min(3).max(30),
  turnSeconds: z.number().int().min(0).max(600),
  fog: z.boolean(),
});

/** Sensible defaults taken from balance.json. */
export const DEFAULT_SETTINGS: z.infer<typeof settingsSchema> = {
  maxPlayers: 4,
  vpTarget: balance.victoryPointsTarget,
  turnSeconds: balance.turnSeconds,
  fog: true,
};

export const roomCreateSchema = z.object({
  name: playerName,
  settings: settingsSchema.partial().optional(),
  password: password.optional(),
});
export const roomJoinSchema = z.object({
  code: joinCodeSchema,
  name: playerName,
  password: password.optional(),
});
export const roomRejoinSchema = z.object({
  code: joinCodeSchema,
  token: z.string().min(8).max(100),
});
export const roomSettingsSchema = z.object({
  settings: settingsSchema.partial(),
  /** Host only. A string sets the room password, '' or null removes it, missing keeps it. */
  password: password.nullable().optional(),
});

export type RoomCreate = z.infer<typeof roomCreateSchema>;
export type RoomJoin = z.infer<typeof roomJoinSchema>;
export type RoomRejoin = z.infer<typeof roomRejoinSchema>;
export type RoomSettingsMsg = z.infer<typeof roomSettingsSchema>;

// ---------- acks and server events ----------

/** Every client->server call is answered with an ack: success (plus data) or a plain-language error. */
export type Ack<T extends object = object> = ({ ok: true } & T) | { ok: false; error: string };

export interface JoinedInfo {
  code: string;
  playerId: string;
  /** Secret. The client stores it (localStorage) and uses it for room:rejoin. */
  token: string;
}

export interface LobbyPlayer {
  id: string;
  name: string;
  colour: string;
  connected: boolean;
  isHost: boolean;
}

/** What everyone in a room may know about it (the `room` event). */
export interface RoomInfo {
  code: string;
  hostId: string;
  started: boolean;
  settings: z.infer<typeof settingsSchema>;
  hasPassword: boolean;
  players: LobbyPlayer[];
}

export interface ServerToClientEvents {
  /**
   * Sent to each player after every applied command; contains only what that player may know.
   * Also sent as a fresh FULL view right after room:join / room:rejoin of a started game, with
   * the SAME rev the client may already hold: clients must accept a view whose rev is equal to
   * the one they have (never drop it as a duplicate), because their local state may be stale.
   */
  view: (payload: { view: PlayerView; rev: number }) => void;
  room: (info: RoomInfo) => void;
  error: (payload: { message: string }) => void;
  notice: (payload: { text: string }) => void;
}

export interface ClientToServerEvents {
  'room:create': (msg: RoomCreate, ack: (r: Ack<JoinedInfo & { room: RoomInfo }>) => void) => void;
  'room:join': (msg: RoomJoin, ack: (r: Ack<JoinedInfo & { room: RoomInfo }>) => void) => void;
  'room:rejoin': (msg: RoomRejoin, ack: (r: Ack<JoinedInfo & { room: RoomInfo }>) => void) => void;
  'room:settings': (msg: RoomSettingsMsg, ack: (r: Ack) => void) => void;
  'room:start': (ack: (r: Ack) => void) => void;
  'room:leave': (ack: (r: Ack) => void) => void;
  command: (cmd: Command, ack: (r: Ack) => void) => void;
}

// Server helper re-exported here so the server can reach it through '@catan/shared'.
export { randomSetupCommand } from './rules/setup';
