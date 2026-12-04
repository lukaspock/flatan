// Greedy bot (Plan 11, M6/M8). It sees ONLY its own PlayerView (what a browser client gets), so it
// cannot cheat through fog. It answers one question: "given this view, what is my next command?".
//
//   const bot = createBot({ style: 'balanced', seed: 1 });
//   const cmd = bot.next(view);        // null when it is not this bot's move
//   if (!accepted) bot.rejected(cmd);  // so it never repeats a refused command this turn
//
// The caller (simulation harness, or a server seat-filler) applies the command and calls next()
// again until the bot's turn is over. next() always returns `turn:end` once the bot has nothing
// useful left or has used `maxActionsPerTurn` actions, so a bot can never loop forever.
//
// Behaviour in short:
//   setup      best-production spots (first one coastal), a road towards the next good spot
//   spending   settlement > city > road/port/colony/units by style; bank/harbour trades to afford
//   military   archers (+ siege against castles) ride a transport to a known enemy town and
//              assault it when the forecast says the odds are good; land stacks keep fighting
//   scouting   scout ships explore unexplored sea so targets and free islands become known
//   robber     moves to the hex that hurts the richest visible opponent most
import {
  bestDiscard,
  RESOURCES,
  SHIP_UNITS,
  balance,
  bagGet,
  bagTotal,
  dicePips,
  edgeBetween,
  edgesOfVertex,
  hexDistance,
  hexesOfEdge,
  hexesOfVertex,
  isCityOrAbove,
  makeRng,
  nextFloat,
  neighbourVertices,
  parseHexId,
  verticesOfEdge,
  verticesOfHex,
  STRUCTURE_KINDS,
  supplyOfStructure,
  type Archetype,
  type StructureKind,
  type BalanceConfig,
  type Bag,
  type Command,
  type EdgeId,
  type HexId,
  type LandUnit,
  type PlayerId,
  type PlayerView,
  type Res,
  type Rng,
  type UnitCounts,
  type UnitType,
  type VertexId,
  type ViewStack,
} from '@catan/shared';
import { forecast } from './bots/forecast';
import { boardRadius } from './mapgen';

export type BotStyle = 'balanced' | 'turtle' | 'army';
export const BOT_STYLES: readonly BotStyle[] = ['balanced', 'turtle', 'army'];

interface StyleSpec {
  /** Order in which the bot tries to spend (first affordable wins). */
  goals: Goal[];
  /** Transports it wants. */
  transports: number;
  /** Supply of strike units (archer/cavalry/siege) it wants to keep. */
  strikeSupply: number;
  /** Infantry guards, one per structure for this many structures. */
  guards: number;
  attack: boolean;
  colonize: boolean;
  frigates: number;
}
type Goal =
  | 'settlement'
  | 'village'
  | 'city'
  | 'road'
  | 'port'
  | 'colony'
  | 'transport'
  | 'strike'
  | 'guard'
  | 'capital'
  | 'frigate';

const STYLES: Record<BotStyle, StyleSpec> = {
  balanced: {
    goals: [
      'settlement',
      'port',
      'village',
      'colony',
      'transport',
      'city',
      'strike',
      'road',
      'guard',
      'capital',
    ],
    transports: 1,
    strikeSupply: 4,
    guards: 1,
    attack: true,
    colonize: true,
    frigates: 0,
  },
  turtle: {
    goals: [
      'settlement',
      'colony',
      'village',
      'city',
      'road',
      'guard',
      'port',
      'capital',
      'transport',
    ],
    transports: 1,
    strikeSupply: 0,
    guards: 4,
    attack: false,
    colonize: true,
    frigates: 0,
  },
  army: {
    goals: [
      'port',
      'transport',
      'strike',
      'settlement',
      'village',
      'city',
      'road',
      'frigate',
      'capital',
    ],
    transports: 2,
    strikeSupply: 8,
    guards: 0,
    attack: true,
    colonize: false,
    frigates: 1,
  },
};

export interface BotOptions {
  style?: BotStyle;
  seed?: number;
  /** Hard cap on commands per turn before the bot just ends it (default 60). */
  maxActionsPerTurn?: number;
  config?: BalanceConfig;
  /** Minimum win chance (0..1) before the bot attacks (default 0.6). */
  attackThreshold?: number;
}

export interface Bot {
  readonly style: BotStyle;
  /** Next command for this view, or null when it is not the bot's move. */
  next(view: PlayerView): Command | null;
  /** Tell the bot the server refused its last command. */
  rejected(command: Command): void;
}

export function createBot(options: BotOptions = {}): Bot {
  return new GreedyBot(options);
}

// ---------------------------------------------------------------------------------------------
// small helpers
// ---------------------------------------------------------------------------------------------

const key = (c: Command): string => JSON.stringify(c);
const isShipStack = (s: ViewStack): boolean => SHIP_UNITS.some((u) => (s.units[u] ?? 0) > 0);
const STRIKE: readonly LandUnit[] = ['archer', 'cavalry', 'siege'];

function canPay(hand: Bag, cost: Bag): boolean {
  return RESOURCES.every((r) => bagGet(hand, r) >= bagGet(cost, r));
}

function strikeOf(units: UnitCounts): UnitCounts {
  const out: UnitCounts = {};
  for (const u of STRIKE) if ((units[u] ?? 0) > 0) out[u] = units[u];
  return out;
}

function supplyOfUnits(units: UnitCounts, config: BalanceConfig): number {
  let s = 0;
  for (const [t, n] of Object.entries(units) as Array<[UnitType, number | undefined]>) {
    s += (config.units[t].supply ?? 0) * (n ?? 0);
  }
  return s;
}

interface KnownStructure {
  owner: PlayerId;
  kind: StructureKind;
  archetype?: Archetype;
  port: boolean;
  castle: boolean;
  live: boolean;
}

