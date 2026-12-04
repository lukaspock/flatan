// A running game inside a room: owns the GameState, applies commands through the shared rules,
// runs the turn timer and produces per-player views. The server NEVER sends GameState, only
// PlayerView built by buildView (Plan 7.5).
//
// Everything that changes the state is a JournalEntry that goes through the pure function
// reduceEntry(). The same function runs live and when a game is rebuilt from the database, which
// is what makes "snapshot + replay" produce an identical state.
import {
  buildView,
  createInitialState,
  makeRng,
  randomDiscard,
  randomSetupCommand,
  type Ack,
  type Command,
  type GameState,
  type MapResult,
  type PlayerView,
  type Settings,
} from '@catan/shared';
import type { Deps } from './deps';
import type { JournalEntry, LoadedRoom, Repository, SnapshotData } from './persistence';

// ---------- pure state transitions ----------

export interface Core {
  state: GameState;
  /** Consecutive turn timeouts per player. */
  timeouts: Record<string, number>;
}

type StepDeps = Pick<Deps, 'applyCommand' | 'idleDelayMs' | 'maxTimeouts'>;
type Step = { ok: true; core: Core } | { ok: false; error: string };

/** Identifies "whose turn is it, and which one". When this changes the turn timer restarts. */
export function turnKey(state: GameState): string {
  if (state.turn.phase === 'setup' && state.setup) {
    // Setup has no turns: every placement step (settlement, then road) gets its own timer.
    return `s:${state.setup.step}:${state.setup.sub}:${state.winner ?? ''}`;
  }
  return `t:${state.turn.index}:${state.turn.n}:${state.winner ?? ''}`;
}

/** Whose move it is: the player to place during setup, otherwise the active player. */
export function activePlayerId(state: GameState): string | undefined {
  if (state.turn.phase === 'setup' && state.setup) return state.setup.order[state.setup.step];
  return state.players[state.turn.index]?.id;
}

/** One answer for every place a player may not (or cannot know whether they may) act on. */
export const HIDDEN_SPOT = 'You cannot do that there.';

const STRICT_LOCATION_COMMANDS = new Set([
  'build:road',
  'build:settlement',
  'upgrade:city',
  'upgrade:village',
  'upgrade:capital',
]);
const LOOSE_LOCATION_COMMANDS = new Set([
  'setup:place',
  'recruit',
  'move',
  'attack',
  'pillage',
  'unload',
]);

/** Hex / vertex / edge ids a command names. */
function commandLocations(command: Command): string[] {
  const c = command as Record<string, unknown>;
  const out: string[] = [];
  for (const key of ['hex', 'vertex', 'edge', 'targetVertex']) {
    if (typeof c[key] === 'string') out.push(c[key]);
  }
  if (Array.isArray(c.path)) out.push(...c.path.filter((x): x is string => typeof x === 'string'));
  return out;
}

/**
 * Fog of war for ERROR TEXT (Plan 7.4). A rules error may only describe things the player can see.
 * With fog on, a failed command that names a spot with no explored land/sea around it (or one
 * that does not exist, or is malformed: all the same to the player) gets one generic answer. For
 * building commands the spot must also be inside current vision, otherwise "already a building
 * there" or "too close to another settlement" would reveal hidden pieces.
 * Successful commands are never changed.
 */
export function hideErrorDetails(state: GameState, playerId: string, command: Command): boolean {
  if (!state.settings.fog) return false;
  const strict = STRICT_LOCATION_COMMANDS.has(command.type);
  if (!strict && !LOOSE_LOCATION_COMMANDS.has(command.type)) return false;
  const { explored } = buildView(state, playerId);
  return commandLocations(command).some((id) => {
    const hexes = id.split('|').filter((h) => state.hexes[h]);
    if (hexes.length === 0 || !hexes.every((h) => explored[h])) return true;
    return strict && !hexes.some((h) => explored[h]?.visible);
  });
}

function withIdle(state: GameState, playerId: string, idle: boolean): GameState {
  return { ...state, players: state.players.map((p) => (p.id === playerId ? { ...p, idle } : p)) };
}

/** When the current turn should time out (undefined: no timer, e.g. setup or timer off). */
function timerEnd(state: GameState, at: number, deps: StepDeps): number | undefined {
  if (state.winner || state.settings.turnSeconds <= 0) {
    return undefined;
  }
  const active = state.players.find((p) => p.id === activePlayerId(state));
  return at + (active?.idle ? deps.idleDelayMs : state.settings.turnSeconds * 1000);
}

