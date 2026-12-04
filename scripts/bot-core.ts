// Headless bot client shared by scripts/bots.mjs (load test, seat filler) and the Playwright e2e
// test (which uses it to place the opening pieces through the real protocol).
//
// A bot may only do what a browser could do: send protocol events and read PlayerViews. It never
// touches server code or the secret GameState. Its moves are picked with the shared pure
// helpers (legalActions and the coords helpers), the same ones the UI uses.
import {
  bestDiscard,
  edgesOfVertex,
  hexCorners,
  legalActions,
  verticesOfEdge,
  type Ack,
  type ClientToServerEvents,
  type Command,
  type JoinedInfo,
  type LegalAction,
  type PlayerView,
  type RoomInfo,
  type ServerToClientEvents,
  type Settings,
} from '@catan/shared';
import { io, type Socket } from 'socket.io-client';

export type BotSocket = Socket<ServerToClientEvents, ClientToServerEvents>;
type Joined = JoinedInfo & { room: RoomInfo };

/** Small seeded PRNG (mulberry32) so a bot run can be repeated with --seed. */
export function makeRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface BotStats {
  commands: number;
  /** Server refused a command the bot thought legal (the view is fog-limited, so a few are normal). */
  rejected: number;
  rejectedSamples: string[];
  /** Anything that should never happen: timeouts, disconnects, protocol errors. */
  errors: string[];
  viewBytes: number[];
  ackMs: number[];
  /** From "it became my turn" to "my turn:end was acknowledged". */
  turnMs: number[];
  turnsPlayed: number;
}

export interface BotOptions {
  url: string;
  name: string;
  seed?: number;
  /** Max extra actions per turn before ending it (default 3). */
  maxActionsPerTurn?: number;
}

const ACK_TIMEOUT_MS = 8000;

export class Bot {
  readonly name: string;
  readonly socket: BotSocket;
  readonly stats: BotStats = {
    commands: 0,
    rejected: 0,
    rejectedSamples: [],
    errors: [],
    viewBytes: [],
    ackMs: [],
    turnMs: [],
    turnsPlayed: 0,
  };
  identity: Joined | null = null;
  room: RoomInfo | null = null;
  view: PlayerView | null = null;
  /** Called after each own turn:end. */
  onTurnEnded?: (bot: Bot) => void;

  private readonly rng: () => number;
  private readonly maxActions: number;
  private running = false;
  private again = false;
  private stopped = false;
  /** Set by play(): until then the bot only observes. */
  private autoplay = false;
  private waiting: Array<() => void> = [];
  private turnKey = '';
  /** Send times of the last second, to stay under the server's 20 requests/second limit. */
  private sent: number[] = [];
  /** Command types the server answered with "Not implemented yet": never tried again. */
  private readonly unsupported = new Set<string>();
  private actionsThisTurn = 0;
  private turnStart = 0;

  constructor(opts: BotOptions) {
    this.name = opts.name;
    this.rng = makeRng(opts.seed ?? Math.floor(Math.random() * 2 ** 32));
    this.maxActions = opts.maxActionsPerTurn ?? 3;
    this.socket = io(`${opts.url.replace(/\/$/, '')}/game`, {
      transports: ['websocket'],
      reconnection: false,
    });
    this.socket.on('view', ({ view }) => {
      this.stats.viewBytes.push(Buffer.byteLength(JSON.stringify({ view, rev: view.rev })));
      if (!this.view || this.view.gameId !== view.gameId || view.rev >= this.view.rev) {
        this.view = view;
      }
      for (const w of this.waiting.splice(0)) w();
      void this.pump();
    });
    this.socket.on('room', (room) => {
      this.room = room;
    });
    this.socket.on('error', ({ message }) => this.stats.errors.push(`server error: ${message}`));
    this.socket.on('disconnect', (reason) => {
      if (!this.stopped) this.stats.errors.push(`disconnected: ${reason}`);
    });
  }

  // ---------- connection and lobby ----------

  connect(): Promise<void> {
    return new Promise((resolve, reject) => {
      if (this.socket.connected) return resolve();
      this.socket.once('connect', () => resolve());
      this.socket.once('connect_error', (e) => reject(e));
    });
  }

  /** Send a request and wait for its ack. Resolves {ok:false} on timeout instead of throwing. */
  call<T extends object = object>(event: keyof ClientToServerEvents, payload?: unknown) {
    return new Promise<Ack<T>>((resolve) => {
      const started = performance.now();
      const emitter = this.socket.timeout(ACK_TIMEOUT_MS) as unknown as {
        emit: (e: string, ...a: unknown[]) => void;
      };
      const args = payload === undefined ? [] : [payload];
      emitter.emit(event, ...args, (err: Error | null, res: Ack<T>) => {
        this.stats.ackMs.push(performance.now() - started);
        if (err) {
          if (!this.stopped) this.stats.errors.push(`${event}: no ack within ${ACK_TIMEOUT_MS} ms`);
          return resolve({ ok: false, error: 'timeout' });
        }
        resolve(res);
      });
    });
  }

