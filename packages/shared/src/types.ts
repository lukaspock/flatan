// Core game data model (Plan section 9).
// Rule of thumb: GameState is the server's secret truth. Clients only ever see PlayerView (view.ts).

// ---------- Basic ids and resources ----------

export type PlayerId = string;
export type HexId = string; // "q,r"
export type VertexId = string; // "q1,r1|q2,r2|q3,r3" (sorted)
export type EdgeId = string; // "q1,r1|q2,r2" (sorted)

export type Res = 'wood' | 'brick' | 'wool' | 'grain' | 'ore';
export const RESOURCES: readonly Res[] = ['wood', 'brick', 'wool', 'grain', 'ore'];

/** wood=forest, brick=hills, wool=pasture, grain=fields, ore=mountains */
export type Terrain = Res | 'desert' | 'sea';
export type Bag = Partial<Record<Res, number>>;

// ---------- Map ----------

/** island is the island index the hex belongs to; sea hexes use -1. */
export interface Hex {
  q: number;
  r: number;
  terrain: Terrain;
  number?: number;
  island: number;
}

/** One entry per player slot (index = player order). Output of mapgen. */
export interface HomeIsland {
  island: number;
  hexes: HexId[];
}

/** What the server's mapgen returns and createInitialState consumes. */
export interface MapResult {
  hexes: Record<HexId, Hex>;
  homeIslands: HomeIsland[];
}

// ---------- Pieces on the board ----------

/** Ladder: settlement -> village (choose an archetype) -> city -> capital (one per player). */
export type StructureKind = 'settlement' | 'village' | 'city' | 'capital';
export const STRUCTURE_KINDS: readonly StructureKind[] = [
  'settlement',
  'village',
  'city',
  'capital',
];
/** Specialisation chosen when a settlement becomes a village; it never changes afterwards. */
export type Archetype = 'port' | 'fortress' | 'trade' | 'gathering';
export const ARCHETYPES: readonly Archetype[] = ['port', 'fortress', 'trade', 'gathering'];
export interface Structure {
  owner: PlayerId;
  kind: StructureKind;
  /** Absent on settlements. */
  archetype?: Archetype;
  /** Mirror of archetype === 'port' (kept so ports can be found without a helper). */
  port: boolean;
  /** Mirror of archetype === 'fortress'. */
  castle: boolean;
  garrisonHeal?: boolean;
}

export type LandUnit = 'scout' | 'infantry' | 'archer' | 'cavalry' | 'siege';
export type ShipUnit = 'scoutShip' | 'tradeShip' | 'transport' | 'frigate' | 'galleon';
export type UnitType = LandUnit | ShipUnit;
export const LAND_UNITS: readonly LandUnit[] = ['scout', 'infantry', 'archer', 'cavalry', 'siege'];
export const SHIP_UNITS: readonly ShipUnit[] = [
  'scoutShip',
  'tradeShip',
  'transport',
  'frigate',
  'galleon',
];

export type UnitCounts = Partial<Record<UnitType, number>>;

export interface Stack {
  id: string;
  owner: PlayerId;
  vertex: VertexId;
  units: UnitCounts;
  cargo?: Partial<Record<LandUnit, number>>;
  mpLeft: number;
  lastActedTurn: number;
}

export interface Road {
  owner: PlayerId;
}

// ---------- Development cards ----------

/**
 * Classic cards (knight, victoryPoint, roadBuilding, yearOfPlenty, monopoly) and cards that use
 * the new game elements: scoutParty (reveals hexes), levy (free unit), seaChart (ship movement).
 */
export type DevCardKind =
  | 'knight'
  | 'victoryPoint'
  | 'roadBuilding'
  | 'yearOfPlenty'
  | 'monopoly'
  | 'scoutParty'
  | 'levy'
  | 'seaChart';
export const DEV_CARD_KINDS: readonly DevCardKind[] = [
  'knight',
  'victoryPoint',
  'roadBuilding',
  'yearOfPlenty',
  'monopoly',
  'scoutParty',
  'levy',
  'seaChart',
];

/** A card in a player's hand. A card bought in turn n cannot be played before turn n+1 starts. */
export interface DevCard {
  kind: DevCardKind;
  boughtTurn: number;
}

// ---------- Players and settings ----------