function withTimer(state: GameState, endsAt: number | undefined): GameState {
  return { ...state, turn: { ...state.turn, timerEndsAt: endsAt } };
}

export function reduceEntry(deps: StepDeps, core: Core, entry: JournalEntry): Step {
  const { state } = core;
  switch (entry.k) {
    case 'cmd': {
      const result = deps.applyCommand(state, entry.pid, entry.cmd, { now: entry.at });
      if (!result.ok) return { ok: false, error: result.error };
      let next = result.state;
      const timeouts = { ...core.timeouts };
      if (!entry.auto) {
        // The player is clearly present: forget earlier timeouts and the idle flag.
        delete timeouts[entry.pid];
        if (next.players.find((p) => p.id === entry.pid)?.idle)
          next = withIdle(next, entry.pid, false);
      }
      if (turnKey(next) !== turnKey(state)) next = withTimer(next, timerEnd(next, entry.at, deps));
      return { ok: true, core: { state: next, timeouts } };
    }
    case 'timeout': {
      const count = (core.timeouts[entry.pid] ?? 0) + 1;
      const timeouts = { ...core.timeouts, [entry.pid]: count };
      const next = count >= deps.maxTimeouts ? withIdle(state, entry.pid, true) : state;
      return { ok: true, core: { state: next, timeouts } };
    }
    case 'idle': {
      let next = withIdle(state, entry.pid, entry.idle);
      const timeouts = { ...core.timeouts };
      if (!entry.idle) delete timeouts[entry.pid];
      next = withTimer(next, timerEnd(next, entry.at, deps));
      return { ok: true, core: { state: next, timeouts } };
    }
    case 'timer':
      return {
        ok: true,
        core: { state: withTimer(state, timerEnd(state, entry.at, deps)), timeouts: core.timeouts },
      };
  }
}

// ---------- the session ----------

export interface SessionHooks {
  /** The state changed: push fresh views to everybody. */
  changed(): void;
  /** Tell everyone in the room something (chat fallback, timer messages). */
  notice(text: string): void;
  isConnected(playerId: string): boolean;
  /** The turn timer pauses while nobody is connected, so an abandoned game does not spin. */
  anyConnected(): boolean;
}

export interface Journal {
  append(seq: number, entry: JournalEntry): void;
  snapshot(data: SnapshotData): void;
}

export function repositoryJournal(repo: Repository, code: string): Journal {
  return {
    append: (seq, entry) => repo.appendEntry(code, seq, entry),
    snapshot: (data) => repo.saveSnapshot(code, data),
  };
}

export interface SessionInit {
  core: Core;
  /** Sequence number of the last journal entry already in `core`. */
  seq: number;
  deps: Deps;
  hooks: SessionHooks;
  journal: Journal;
}

export class GameSession {
  private core: Core;
  private seq: number;
  private readonly deps: Deps;
  private readonly hooks: SessionHooks;
  private readonly journal: Journal;
  private timer: unknown;
  private disposed = false;

  constructor(init: SessionInit) {
    this.core = init.core;
    this.seq = init.seq;
    this.deps = init.deps;
    this.hooks = init.hooks;
    this.journal = init.journal;
  }

  /** Read-only access for tests and admin tools. Never send this to a client. */
  get state(): GameState {
    return this.core.state;
  }

  /** Apply one command from one player. Returns the ack to send back to that player. */
  handleCommand(playerId: string, command: Command): Ack {
    const entry: JournalEntry = {
      k: 'cmd',
      pid: playerId,
      cmd: command,
      at: this.deps.clock.now(),
    };
    const step = reduceEntry(this.deps, this.core, entry);
    if (!step.ok) {
      // Chat is normally a rules command. Until a rules module handles it, relay it as a notice.
      if (command.type === 'chat' && step.error === 'Not implemented yet') {
        const name = this.core.state.players.find((p) => p.id === playerId)?.name;
        if (!name) return { ok: false, error: 'You are not in this game.' };
        this.hooks.notice(`${name}: ${command.text.trim()}`);
        return { ok: true };
      }
      return {
        ok: false,
        error: hideErrorDetails(this.core.state, playerId, command) ? HIDDEN_SPOT : step.error,
      };
    }
    this.commit(entry, step.core);
    return { ok: true };
  }