// ---------------------------------------------------------------------------------------------
// Scene: what the bot knows right now, with the geometry questions it needs
// ---------------------------------------------------------------------------------------------

class Scene {
  readonly me: PlayerId;
  readonly hand: Bag;
  readonly radius: number;
  private structCache = new Map<VertexId, KnownStructure | null>();

  constructor(
    readonly view: PlayerView,
    readonly config: BalanceConfig,
    readonly avoid: ReadonlySet<string>,
  ) {
    this.me = view.me;
    this.hand = view.hand;
    this.radius = boardRadius(view.players.length);
  }

  terrain(h: HexId) {
    return this.view.explored[h]?.terrain;
  }
  landKnown(h: HexId): boolean {
    const t = this.terrain(h);
    return t !== undefined && t !== 'sea';
  }
  seaKnown(h: HexId): boolean {
    return this.terrain(h) === 'sea';
  }
  onMap(h: HexId): boolean {
    return hexDistance(parseHexId(h), { q: 0, r: 0 }) <= this.radius;
  }
  landCount(v: VertexId): number {
    return hexesOfVertex(v).filter((h) => this.landKnown(h)).length;
  }
  allKnown(v: VertexId): boolean {
    return hexesOfVertex(v).every((h) => this.view.explored[h] !== undefined);
  }
  isLandVertex(v: VertexId): boolean {
    return this.landCount(v) > 0;
  }
  pips(v: VertexId): number {
    let p = 0;
    for (const h of hexesOfVertex(v)) {
      const hex = this.view.explored[h];
      if (hex && hex.terrain !== 'sea' && hex.terrain !== 'desert') p += dicePips(hex.number);
    }
    return p;
  }
  resourcesAt(v: VertexId): Set<Res> {
    const out = new Set<Res>();
    for (const h of hexesOfVertex(v)) {
      const t = this.terrain(h);
      if (t && t !== 'sea' && t !== 'desert') out.add(t);
    }
    return out;
  }

  /** A structure we know about (live, or remembered; other players' beacons as a fallback). */
  structAt(v: VertexId): KnownStructure | undefined {
    const cached = this.structCache.get(v);
    if (cached !== undefined) return cached ?? undefined;
    let found: KnownStructure | undefined;
    const live = this.view.structures[v];
    const ghost = this.view.ghosts[v];
    if (live) {
      found = {
        owner: live.owner,
        kind: live.kind,
        archetype: live.archetype,
        port: live.port,
        castle: live.castle,
        live: true,
      };
    } else if (ghost && (STRUCTURE_KINDS as readonly string[]).includes(ghost.kind)) {
      found = {
        owner: ghost.owner,
        kind: ghost.kind as StructureKind,
        archetype: ghost.archetype,
        port: ghost.port === true,
        castle: ghost.castle === true,
        live: false,
      };
    } else {
      const beacon = Object.entries(this.view.beacons).find(
        ([pid, bv]) => bv === v && pid !== this.me,
      );
      if (beacon)
        found = { owner: beacon[0], kind: 'settlement', port: false, castle: false, live: false };
    }
    this.structCache.set(v, found ?? null);
    return found;
  }
  breaksDistance(v: VertexId): boolean {
    return this.structAt(v) !== undefined || neighbourVertices(v).some((n) => this.structAt(n));
  }
  vertexSeen(v: VertexId): boolean {
    return hexesOfVertex(v).some((h) => this.view.explored[h]?.visible === true);
  }
  stacksAt(v: VertexId): ViewStack[] {
    return Object.values(this.view.stacks).filter((s) => s.vertex === v);
  }
  foreignAt(v: VertexId): { land?: ViewStack; ships?: ViewStack; structure?: KnownStructure } {
    const out: { land?: ViewStack; ships?: ViewStack; structure?: KnownStructure } = {};
    for (const s of this.stacksAt(v)) {
      if (s.owner === this.me) continue;
      if (isShipStack(s)) out.ships = s;
      else out.land = s;
    }
    const st = this.structAt(v);
    if (st && st.owner !== this.me) out.structure = st;
    return out;
  }
  ownRoad(e: EdgeId): boolean {
    return this.view.roads[e]?.owner === this.me;
  }
  myStructures(): Array<[VertexId, KnownStructure]> {
    return Object.entries(this.view.structures)
      .filter(([, s]) => s.owner === this.me)
      .map(([v, s]) => [
        v,
        {
          owner: s.owner,
          kind: s.kind,
          archetype: s.archetype,
          port: s.port,
          castle: s.castle,
          live: true,
        },
      ]);
  }
  myStacks(): ViewStack[] {
    return Object.values(this.view.stacks)
      .filter((s) => s.owner === this.me)
      .sort((a, b) => (a.id < b.id ? -1 : 1));
  }
  landEdge(e: EdgeId): boolean {
    return hexesOfEdge(e).some((h) => this.landKnown(h));
  }
  /** An edge ships may use: it touches known sea, or only unexplored water (optimistic). */
  seaEdge(e: EdgeId): boolean {
    const hexes = hexesOfEdge(e);
    if (hexes.some((h) => this.seaKnown(h))) return true;
    if (hexes.some((h) => this.landKnown(h))) return false;
    return hexes.some((h) => !this.view.explored[h] && this.onMap(h));
  }

  /** Breadth-first sea routes from `from` over vertices we may enter. */
  seaReach(from: VertexId, maxDepth = 40): Map<VertexId, VertexId | null> {
    const prev = new Map<VertexId, VertexId | null>([[from, null]]);
    let frontier = [from];
    for (let depth = 0; depth < maxDepth && frontier.length > 0; depth++) {
      const next: VertexId[] = [];
      for (const v of frontier) {
        for (const n of neighbourVertices(v)) {
          if (prev.has(n)) continue;
          const e = edgeBetween(v, n);
          if (!e || !this.seaEdge(e)) continue;
          if (this.avoid.has(n)) continue;
          const f = this.foreignAt(n);
          if (f.structure || f.land || f.ships) continue;
          prev.set(n, v);
          next.push(n);
        }
      }
      frontier = next;
    }
    return prev;
  }