export interface PlayerState {
  id: PlayerId;
  name: string;
  colour: string;
  hand: Bag;
  connected: boolean;
  idle: boolean;
  homeIsland: number;
  /** Set by rules/units when the player has no structures and no units left (Plan 8.8). */
  eliminated?: boolean;
  /** Secret development cards (never sent to other players: see view.ts). */
  devCards?: DevCard[];
  /** How many development cards this player played in turn `turn` (turn.n). */
  devPlayed?: { turn: number; count: number };
}

/** Game settings (no password: that is a room concern, see protocol.ts). */
export interface Settings {
  maxPlayers: number; // 2 to 8 (Plan 8.2)
  seed?: number; // map and dice seed; chosen by the server when missing
  vpTarget: number;
  turnSeconds: number; // 0 = no timer
  fog: boolean;
}

// ---------- Turn, trade, knowledge, log ----------

export type TurnPhase = 'setup' | 'roll' | 'robber' | 'main' | 'ended';

export interface TurnState {
  /** Index into GameState.players of the active player. */
  index: number;
  phase: TurnPhase;
  timerEndsAt?: number;
  /** Turn counter, starts at 0. */
  n: number;
}

export interface SetupState {
  order: PlayerId[]; // snake order, e.g. A B C C B A
  step: number; // index into order
  sub: 'settlement' | 'road';
  lastVertex?: VertexId;
}

export interface TradeOffer {
  from: PlayerId;
  give: Bag;
  get: Bag;
  /** Only these players may accept it. Absent = anybody. */
  to?: PlayerId[];
}

export interface TradeRoute {
  owner: PlayerId;
  shipStack: string;
  portA: VertexId;
  portB: VertexId;
  /** Resource the owner wants from this route each turn (default: the one they hold least of). */
  choice?: Res;
}

/** Last-seen snapshot of a structure the player cannot currently see. */
export interface Ghost {
  owner: PlayerId;
  kind: StructureKind | 'road' | 'stack';
  level: number;
  seenAtRev: number;
  /** Extras of a structure ghost (fog agent). Absent for roads and stacks. */
  port?: boolean;
  castle?: boolean;
  archetype?: Archetype;
}

export interface Knowledge {
  explored: HexId[];
  ghosts: Record<string, Ghost>; // keyed by vertex or edge id
  /** Log entry ids this player may read (seen while their location was visible). fog.ts owns it. */
  seenLog?: number[];
  /** Highest log id already judged for visibility (fog.ts owns it). */
  logCursor?: number;
}

export interface LogEntry {
  id: number;
  rev: number;
  /** Short machine-readable kind, e.g. "roll", "build". */
  kind: string;
  /** Plain-language text shown to players. */
  text: string;
  actor?: PlayerId;
  /** Where it happened (hex/vertex/edge ids). Used to hide entries from players who cannot see it. */
  at?: string[];
  /** Everyone may read it regardless of vision (dice, trades, winner...). */
  public: boolean;
}

/** What a handler reports; applyCommand turns these into LogEntry rows. */
export interface GameEvent {
  kind: string;
  text: string;
  actor?: PlayerId;
  at?: string[];
  public?: boolean;
}

export interface DiceRoll {
  dice: [number, number];
  total: number;
}

// ---------- The whole truth ----------

export interface GameState {
  id: string;
  seed: number;
  /** State of the seeded PRNG (mulberry32). Never touch directly: use ctx.rng in handlers. */
  rngState: number;
  rev: number;
  settings: Settings;
  players: PlayerState[];
  turn: TurnState;
  setup?: SetupState;
  hexes: Record<HexId, Hex>;
  robber: HexId;
  structures: Record<VertexId, Structure>;
  roads: Record<EdgeId, Road>;
  stacks: Record<string, Stack>;
  /** Each player's first starting settlement; public to everyone (Plan 7.3). */
  beacons: Record<PlayerId, VertexId>;
  lastRoll?: DiceRoll;
  /** Players who still owe a discard after a 7 (robber.ts owns this). */
  pendingDiscards?: Record<PlayerId, number>;
  tradeOffer?: TradeOffer;
  tradeRoutes: TradeRoute[];
  knowledge: Record<PlayerId, Knowledge>;
  log: LogEntry[];
  winner?: PlayerId;
  /** Holder of the Largest Army bonus (rules/units/army.ts keeps it up to date). */
  largestArmy?: PlayerId;
  /**
   * Development cards still in the deck (secret). Absent in old saves and new games: it then
   * counts as the full deck from config (rules/devcards.ts deckOf).
   */
  devDeck?: Partial<Record<DevCardKind, number>>;
  /** Counter for unique stack ids (rules/units/stacks.ts). */
  stackSeq?: number;
}