  /** The only way game data leaves the server: fog-filtered, and without secrets. */
  viewFor(playerId: string): PlayerView {
    const view = buildView(this.core.state, playerId);
    return {
      ...view,
      players: view.players.map((p) => ({ ...p, connected: this.hooks.isConnected(p.id) })),
    };
  }

  /** Seat released after the hold time (or reclaimed): the server plays this player's turns. */
  setIdle(playerId: string, idle: boolean): void {
    if (this.core.state.players.find((p) => p.id === playerId)?.idle === idle) return;
    const entry: JournalEntry = { k: 'idle', pid: playerId, idle, at: this.deps.clock.now() };
    const step = reduceEntry(this.deps, this.core, entry);
    if (step.ok) this.commit(entry, step.core);
  }

  /** Start the turn timer for the current turn (new game after restart, or setup done). */
  resume(): void {
    if (this.timer !== undefined) return; // already running: do not let reconnects stall a turn
    const { state } = this.core;
    if (state.settings.turnSeconds <= 0 || state.winner) return;
    const entry: JournalEntry = { k: 'timer', at: this.deps.clock.now() };
    const step = reduceEntry(this.deps, this.core, entry);
    if (step.ok) this.commit(entry, step.core, false);
  }

  dispose(): void {
    this.disposed = true;
    this.deps.clock.clearTimeout(this.timer);
    this.timer = undefined;
  }

  // ---------- internals ----------

  private commit(entry: JournalEntry, core: Core, notify = true): void {
    this.core = core;
    this.seq += 1;
    try {
      this.journal.append(this.seq, entry);
      if (this.seq % this.deps.snapshotEvery === 0) {
        this.journal.snapshot({
          seq: this.seq,
          rev: core.state.rev,
          state: core.state,
          timeouts: core.timeouts,
        });
      }
    } catch (err) {
      // Playing on without a saved game beats crashing every player's game.
      console.error('Could not save the game:', err);
    }
    this.armTimer();
    if (notify) this.hooks.changed();
  }

  private armTimer(): void {
    const { clock } = this.deps;
    clock.clearTimeout(this.timer);
    this.timer = undefined;
    const endsAt = this.core.state.turn.timerEndsAt;
    if (this.disposed || endsAt === undefined || this.core.state.winner) return;
    if (!this.hooks.anyConnected()) return;
    const key = turnKey(this.core.state);
    this.timer = clock.setTimeout(() => this.onTimeout(key), Math.max(0, endsAt - clock.now()));
  }

  /** Move the robber to the first explored land hex the rules accept (stealing if a choice is needed). */
  private autoRobber(pid: string, auto: (cmd: Command) => boolean): void {
    const state = this.core.state;
    const { explored } = buildView(state, pid);
    const hexes = Object.entries(explored)
      .filter(([id, h]) => h.terrain !== 'sea' && id !== state.robber)
      .map(([id]) => id)
      .sort();
    for (const hex of hexes) {
      const victims = [undefined, ...state.players.map((p) => p.id)];
      for (const victim of victims) {
        const cmd: Command = { type: 'robber:move', hex, ...(victim ? { victim } : {}) };
        const probe = reduceEntry(this.deps, this.core, { k: 'cmd', pid, cmd, at: 0, auto: true });
        if (probe.ok) {
          auto(cmd);
          return;
        }
      }
    }
  }

