// PlayerView: the ONLY thing the server ever serialises to a client (Plan 7.5).
// It is built from GameState by fog.buildView and must contain nothing the player may not know.
//
// Additive-friendly: fields are grouped by feature. Add new optional fields at the end of a group.
import type {
  Bag,
  DevCardKind,
  DiceRoll,
  EdgeId,
  Ghost,
  HexId,
  LogEntry,
  PlayerId,
  Road,
  Settings,
  Stack,
  Structure,
  Terrain,
  TradeOffer,
  TurnPhase,
  VertexId,
} from './types';

// ---------- map knowledge ----------

/** A hex this player has explored. Unexplored hexes are simply absent. */
export interface ViewHex {
  q: number;
  r: number;
  terrain: Terrain;
  number?: number;
  /** Island index (a player's home island is `PublicPlayer.homeIsland`). -1 for sea. */
  island?: number;
  /** true = currently inside a vision radius (live). false = remembered (draw dimmed). */
  visible: boolean;
}

// ---------- trade ----------

/** The open trade offer. `id` lets a client say which offer it accepts (absent in old saves). */
export interface OpenTradeOffer extends TradeOffer {
  id?: number;
}

// ---------- pieces ----------

/** Live structure inside the player's vision. */
export type ViewStructure = Structure;
export type ViewRoad = Road;

/** Enemy stacks hide mpLeft/lastActedTurn; own stacks include them. */
export type ViewStack = Omit<Stack, 'mpLeft' | 'lastActedTurn'> & {
  mpLeft?: number;
  lastActedTurn?: number;
};

// ---------- players / turn ----------

export interface PublicPlayer {
  id: PlayerId;
  name: string;
  colour: string;
  connected: boolean;
  idle: boolean;
  /** Public scoreboard victory points. */
  vp: number;
  /** Number of cards in hand. Never the breakdown (Plan 7.4). */
  cardCount: number;
  /** Number of development cards in hand (public, like in the classic game); never which. */
  devCardCount: number;
  /** Index of this player's starting island (public, so everybody can tell whose island is whose). */
  homeIsland?: number;
  /** True once the player has lost every structure and unit (public: the game announces it). */
  eliminated?: boolean;
}

export interface TurnView {
  activePlayer: PlayerId;
  phase: TurnPhase;
  n: number;
  timerEndsAt?: number;
  lastRoll?: DiceRoll;
}

export interface SetupView {
  activePlayer: PlayerId;
  sub: 'settlement' | 'road';
  /** Only present while it is this player's own road step. */
  lastVertex?: VertexId;
}

// ---------- the view ----------

export interface PlayerView {
  // identity and versioning
  rev: number;
  gameId: string;
  me: PlayerId;
  /** Never contains the map seed (it would let clients rebuild the map and predict dice). */
  settings: Omit<Settings, 'seed'>;

  // players and turn
  players: PublicPlayer[];
  turn: TurnView;
  setup?: SetupView;
  winner?: PlayerId;
  /** After a 7: who still has to discard, and how many cards (public: it follows from the hands). */
  pendingDiscards?: Record<PlayerId, number>;

  // own private data
  hand: Bag;
  /** My own development cards. `playable` already accounts for the turn and the play limit. */
  devCards: Array<{ kind: DevCardKind; playable: boolean; reason?: string }>;
  /** Secret victory points from my own Victory Point cards (not in my public `vp`). */
  hiddenVp: number;
  /** Cards left in the deck: a count only, never the contents. */
  devDeckCount: number;

  // map knowledge (fog applied)
  explored: Record<HexId, ViewHex>;
  robber?: HexId; // only when its hex is visible
  structures: Record<VertexId, ViewStructure>;
  roads: Record<EdgeId, ViewRoad>;
  stacks: Record<string, ViewStack>;
  /** Last-seen snapshots of things outside current vision. Flagged stale in the UI. */
  ghosts: Record<string, Ghost>;
  /** Public: every player's first starting settlement (Plan 7.3). */
  beacons: Record<PlayerId, VertexId>;

  // trade
  tradeOffer?: OpenTradeOffer;

  // log (already filtered to what this player may know)
  log: LogEntry[];
}
