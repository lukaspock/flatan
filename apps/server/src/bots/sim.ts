// In-process game simulation: bots play complete games through applyCommand, no sockets, no
// timers. Used by scripts/sim.ts (statistics) and the Vitest acceptance test.
import {
  applyCommand,
  buildView,
  createInitialState,
  updateKnowledge,
  victoryPoints,
  type Command,
  type GameState,
  type PlayerId,
} from '@catan/shared';
import { createBot, type Bot, type BotStyle } from '../bots';
import { generateMap } from '../mapgen';

export interface SimOptions {
  seed: number;
  players: number;
  /** Stop after this many turns in total (state.turn.n counts every player's turn). */
  maxTurns: number;
  vpTarget?: number;
  /** Style of seat i is styles[(i + styleShift) % styles.length]. */
  styles?: BotStyle[];
  styleShift?: number;
  fog?: boolean;
}

export interface GameResult {
  seed: number;
  players: number;
  finished: boolean;
  winner?: PlayerId;
  winnerStyle?: BotStyle;
  /** state.turn.n at the end (every player's turn counts). */
  turns: number;
  vps: number[];
  styles: BotStyle[];
  commands: number;
  rejected: number;
  rejectedByError: Record<string, number>;
  /** Successful commands per type, recruits split per unit ("recruit:archer"). */
  built: Record<string, number>;
  captures: number;
  /** Captures per attacker style. */
  capturesByStyle: Record<string, number>;
  battles: number;
  navalBattles: number;
  /** Anything that should never happen: exceptions, negative hands, stuck phases. */
  errors: string[];
  ms: number;
}

const COUNTED_EVENTS = new Set(['capture', 'battle', 'naval-battle']);

/** Invariants that must hold after every command; returns problems found. */
export function checkInvariants(state: GameState): string[] {
  const problems: string[] = [];
  for (const p of state.players) {
    for (const [r, n] of Object.entries(p.hand)) {
      if (!Number.isInteger(n) || (n as number) < 0) problems.push(`${p.id} has ${n} ${r}`);
    }
  }
  for (const st of Object.values(state.stacks)) {
    const total = Object.values(st.units).reduce<number>((a, n) => a + (n ?? 0), 0);
    if (total <= 0) problems.push(`empty stack ${st.id}`);
    if (!state.players.some((p) => p.id === st.owner)) problems.push(`stack ${st.id} bad owner`);
  }
  for (const [v, s] of Object.entries(state.structures)) {
    if (!state.players.some((p) => p.id === s.owner)) problems.push(`structure ${v} bad owner`);
  }
  return problems;
}

function activeId(state: GameState): PlayerId | undefined {
  if (state.turn.phase === 'setup' && state.setup) return state.setup.order[state.setup.step];
  return state.players[state.turn.index]?.id;
}

export function runGame(opts: SimOptions): GameResult {
  const started = Date.now();
  const styles = opts.styles && opts.styles.length > 0 ? opts.styles : (['balanced'] as BotStyle[]);
  const seatStyles: BotStyle[] = Array.from(
    { length: opts.players },
    (_, i) => styles[(i + (opts.styleShift ?? 0)) % styles.length] as BotStyle,
  );
  const result: GameResult = {
    seed: opts.seed,
    players: opts.players,
    finished: false,
    turns: 0,
    vps: [],
    styles: seatStyles,
    commands: 0,
    rejected: 0,
    rejectedByError: {},
    built: {},
    captures: 0,
    capturesByStyle: {},
    battles: 0,
    navalBattles: 0,
    errors: [],
    ms: 0,
  };
  const note = (e: string): void => {
    if (result.errors.length < 20) result.errors.push(e);
  };

  let state: GameState;
  const bots = new Map<PlayerId, Bot>();
  try {
    const map = generateMap(opts.seed, opts.players);
    state = createInitialState({
      id: 'sim',
      seed: opts.seed,
      rngSeed: (Math.imul(opts.seed, 2654435761) ^ 0x9e3779b9) >>> 0,
      settings: {
        maxPlayers: opts.players,
        seed: opts.seed,
        vpTarget: opts.vpTarget ?? 12,
        turnSeconds: 0,
        fog: opts.fog ?? true,
      },
      players: Array.from({ length: opts.players }, (_, i) => ({
        id: `p${i + 1}`,
        name: `Bot ${i + 1}`,
      })),
      map,
    });
    state = updateKnowledge(state);
    state.players.forEach((p, i) => {
      bots.set(p.id, createBot({ style: seatStyles[i] as BotStyle, seed: opts.seed * 31 + i + 1 }));
    });
  } catch (err) {
    note(`setup failed: ${err instanceof Error ? err.message : String(err)}`);
    result.ms = Date.now() - started;
    return result;
  }

  let streak = 0; // consecutive refused commands of the same player
  const stepCap = opts.maxTurns * 400 + 2000;
  for (let step = 0; step < stepCap && !state.winner; step++) {
    if (state.turn.phase !== 'setup' && state.turn.n >= opts.maxTurns) break;
    const pid = Object.keys(state.pendingDiscards ?? {})[0] ?? activeId(state);
    const bot = pid ? bots.get(pid) : undefined;
    if (!pid || !bot) {
      note('no active player');
      break;
    }
    let cmd: Command | null;
    try {
      cmd = bot.next(buildView(state, pid));
    } catch (err) {
      note(`bot ${pid} threw: ${err instanceof Error ? (err.stack ?? err.message) : String(err)}`);
      break;
    }
    if (!cmd) {
      note(`bot ${pid} had no command in phase ${state.turn.phase}`);
      break;
    }
    result.commands++;
    let res;
    try {
      res = applyCommand(state, pid, cmd, { now: 0 });
    } catch (err) {
      note(
        `applyCommand threw on ${JSON.stringify(cmd)}: ${err instanceof Error ? err.message : err}`,
      );
      break;
    }
    if (!res.ok) {
      result.rejected++;
      const k = `${cmd.type}: ${res.error}`;
      result.rejectedByError[k] = (result.rejectedByError[k] ?? 0) + 1;
      bot.rejected(cmd);
      streak++;
      if (streak > 400) {
        note(
          `player ${pid} stuck: ${streak} refused commands in a row, last ${JSON.stringify(cmd)}`,
        );
        break;
      }
      continue;
    }
    streak = 0;
    state = updateKnowledge(res.state);
    const type = cmd.type === 'recruit' ? `recruit:${cmd.unit}` : cmd.type;
    const n = cmd.type === 'recruit' ? (cmd.count ?? 1) : 1;
    result.built[type] = (result.built[type] ?? 0) + n;
    for (const e of res.events) {
      if (!COUNTED_EVENTS.has(e.kind)) continue;
      if (e.kind === 'capture') {
        result.captures++;
        const seat = state.players.findIndex((p) => p.id === e.actor);
        const st = seatStyles[seat] ?? 'balanced';
        result.capturesByStyle[st] = (result.capturesByStyle[st] ?? 0) + 1;
      } else if (e.kind === 'battle') result.battles++;
      else result.navalBattles++;
    }
    const bad = checkInvariants(state);
    if (bad.length > 0) {
      note(`invariant broken after ${JSON.stringify(cmd)}: ${bad.join('; ')}`);
      break;
    }
  }

  result.turns = state.turn.n;
  result.vps = state.players.map((p) => victoryPoints(state, p.id));
  if (state.winner) {
    result.finished = true;
    result.winner = state.winner;
    const idx = state.players.findIndex((p) => p.id === state.winner);
    result.winnerStyle = seatStyles[idx];
  }
  result.ms = Date.now() - started;
  return result;
}