  pathTo(prev: Map<VertexId, VertexId | null>, goal: VertexId): VertexId[] {
    const path: VertexId[] = [];
    for (let c: VertexId | null | undefined = goal; c; c = prev.get(c)) path.unshift(c);
    return path.slice(1);
  }

  /** Breadth-first land walk for land stacks. `enemyGoal` vertices may be entered (to fight). */
  landReach(from: VertexId, maxDepth = 8): Map<VertexId, VertexId | null> {
    const prev = new Map<VertexId, VertexId | null>([[from, null]]);
    let frontier = [from];
    for (let depth = 0; depth < maxDepth && frontier.length > 0; depth++) {
      const next: VertexId[] = [];
      for (const v of frontier) {
        for (const n of neighbourVertices(v)) {
          if (prev.has(n)) continue;
          const e = edgeBetween(v, n);
          if (!e || !this.landEdge(e) || this.avoid.has(n)) continue;
          prev.set(n, v);
          const f = this.foreignAt(n);
          if (f.structure || f.land) continue; // can be a target, but we do not walk through it
          if (f.ships) continue;
          next.push(n);
        }
      }
      frontier = next;
    }
    return prev;
  }
}

// ---------------------------------------------------------------------------------------------
// The bot
// ---------------------------------------------------------------------------------------------

class GreedyBot implements Bot {
  readonly style: BotStyle;
  private readonly spec: StyleSpec;
  private readonly config: BalanceConfig;
  private readonly rng: Rng;
  private readonly maxActions: number;
  private readonly threshold: number;
  private turnN = -1;
  private actions = 0;
  private trades = 0;
  private failed = new Set<string>();
  private avoid = new Set<string>();

  constructor(options: BotOptions) {
    this.style = options.style ?? 'balanced';
    this.spec = STYLES[this.style];
    this.config = options.config ?? balance;
    this.rng = makeRng(options.seed ?? 1);
    this.maxActions = options.maxActionsPerTurn ?? 60;
    this.threshold = options.attackThreshold ?? 0.6;
  }

  rejected(command: Command): void {
    this.failed.add(key(command));
    if (command.type === 'move') {
      const dest = command.path[command.path.length - 1];
      if (dest) this.avoid.add(dest);
    }
  }

  next(view: PlayerView): Command | null {
    if (view.winner) return null;
    if (view.turn.phase === 'setup') {
      if (view.setup?.activePlayer !== view.me) return null;
      return this.pickFirst(this.setupCommands(new Scene(view, this.config, this.avoid)));
    }
    const owed = view.pendingDiscards?.[view.me];
    if (owed) return { type: 'robber:discard', cards: bestDiscard(view.hand, owed) };
    if (view.turn.activePlayer !== view.me) return null;
    if (view.turn.n !== this.turnN) {
      this.turnN = view.turn.n;
      this.actions = 0;
      this.trades = 0;
      this.failed.clear();
      this.avoid.clear();
    }
    if (view.turn.phase === 'roll') return { type: 'turn:roll' };
    const scene = new Scene(view, this.config, this.avoid);
    if (view.turn.phase === 'robber') {
      return this.pickFirst(this.robberCommands(scene)) ?? this.fallbackRobber(scene);
    }
    if (view.turn.phase !== 'main') return null;
    this.actions++;
    if (this.actions > this.maxActions) return { type: 'turn:end' };
    return this.pickFirst(this.mainCommands(scene)) ?? { type: 'turn:end' };
  }

  private pickFirst(cands: Iterable<Command>): Command | null {
    for (const c of cands) if (!this.failed.has(key(c))) return c;
    return null;
  }

  // ---------- setup ----------