  async create(settings?: Partial<Settings>, password?: string): Promise<Joined> {
    const res = await this.call<Joined>('room:create', { name: this.name, settings, password });
    return this.remember(res);
  }

  async join(code: string, password?: string): Promise<Joined> {
    const res = await this.call<Joined>('room:join', { code, name: this.name, password });
    return this.remember(res);
  }

  async rejoin(identity: Pick<JoinedInfo, 'code' | 'token'>): Promise<Joined> {
    const res = await this.call<Joined>('room:rejoin', identity);
    return this.remember(res);
  }

  private remember(res: Ack<Joined>): Joined {
    if (!res.ok) throw new Error(`${this.name}: ${res.error}`);
    this.identity = res;
    this.room = res.room;
    return res;
  }

  start() {
    return this.call('room:start');
  }

  stop() {
    this.stopped = true;
    this.socket.disconnect();
  }

  // ---------- waiting helpers ----------

  /** Resolves with the next view (or the current one when `predicate` already holds). */
  waitForView(predicate: (v: PlayerView) => boolean, timeoutMs = 10000): Promise<PlayerView> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error(`${this.name}: timed out waiting for view`)),
        timeoutMs,
      );
      const check = () => {
        if (this.view && predicate(this.view)) {
          clearTimeout(timer);
          resolve(this.view);
        } else this.waiting.push(check);
      };
      check();
    });
  }

  // ---------- playing ----------

  /** Start reacting to views by playing automatically. */
  play() {
    this.stopped = false;
    this.autoplay = true;
    void this.pump();
  }

  /** Human-readable summary of what this bot currently sees, for stall diagnostics. */
  describe(): string {
    const v = this.view;
    if (!v) return `${this.name}: no view`;
    return `${this.name}: rev ${v.rev} phase ${v.turn.phase} active ${v.turn.activePlayer} me ${v.me} setup ${JSON.stringify(v.setup ?? null)}`;
  }

  /** Let the bot act only while `until(view)` is false (e.g. stop after setup). */
  haltWhen?: (v: PlayerView) => boolean;

  private async pump(): Promise<void> {
    if (!this.autoplay) return;
    if (this.running) {
      this.again = true;
      return;
    }
    this.running = true;
    try {
      do {
        this.again = false;
        while (!this.stopped && this.view && !this.view.winner) {
          if (this.haltWhen?.(this.view)) break;
          const acted = await this.step(this.view);
          if (!acted) break;
        }
      } while (this.again && !this.stopped);
    } finally {
      this.running = false;
    }
  }

  private pick<T>(items: T[]): T | undefined {
    return items[Math.floor(this.rng() * items.length)];
  }

  private shuffled<T>(items: T[]): T[] {
    const a = [...items];
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(this.rng() * (i + 1));
      [a[i], a[j]] = [a[j] as T, a[i] as T];
    }
    return a;
  }

  private async throttle(): Promise<void> {
    for (;;) {
      const now = Date.now();
      this.sent = this.sent.filter((t) => now - t < 1000);
      if (this.sent.length < 14) break;
      await new Promise((r) => setTimeout(r, (this.sent[0] as number) + 1000 - now + 5));
    }
    this.sent.push(Date.now());
  }

  /** Try commands in order until the server accepts one. Returns whether one was accepted. */
  private async tryCommands(commands: Command[]): Promise<boolean> {
    for (const command of commands) {
      if (this.unsupported.has(command.type)) continue;
      const before = this.view?.rev ?? -1;
      this.stats.commands++;
      await this.throttle();
      let res = await this.call('command', command);
      if (!res.ok && /slow down/i.test(res.error)) {
        await new Promise((r) => setTimeout(r, 400));
        await this.throttle();
        res = await this.call('command', command);
      }
      if (res.ok) {
        // The new view usually arrives with or right after the ack; wait for it so the next step
        // looks at fresh state.
        await this.waitForView((v) => v.rev > before, 3000).catch(() => undefined);
        return true;
      }
      if (/not implemented/i.test(res.error)) this.unsupported.add(command.type);
      else if (res.error !== 'timeout') {
        this.stats.rejected++;
        if (this.stats.rejectedSamples.length < 5)
          this.stats.rejectedSamples.push(`${command.type}: ${res.error}`);
      }
    }
    return false;
  }

  /** One decision. Returns false when there is nothing to do (not my turn / stuck). */
  private async step(view: PlayerView): Promise<boolean> {
    const owed = view.pendingDiscards?.[view.me];
    if (owed) {
      return this.tryCommands([{ type: 'robber:discard', cards: bestDiscard(view.hand, owed) }]);
    }
    const mine = view.turn.activePlayer === view.me;
    if (view.turn.phase === 'setup') {
      if (!view.setup || view.setup.activePlayer !== view.me) return false;
      return this.tryCommands(this.setupCandidates(view));
    }
    if (!mine) return false;

    const key = `${view.turn.n}:${view.turn.activePlayer}`;
    if (key !== this.turnKey) {
      this.turnKey = key;
      this.actionsThisTurn = 0;
      this.turnStart = performance.now();
    }

    switch (view.turn.phase) {
      case 'roll':
        return this.tryCommands([{ type: 'turn:roll' }]);
      case 'robber':
        return this.tryCommands(this.robberCandidates(view));
      case 'main': {
        if (this.actionsThisTurn < this.maxActions) {
          this.actionsThisTurn++;
          const options = this.mainCandidates(view);
          // One accepted random action per step; rejected ones are skipped quickly.
          if (options.length > 0 && (await this.tryCommands(this.shuffled(options).slice(0, 3)))) {
            return true;
          }
        }
        const ok = await this.tryCommands([{ type: 'turn:end' }]);
        if (ok) {
          this.stats.turnsPlayed++;
          this.stats.turnMs.push(performance.now() - this.turnStart);
          this.onTurnEnded?.(this);
        }
        return ok;
      }
      default:
        return false;
    }
  }

  // ---------- one-off actions (used by the e2e test) ----------

  /** Build one thing of the given command types (e.g. ['build:road']) if any is legal now. */
  async buildOne(types: Array<Command['type']>): Promise<boolean> {
    if (!this.view) return false;
    const options = this.mainCandidates(this.view).filter((c) => types.includes(c.type));
    return this.tryCommands(this.shuffled(options).slice(0, 5));
  }

  /** Move the robber somewhere legal (after a 7). */
  async moveRobber(): Promise<boolean> {
    return this.view ? this.tryCommands(this.robberCandidates(this.view)) : false;
  }

  // ---------- candidate generation (only PlayerView + shared helpers) ----------

  private enabled(
    view: PlayerView,
    kind: 'vertex' | 'edge' | 'hex' | 'stack',
    id: string,
  ): LegalAction[] {
    return legalActions(view, { kind, id }).filter((a) => a.enabled);
  }

  private setupCandidates(view: PlayerView): Command[] {
    const setup = view.setup;
    if (!setup) return [];
    if (setup.sub === 'road') {
      const edges = setup.lastVertex ? edgesOfVertex(setup.lastVertex) : [];
      return this.shuffled(edges).flatMap((e) =>
        this.enabled(view, 'edge', e).map((a) => a.command),
      );
    }
    const vertices = new Set<string>();
    for (const hex of Object.values(view.explored))
      for (const v of hexCorners(hex)) vertices.add(v);
    return this.shuffled([...vertices]).flatMap((v) =>
      this.enabled(view, 'vertex', v).map((a) => a.command),
    );
  }

  private robberCandidates(view: PlayerView): Command[] {
    const hexes = Object.keys(view.explored);
    return this.shuffled(hexes)
      .flatMap((h) => this.enabled(view, 'hex', h).map((a) => a.command))
      .slice(0, 5);
  }

  private mainCandidates(view: PlayerView): Command[] {
    const out: Command[] = [];
    const vertices = new Set<string>();
    const edges = new Set<string>();
    for (const [v, s] of Object.entries(view.structures)) {
      if (s.owner !== view.me) continue;
      vertices.add(v);
      for (const e of edgesOfVertex(v)) edges.add(e);
    }
    for (const [e, r] of Object.entries(view.roads)) {
      if (r.owner !== view.me) continue;
      for (const v of verticesOfEdge(e)) {
        vertices.add(v);
        for (const e2 of edgesOfVertex(v)) edges.add(e2);
      }
    }
    for (const v of vertices) out.push(...this.enabled(view, 'vertex', v).map((a) => a.command));
    for (const e of edges) out.push(...this.enabled(view, 'edge', e).map((a) => a.command));
    for (const s of Object.values(view.stacks)) {
      if (s.owner !== view.me) continue;
      const acts = this.enabled(view, 'stack', s.id);
      const moves = acts.filter((a) => a.command.type === 'move');
      const m = this.pick(moves);
      if (m) out.push(m.command);
    }
    // Keep it cheap and varied: bias to builds over unit churn by capping recruits.
    return out;
  }
}