  /** Time is up for the active player: roll if needed, end the turn, count the timeout. */
  private onTimeout(key: string): void {
    this.timer = undefined;
    if (this.disposed || turnKey(this.core.state) !== key || !this.hooks.anyConnected()) return;
    const pid = activePlayerId(this.core.state);
    if (!pid) return;
    const at = this.deps.clock.now();
    const run = (entry: JournalEntry): boolean => {
      const step = reduceEntry(this.deps, this.core, entry);
      if (step.ok) this.commit(entry, step.core, false);
      return step.ok;
    };
    const auto = (cmd: Command) => run({ k: 'cmd', pid, cmd, at, auto: true });

    const { phase } = this.core.state.turn;
    if (phase === 'setup') {
      // Two placements per setup step: the settlement, then the road next to it.
      const rng = makeRng(this.deps.randomSeed());
      for (let i = 0; i < 2; i++) {
        const cmd = randomSetupCommand(this.core.state, pid, rng);
        if (!cmd || !auto(cmd)) break;
      }
    } else {
      if (phase === 'roll') auto({ type: 'turn:roll' });
      // Anybody who still owes cards after a 7 loses random ones: the game cannot wait for ever.
      for (const [owner, count] of Object.entries(this.core.state.pendingDiscards ?? {})) {
        const hand = this.core.state.players.find((p) => p.id === owner)?.hand;
        if (!hand) continue;
        const cards = randomDiscard(hand, count, makeRng(this.deps.randomSeed()));
        run({ k: 'cmd', pid: owner, cmd: { type: 'robber:discard', cards }, at, auto: true });
      }
      if (this.core.state.turn.phase === 'robber') this.autoRobber(pid, auto);
      auto({ type: 'turn:end' });
    }
    run({ k: 'timeout', pid, at });

    if (turnKey(this.core.state) === key) {
      // Could not end the turn (for example a discard is pending). Look again later.
      const name = this.core.state.players.find((p) => p.id === pid)?.name ?? 'A player';
      this.hooks.notice(`${name} ran out of time, but the turn could not be ended automatically.`);
      run({ k: 'timer', at });
    }
    this.hooks.changed();
  }
}

// ---------- creating and restoring games ----------

export interface StartInput {
  code: string;
  players: Array<{ id: string; name: string; colour: string }>;
  settings: Settings;
}

export type Started =
  { ok: true; session: GameSession; seed: number; rngSeed: number } | { ok: false; error: string };

/** Generate the map and the initial state, write the first snapshot. Never throws. */
export function startGame(
  input: StartInput,
  deps: Deps,
  hooks: SessionHooks,
  journal: Journal,
): Started {
  try {
    const seed = input.settings.seed ?? deps.randomSeed();
    // SECURITY: the PRNG seed must be independent of the public map seed, or clients could
    // regenerate the map and predict every dice roll.
    let rngSeed = deps.randomSeed();
    if (rngSeed === seed) rngSeed = deps.randomSeed();
    const map: MapResult = deps.generateMap(seed, input.players.length);
    const settings: Settings = { ...input.settings, seed };
    const state = createInitialState({
      id: input.code,
      seed,
      rngSeed,
      settings,
      players: input.players,
      map,
    });
    const session = new GameSession({
      core: { state, timeouts: {} },
      seq: 0,
      deps,
      hooks,
      journal,
    });
    journal.snapshot({ seq: 0, rev: state.rev, state, timeouts: {} });
    session.resume();
    return { ok: true, session, seed, rngSeed };
  } catch (err) {
    const reason = err instanceof Error ? err.message : 'unknown problem';
    return { ok: false, error: `Could not start the game: ${reason}.` };
  }
}

/** Rebuild a game from its latest snapshot plus the journal entries after it. Throws on mismatch. */
export function restoreGame(
  loaded: Pick<LoadedRoom, 'snapshot' | 'journal'>,
  deps: Deps,
  hooks: SessionHooks,
  journal: Journal,
): GameSession {
  const { snapshot } = loaded;
  if (!snapshot) throw new Error('no snapshot was saved for this game');
  let core: Core = { state: snapshot.state, timeouts: snapshot.timeouts };
  let seq = snapshot.seq;
  for (const item of loaded.journal) {
    const step = reduceEntry(deps, core, item.entry);
    if (!step.ok) throw new Error(`replay failed at entry ${item.seq}: ${step.error}`);
    core = step.core;
    seq = item.seq;
  }
  const session = new GameSession({ core, seq, deps, hooks, journal });
  session.resume(); // fresh timer for the current turn, so nobody loses a turn to the restart
  return session;
}

/** Replay helper for tests and tools: apply entries to a snapshot without any session. */
export function replayEntries(deps: StepDeps, from: Core, entries: JournalEntry[]): Core {
  let core = from;
  for (const entry of entries) {
    const step = reduceEntry(deps, core, entry);
    if (!step.ok) throw new Error(step.error);
    core = step.core;
  }
  return core;
}

/** Send every connected player their own view. `send` is injected so this stays testable. */
export function broadcastViews(
  players: Array<{ id: string; socketId?: string }>,
  session: GameSession | undefined,
  send: (socketId: string, payload: { view: PlayerView; rev: number }) => void,
): void {
  if (!session) return;
  for (const p of players) {
    if (!p.socketId) continue;
    const view = session.viewFor(p.id);
    send(p.socketId, { view, rev: view.rev });
  }
}