  /** Land hexes of the island(s) we may place on: not the components holding other beacons. */
  private setupHexes(scene: Scene): Set<HexId> {
    const land = Object.keys(scene.view.explored).filter((h) => scene.landKnown(h));
    const landSet = new Set(land);
    const comp = new Map<HexId, number>();
    let n = 0;
    for (const h of land) {
      if (comp.has(h)) continue;
      const stack = [h];
      comp.set(h, n);
      while (stack.length > 0) {
        const cur = stack.pop() as HexId;
        const { q, r } = parseHexId(cur);
        for (const [dq, dr] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
          [1, -1],
          [-1, 1],
        ] as const) {
          const id = `${q + dq},${r + dr}`;
          if (landSet.has(id) && !comp.has(id)) {
            comp.set(id, n);
            stack.push(id);
          }
        }
      }
      n++;
    }
    const banned = new Set<number>();
    for (const [pid, v] of Object.entries(scene.view.beacons)) {
      if (pid === scene.me) continue;
      for (const h of hexesOfVertex(v)) {
        const c = comp.get(h);
        if (c !== undefined) banned.add(c);
      }
    }
    const mine = Object.values(scene.view.structures).length > 0;
    let own: number | undefined;
    if (mine) {
      for (const [v, s] of Object.entries(scene.view.structures)) {
        if (s.owner !== scene.me) continue;
        for (const h of hexesOfVertex(v)) {
          const c = comp.get(h);
          if (c !== undefined) own = c;
        }
      }
    }
    const out = new Set<HexId>();
    for (const [h, c] of comp) {
      if (own !== undefined ? c === own : !banned.has(c)) out.add(h);
    }
    return out;
  }

  private *setupCommands(scene: Scene): Generator<Command> {
    const view = scene.view;
    const hexes = this.setupHexes(scene);
    if (view.setup?.sub === 'road') {
      const last = view.setup.lastVertex;
      if (!last) return;
      const scored = edgesOfVertex(last)
        .filter((e) => scene.landEdge(e) && !view.roads[e])
        .map((e) => {
          const other = verticesOfEdge(e).find((v) => v !== last) as VertexId;
          return { e, s: scene.pips(other) + nextFloat(this.rng) * 0.1 };
        })
        .sort((a, b) => b.s - a.s);
      for (const { e } of scored) yield { type: 'setup:place', edge: e };
      return;
    }
    const first = Object.values(view.structures).filter((s) => s.owner === scene.me).length === 0;
    const have = new Set<Res>();
    for (const [v, s] of Object.entries(view.structures)) {
      if (s.owner === scene.me) for (const r of scene.resourcesAt(v)) have.add(r);
    }
    const cands = new Set<VertexId>();
    for (const h of hexes) {
      for (const v of hexVertices(h)) cands.add(v);
    }
    const scored: Array<{ v: VertexId; s: number }> = [];
    for (const v of cands) {
      if (!scene.isLandVertex(v) || scene.breaksDistance(v)) continue;
      const land = scene.landCount(v);
      if (first && !(land < 3 && scene.allKnown(v))) continue; // coastal
      const res = scene.resourcesAt(v);
      let s = scene.pips(v) + 1.2 * res.size;
      for (const r of res) if (!have.has(r)) s += r === 'ore' || r === 'grain' ? 1.5 : 1;
      if (land === 1) s -= 1;
      scored.push({ v, s: s + nextFloat(this.rng) * 0.2 });
    }
    scored.sort((a, b) => b.s - a.s);
    for (const { v } of scored.slice(0, 12)) yield { type: 'setup:place', vertex: v };
  }

  // ---------- robber ----------

  private *robberCommands(scene: Scene): Generator<Command> {
    const view = scene.view;
    const scored: Array<{ hex: HexId; victim?: PlayerId; s: number }> = [];
    for (const [h, hex] of Object.entries(view.explored)) {
      if (hex.terrain === 'sea' || h === view.robber) continue;
      let s = dicePips(hex.number);
      const victims = new Map<PlayerId, number>();
      for (const v of hexVertices(h)) {
        const st = view.structures[v];
        if (!st) continue;
        if (st.owner === scene.me) s -= 4;
        else
          victims.set(st.owner, (victims.get(st.owner) ?? 0) + this.config.structures[st.kind].vp);
      }
      let best: PlayerId | undefined;
      let bestScore = 0;
      for (const [pid, w] of victims) {
        const p = view.players.find((x) => x.id === pid);
        const sc = w * 2 + (p?.cardCount ?? 0) * 0.3 + (p?.vp ?? 0) * 0.5;
        if (sc > bestScore) {
          bestScore = sc;
          best = pid;
        }
      }
      if (best) s += bestScore;
      scored.push({ hex: h, victim: best, s: s + nextFloat(this.rng) * 0.1 });
    }
    scored.sort((a, b) => b.s - a.s);
    for (const c of scored.slice(0, 10)) {
      yield c.victim
        ? { type: 'robber:move', hex: c.hex, victim: c.victim }
        : { type: 'robber:move', hex: c.hex };
    }
  }

  private fallbackRobber(scene: Scene): Command {
    const hexes = Object.entries(scene.view.explored)
      .filter(([h, x]) => x.terrain !== 'sea' && h !== scene.view.robber)
      .map(([h]) => h);
    const hex = hexes[Math.floor(nextFloat(this.rng) * hexes.length)] ?? scene.view.robber ?? '0,0';
    return { type: 'robber:move', hex };
  }

  // ---------- main phase ----------

  private *mainCommands(scene: Scene): Generator<Command> {
    // 1. things that are free and decisive
    yield* this.fightCommands(scene);
    // 2. spending
    yield* this.spendCommands(scene);
    // 3. moves
    yield* this.moveCommands(scene);
    // 4. use up very large hands (avoid the robber discard)
    yield* this.overflowTrades(scene);
  }

  // ----- spending -----

  private bankRatio(scene: Scene): number {
    const hasPort = Object.values(scene.view.structures).some(
      (s) => s.owner === scene.me && s.port,
    );
    return hasPort ? this.config.portRatio : this.config.bankRatio;
  }

  /** A bank trade that moves us closer to paying `cost` (undefined when nothing helps). */
  private tradeToward(scene: Scene, cost: Bag): Command | undefined {
    if (this.trades >= 6) return undefined;
    const ratio = this.bankRatio(scene);
    const missing = RESOURCES.filter((r) => bagGet(cost, r) > bagGet(scene.hand, r)).sort(
      (a, b) => bagGet(cost, b) - bagGet(scene.hand, b) - (bagGet(cost, a) - bagGet(scene.hand, a)),
    );
    if (missing.length === 0) return undefined;
    const surplus = RESOURCES.map((r) => ({
      r,
      n: bagGet(scene.hand, r) - bagGet(cost, r),
    }))
      .filter((x) => x.n >= ratio)
      .sort((a, b) => b.n - a.n);
    const give = surplus[0];
    const get = missing[0];
    if (!give || !get || give.r === get) return undefined;
    return { type: 'trade:bank', give: { [give.r]: ratio }, get: { [get]: 1 } };
  }

  private *spendCommands(scene: Scene): Generator<Command> {
    const hand = scene.hand;
    for (const goal of this.spec.goals) {
      const { cmds, cost, blocking } = this.goalCommands(scene, goal);
      const cmd = this.pickFirst(cmds);
      if (!cmd) continue;
      if (canPay(hand, cost)) {
        yield cmd;
        continue;
      }
      const t = this.tradeToward(scene, cost);
      if (t && !this.failed.has(key(t))) {
        this.trades++;
        yield t;
      }
      // Save up for a goal that is nearly affordable instead of spending on lesser things.
      const missing = RESOURCES.reduce(
        (n, r) => n + Math.max(0, bagGet(cost, r) - bagGet(hand, r)),
        0,
      );
      if (blocking && missing <= 2 && bagTotal(hand) <= this.config.discardThreshold) return;
    }
  }

  private *overflowTrades(scene: Scene): Generator<Command> {
    if (bagTotal(scene.hand) <= this.config.discardThreshold + 1 || this.trades >= 6) return;
    const ratio = this.bankRatio(scene);
    const sorted = RESOURCES.map((r) => ({ r, n: bagGet(scene.hand, r) })).sort(
      (a, b) => b.n - a.n,
    );
    const most = sorted[0];
    const least = sorted[sorted.length - 1];
    if (most && least && most.n >= ratio && most.r !== least.r) {
      this.trades++;
      yield { type: 'trade:bank', give: { [most.r]: ratio }, get: { [least.r]: 1 } };
    }
  }

  private goalCommands(
    scene: Scene,
    goal: Goal,
  ): { cmds: Command[]; cost: Bag; blocking: boolean } {
    const c = this.config.costs;
    const view = scene.view;
    const mine = scene.myStructures();
    const stacks = scene.myStacks();
    const supply = this.supply(scene);
    switch (goal) {
      case 'settlement': {
        const spots = this.settlementSpots(scene);
        return {
          cmds: spots.slice(0, 4).map((v): Command => ({ type: 'build:settlement', vertex: v })),
          cost: c.settlement,
          blocking: spots.length > 0,
        };
      }
      case 'colony': {
        const cmds: Command[] = [];
        for (const s of stacks) {
          if ((s.units.transport ?? 0) > 0 && this.colonyOk(scene, s.vertex)) {
            cmds.push({ type: 'colonize', transportId: s.id });
          }
        }
        return { cmds, cost: c.settlement, blocking: cmds.length > 0 };
      }
      case 'village': {
        // Settlements that are no good for a port become gathering (or fortress for turtles).
        const archetype: Archetype = this.spec.guards >= 4 ? 'fortress' : 'gathering';
        const cmds = mine
          .filter(([, s]) => s.kind === 'settlement')
          .sort((a, b) => scene.pips(b[0]) - scene.pips(a[0]))
          .map(([v]): Command => ({ type: 'upgrade:village', vertex: v, archetype }));
        return { cmds, cost: c.village, blocking: false };
      }
      case 'city': {
        const cmds = mine
          .filter(([, s]) => s.kind === 'village')
          .sort((a, b) => scene.pips(b[0]) - scene.pips(a[0]))
          .map(([v]): Command => ({ type: 'upgrade:city', vertex: v }));
        return { cmds, cost: c.city, blocking: cmds.length > 0 };
      }
      case 'road': {
        const e = this.roadToward(scene);
        const roads = Object.values(view.roads).filter((r) => r.owner === scene.me).length;
        const cmds: Command[] =
          e && roads < 6 + mine.length * 3 ? [{ type: 'build:road', edge: e }] : [];
        return { cmds, cost: c.road, blocking: false };
      }
      case 'port': {
        const has = mine.some(([, s]) => s.port);
        if (has) return { cmds: [], cost: c.village, blocking: false };
        const cmds = mine
          .filter(
            ([v, s]) =>
              s.kind === 'settlement' &&
              scene.landCount(v) < 3 &&
              this.berthsOf(scene, v).length > 0,
          )
          .sort((a, b) => scene.pips(b[0]) - scene.pips(a[0]))
          .map(([v]): Command => ({ type: 'upgrade:village', vertex: v, archetype: 'port' }));
        return { cmds, cost: c.village, blocking: false };
      }
      case 'capital': {
        const vp = view.players.find((p) => p.id === scene.me)?.vp ?? 0;
        const late = vp >= view.settings.vpTarget - 4 || view.turn.n > view.players.length * 12;
        const cmds = late
          ? mine
              .filter(([, s]) => s.kind === 'city')
              .sort((a, b) => scene.pips(b[0]) - scene.pips(a[0]))
              .slice(0, mine.some(([, s]) => s.kind === 'capital') ? 0 : 1)
              .map(([v]): Command => ({ type: 'upgrade:capital', vertex: v }))
          : [];
        return { cmds, cost: c.capital, blocking: false };
      }
      case 'transport': {
        const have = stacks.reduce((n, s) => n + (s.units.transport ?? 0), 0);
        const port = this.stagingPort(scene);
        const cmds: Command[] =
          port && have < this.spec.transports && mine.length >= 2
            ? [{ type: 'recruit', vertex: port, unit: 'transport', count: 1 }]
            : [];
        return { cmds, cost: c.transport, blocking: false };
      }
      case 'frigate': {
        const have = stacks.reduce((n, s) => n + (s.units.frigate ?? 0), 0);
        const port = this.stagingPort(scene);
        const cmds: Command[] =
          port && have < this.spec.frigates
            ? [{ type: 'recruit', vertex: port, unit: 'frigate', count: 1 }]
            : [];
        return { cmds, cost: c.frigate, blocking: false };
      }
      case 'strike': {
        const port = this.stagingPort(scene);
        const transports = stacks.reduce((n, s) => n + (s.units.transport ?? 0), 0);
        const have = this.strikeSupply(scene);
        if (!port || transports === 0 || have >= this.spec.strikeSupply) {
          return { cmds: [], cost: c.archer, blocking: false };
        }
        const st = view.structures[port];
        const wantSiege =
          st !== undefined &&
          isCityOrAbove(st.kind) &&
          this.knownTargets(scene).some((t) => t.s.castle) &&
          !stacks.some((s) => (s.units.siege ?? 0) > 0 || (s.cargo?.siege ?? 0) > 0);
        const unit: LandUnit = wantSiege ? 'siege' : 'archer';
        if (supply.used + (this.config.units[unit].supply ?? 1) > supply.cap) {
          return { cmds: [], cost: c[unit], blocking: false };
        }
        return {
          cmds: [{ type: 'recruit', vertex: port, unit, count: 1 }],
          cost: c[unit],
          blocking: false,
        };
      }
      case 'guard': {
        const cmds: Command[] = [];
        const order = [...mine].sort((a, b) => scene.pips(b[0]) - scene.pips(a[0]));
        for (const [v] of order.slice(0, this.spec.guards)) {
          const guarded = scene
            .stacksAt(v)
            .some((s) => s.owner === scene.me && (s.units.infantry ?? 0) > 0);
          if (!guarded && supply.used + 1 <= supply.cap) {
            cmds.push({ type: 'recruit', vertex: v, unit: 'infantry', count: 1 });
          }
        }
        return { cmds, cost: c.infantry, blocking: false };
      }
    }
  }

  private supply(scene: Scene): { used: number; cap: number } {
    let cap = 0;
    for (const [, s] of scene.myStructures()) {
      cap += supplyOfStructure(s, this.config);
    }
    let used = 0;
    for (const st of scene.myStacks()) {
      used += supplyOfUnits(st.units, this.config);
      if (st.cargo) used += supplyOfUnits(st.cargo, this.config);
    }
    return { used, cap };
  }

  private strikeSupply(scene: Scene): number {
    let n = 0;
    for (const st of scene.myStacks()) {
      n += supplyOfUnits(strikeOf(st.units), this.config);
      if (st.cargo) n += supplyOfUnits(strikeOf(st.cargo), this.config);
    }
    return n;
  }

  private berthsOf(scene: Scene, v: VertexId): VertexId[] {
    return neighbourVertices(v).filter((n) => {
      const e = edgeBetween(v, n);
      return e !== undefined && scene.seaEdge(e) && !scene.structAt(n);
    });
  }

  /** The port where ships and the strike force gather: the best own port (cities first). */
  private stagingPort(scene: Scene): VertexId | undefined {
    const ports = Object.entries(scene.view.structures)
      .filter(([, s]) => s.owner === scene.me && s.port)
      .sort(
        (a, b) =>
          (isCityOrAbove(b[1].kind) ? 1 : 0) - (isCityOrAbove(a[1].kind) ? 1 : 0) ||
          (a[0] < b[0] ? -1 : 1),
      );
    return ports[0]?.[0];
  }

  // ----- board planning -----

  private settlementSpots(scene: Scene): VertexId[] {
    const cands = new Set<VertexId>();
    for (const e of Object.keys(scene.view.roads)) {
      if (!scene.ownRoad(e)) continue;
      for (const v of verticesOfEdge(e)) cands.add(v);
    }
    const out: Array<{ v: VertexId; s: number }> = [];
    for (const v of cands) {
      if (!scene.isLandVertex(v) || scene.breaksDistance(v)) continue;
      if (scene.foreignAt(v).land) continue;
      out.push({ v, s: this.siteScore(scene, v) });
    }
    return out.sort((a, b) => b.s - a.s).map((x) => x.v);
  }

  private siteScore(scene: Scene, v: VertexId): number {
    const have = new Set<Res>();
    for (const [sv] of scene.myStructures()) for (const r of scene.resourcesAt(sv)) have.add(r);
    let s = scene.pips(v);
    for (const r of scene.resourcesAt(v)) if (!have.has(r)) s += 1.5;
    if (scene.landCount(v) < 3) s += 0.5;
    return s + nextFloat(this.rng) * 0.05;
  }

  /** First road of the cheapest route to a free settlement spot (or undefined). */
  private roadToward(scene: Scene): EdgeId | undefined {
    if (this.settlementSpots(scene).length > 0) return undefined; // already have somewhere to build
    const start = new Set<VertexId>();
    for (const [v] of scene.myStructures()) start.add(v);
    for (const e of Object.keys(scene.view.roads)) {
      if (scene.ownRoad(e)) for (const v of verticesOfEdge(e)) start.add(v);
    }
    const prev = new Map<VertexId, { from: VertexId | null; edge?: EdgeId; dist: number }>();
    let frontier: VertexId[] = [];
    for (const v of start) {
      prev.set(v, { from: null, dist: 0 });
      frontier.push(v);
    }
    let best: { v: VertexId; s: number } | undefined;
    for (let depth = 1; depth <= 4 && frontier.length > 0; depth++) {
      const next: VertexId[] = [];
      for (const v of frontier) {
        for (const n of neighbourVertices(v)) {
          if (prev.has(n)) continue;
          const e = edgeBetween(v, n);
          if (!e || !scene.landEdge(e) || scene.view.roads[e]) continue;
          const here = scene.structAt(v);
          if (here && here.owner !== scene.me) continue;
          if (scene.foreignAt(n).structure) continue;
          prev.set(n, { from: v, edge: e, dist: depth });
          next.push(n);
          if (scene.isLandVertex(n) && !scene.breaksDistance(n) && !scene.foreignAt(n).land) {
            const s = this.siteScore(scene, n) - depth * 0.8;
            if (!best || s > best.s) best = { v: n, s };
          }
        }
      }
      if (best) break;
      frontier = next;
    }
    if (!best) return undefined;
    let cur = best.v;
    let edge: EdgeId | undefined;
    for (;;) {
      const p = prev.get(cur);
      if (!p || p.from === null) break;
      edge = p.edge;
      cur = p.from;
    }
    return edge;
  }

  private colonyOk(scene: Scene, v: VertexId): boolean {
    if (!scene.allKnown(v)) return false;
    const land = scene.landCount(v);
    if (land < 1 || land > 2) return false;
    if (scene.breaksDistance(v)) return false;
    return scene.pips(v) >= 3;
  }

  // ----- targets -----

  private knownTargets(scene: Scene): Array<{ v: VertexId; s: KnownStructure }> {
    const out = new Map<VertexId, KnownStructure>();
    for (const [v, s] of Object.entries(scene.view.structures)) {
      if (s.owner !== scene.me) out.set(v, { ...s, live: true });
    }
    for (const v of Object.keys(scene.view.ghosts)) {
      const s = scene.structAt(v);
      if (s && s.owner !== scene.me) out.set(v, s);
    }
    for (const v of Object.values(scene.view.beacons)) {
      const s = scene.structAt(v);
      if (s && s.owner !== scene.me && !out.has(v)) out.set(v, s);
    }
    return [...out].map(([v, s]) => ({ v, s }));
  }

  /** Forecast of `units` attacking the known contents of `target`. */
  private odds(scene: Scene, units: UnitCounts, target: VertexId, amphibious: boolean): number {
    const f = scene.foreignAt(target);
    const seen = scene.vertexSeen(target);
    const res = forecast({
      attackers: units,
      defenders: f.land?.units ?? {},
      structure: f.structure
        ? { kind: f.structure.kind, castle: f.structure.castle, archetype: f.structure.archetype }
        : undefined,
      terrains: hexesOfVertex(target).map((h) => scene.terrain(h)),
      amphibious,
      unknownDefence: seen ? 0 : 1.5,
      config: this.config,
    });
    return res.castleHolds ? 0 : res.winChance;
  }

  // ----- fighting -----

  private *fightCommands(scene: Scene): Generator<Command> {
    if (!this.spec.attack) return;
    for (const st of scene.myStacks()) {
      if ((st.mpLeft ?? 0) <= 0) continue;
      if (isShipStack(st)) {
        // assault from a transport
        const cargo = strikeOf((st.cargo ?? {}) as UnitCounts);
        if (supplyOfUnits(cargo, this.config) === 0) {
          yield* this.hunt(scene, st);
          continue;
        }
        for (const n of neighbourVertices(st.vertex)) {
          const f = scene.foreignAt(n);
          if (!f.structure && !f.land) continue;
          if (!scene.isLandVertex(n)) continue;
          if (this.odds(scene, cargo, n, true) >= this.threshold) {
            yield { type: 'unload', shipId: st.id, vertex: n, units: cargo };
          }
        }
        continue;
      }
      const strike = strikeOf(st.units);
      if (supplyOfUnits(strike, this.config) === 0) continue;
      const prev = scene.landReach(st.vertex, 6);
      let best: { v: VertexId; score: number } | undefined;
      for (const v of prev.keys()) {
        if (v === st.vertex) continue;
        const f = scene.foreignAt(v);
        if (!f.structure && !f.land) continue;
        const p = this.odds(scene, strike, v, false);
        if (p < this.threshold) continue;
        const depth = scene.pathTo(prev, v).length;
        const score = p + (f.structure ? 0.5 : 0) - depth * 0.1;
        if (!best || score > best.score) best = { v, score };
      }
      if (!best) continue;
      const path = scene.pathTo(prev, best.v);
      const only =
        Object.keys(st.units).length === Object.keys(strike).length &&
        STRIKE.every((u) => (st.units[u] ?? 0) === (strike[u] ?? 0)) &&
        supplyOfUnits(st.units, this.config) === supplyOfUnits(strike, this.config);
      const split = only ? undefined : strike;
      if (path.length === 1) {
        if (only) yield { type: 'attack', stackId: st.id, targetVertex: best.v };
        else yield { type: 'move', stackId: st.id, path, split };
      } else {
        yield split
          ? { type: 'move', stackId: st.id, path: this.affordable(scene, st, path), split }
          : { type: 'move', stackId: st.id, path: this.affordable(scene, st, path) };
      }
    }
  }

  /** Longest prefix of a land path the stack can pay for with its movement points. */
  private affordable(scene: Scene, st: ViewStack, path: VertexId[]): VertexId[] {
    let mp = st.mpLeft ?? 0;
    let here = st.vertex;
    const out: VertexId[] = [];
    for (const v of path) {
      const e = edgeBetween(here, v);
      const cost = e && scene.ownRoad(e) ? 0.5 : 1;
      if (mp < cost) break;
      mp -= cost;
      out.push(v);
      here = v;
    }
    return out.length > 0 ? out : path.slice(0, 1);
  }

  /** A warship stack attacks visible enemy ships it can reach. */
  private *hunt(scene: Scene, st: ViewStack): Generator<Command> {
    if ((st.units.frigate ?? 0) + (st.units.galleon ?? 0) === 0) return;
    for (const n of neighbourVertices(st.vertex)) {
      const e = edgeBetween(st.vertex, n);
      const f = scene.foreignAt(n);
      if (!e || !f.ships || !scene.seaEdge(e)) continue;
      const res = forecast({
        attackers: st.units,
        defenders: f.ships.units,
        terrains: [],
        config: this.config,
      });
      if (res.winChance >= this.threshold) {
        yield { type: 'attack', stackId: st.id, targetVertex: n };
      }
    }
  }

  // ----- moving -----

  private *moveCommands(scene: Scene): Generator<Command> {
    const stacks = scene.myStacks();
    const staging = this.stagingPort(scene);

    // load strike units that stand next to a transport
    if (this.spec.attack) {
      for (const land of stacks) {
        if (isShipStack(land) || (land.mpLeft ?? 0) <= 0) continue;
        const strike = strikeOf(land.units);
        if (supplyOfUnits(strike, this.config) === 0) continue;
        for (const ship of stacks) {
          if ((ship.units.transport ?? 0) === 0) continue;
          const near =
            ship.vertex === land.vertex ||
            (neighbourVertices(land.vertex).includes(ship.vertex) &&
              edgeBetween(land.vertex, ship.vertex) !== undefined);
          if (!near) continue;
          const cap = (ship.units.transport ?? 0) * (this.config.units.transport.cargoSupply ?? 0);
          let free = cap - supplyOfUnits((ship.cargo ?? {}) as UnitCounts, this.config);
          const part: UnitCounts = {};
          for (const u of STRIKE) {
            for (let i = 0; i < (strike[u] ?? 0); i++) {
              const s = this.config.units[u].supply ?? 1;
              if (free < s) break;
              part[u] = (part[u] ?? 0) + 1;
              free -= s;
            }
          }
          if (supplyOfUnits(part, this.config) > 0) {
            yield { type: 'load', stackId: land.id, shipId: ship.id, units: part };
          }
        }
      }
    }

    for (const st of stacks) {
      if ((st.mpLeft ?? 0) <= 0 || !isShipStack(st)) continue;
      const reach = scene.seaReach(st.vertex);
      const mp = st.mpLeft ?? 0;
      const step = this.config.ships.stepCost;
      const maxSteps = Math.max(1, Math.floor(mp / step));
      const go = (goal: VertexId): Command | undefined => {
        if (goal === st.vertex || !reach.has(goal)) return undefined;
        const full = scene.pathTo(reach, goal);
        const path = full.slice(0, maxSteps);
        if (path.length === 0) return undefined;
        return { type: 'move', stackId: st.id, path };
      };
      const cargo = strikeOf((st.cargo ?? {}) as UnitCounts);
      const cargoSupply = supplyOfUnits(cargo, this.config);

      if ((st.units.transport ?? 0) > 0) {
        if (cargoSupply > 0) {
          const cap = (st.units.transport ?? 0) * (this.config.units.transport.cargoSupply ?? 0);
          const ready = cargoSupply >= Math.min(3, cap) || this.strikeSupply(scene) <= cargoSupply;
          if (this.spec.attack && ready) {
            const goal = this.bestInvasionGoal(scene, st.vertex, reach, cargo);
            const cmd = goal && go(goal);
            if (cmd) yield cmd;
          }
          continue;
        }
        // empty transport
        const wantsArmy = this.spec.attack && this.strikeSupply(scene) > 0 && staging;
        if (wantsArmy) {
          const near = new Set<VertexId>([
            staging as VertexId,
            ...this.berthsOf(scene, staging as VertexId),
          ]);
          if (!near.has(st.vertex)) {
            const goal = [...near].find((v) => reach.has(v));
            const cmd = goal && go(goal);
            if (cmd) yield cmd;
          }
          continue;
        }
        if (this.spec.colonize && bagTotal(scene.hand) >= 4) {
          const goal = this.bestColony(scene, st.vertex, reach);
          const cmd = goal && go(goal);
          if (cmd) yield cmd;
        }
        continue;
      }
      if ((st.units.frigate ?? 0) + (st.units.galleon ?? 0) > 0) continue; // warships stay as guards
      if ((st.units.scoutShip ?? 0) > 0) {
        const goal = this.bestExploreGoal(scene, st.vertex, reach, maxSteps);
        const cmd = goal && go(goal);
        if (cmd) {
          const mixed = Object.keys(st.units).length > 1 || (st.units.scoutShip ?? 0) > 1;
          yield mixed && cmd.type === 'move' ? { ...cmd, split: { scoutShip: 1 } } : cmd;
        }
      }
    }
  }

  private bestInvasionGoal(
    scene: Scene,
    from: VertexId,
    reach: Map<VertexId, VertexId | null>,
    cargo: UnitCounts,
  ): VertexId | undefined {
    let best: { goal: VertexId; score: number } | undefined;
    for (const t of this.knownTargets(scene)) {
      const p = this.odds(scene, cargo, t.v, true);
      if (p < this.threshold) continue;
      for (const n of neighbourVertices(t.v)) {
        if (!reach.has(n) && n !== from) continue;
        const depth = n === from ? 0 : scene.pathTo(reach, n).length;
        const score = p * (isCityOrAbove(t.s.kind) ? 1.4 : 1) - depth * 0.04;
        if (!best || score > best.score) best = { goal: n, score };
      }
    }
    return best?.goal;
  }

  private bestColony(
    scene: Scene,
    from: VertexId,
    reach: Map<VertexId, VertexId | null>,
  ): VertexId | undefined {
    let best: { v: VertexId; score: number } | undefined;
    for (const v of reach.keys()) {
      if (v === from || !this.colonyOk(scene, v)) continue;
      const depth = scene.pathTo(reach, v).length;
      const score = scene.pips(v) + scene.resourcesAt(v).size - depth * 0.3;
      if (!best || score > best.score) best = { v, score };
    }
    return best?.v;
  }

  private bestExploreGoal(
    scene: Scene,
    from: VertexId,
    reach: Map<VertexId, VertexId | null>,
    maxSteps: number,
  ): VertexId | undefined {
    const unknownAround = (v: VertexId): number => {
      let n = 0;
      const [h0] = hexesOfVertex(v);
      if (!h0) return 0;
      const c = parseHexId(h0);
      for (let dq = -3; dq <= 3; dq++) {
        for (let dr = Math.max(-3, -dq - 3); dr <= Math.min(3, -dq + 3); dr++) {
          const id = `${c.q + dq},${c.r + dr}`;
          if (!scene.view.explored[id] && scene.onMap(id)) n++;
        }
      }
      return n;
    };
    let best: { v: VertexId; score: number } | undefined;
    const here = unknownAround(from);
    for (const v of reach.keys()) {
      if (v === from) continue;
      const depth = scene.pathTo(reach, v).length;
      if (depth > maxSteps) continue;
      const score = unknownAround(v) - here * 0.5 + nextFloat(this.rng) * 0.5;
      if (!best || score > best.score) best = { v, score };
    }
    return best && best.score > 0 ? best.v : undefined;
  }
}

const hexVertices = verticesOfHex;
