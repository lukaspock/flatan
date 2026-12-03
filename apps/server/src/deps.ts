// Everything the server needs from the outside world, gathered in one place so tests (and other
// agents) can swap any of it. Production uses resolveDeps() with no arguments.
import { applyCommand } from '@catan/shared';
import { randomBytes } from 'node:crypto';
import { realClock, type Clock } from './clock';
import { generateMap } from './mapgen';
import { MemoryRepository, type Repository } from './persistence';

export interface Deps {
  clock: Clock;
  repository: Repository;
  /** Map generator (the real one lives in mapgen.ts). Inject a tiny map in tests. */
  generateMap: typeof generateMap;
  /** The rules engine. Tests may swap in a fake; production always uses the shared one. */
  applyCommand: typeof applyCommand;
  /** Source of 32-bit random seeds (map seed and the SECRET PRNG seed). */
  randomSeed: () => number;
  /** How long a player disconnected from a running game keeps their seat (Plan 8.12). */
  seatHoldMs: number;
  /** Lobby only: how long a disconnected host stays host before the role moves to someone else. */
  hostGraceMs: number;
  /** Turn timer: delay before the server auto-ends the turn of an idle player. */
  idleDelayMs: number;
  /** Turn timer: consecutive timeouts before a player is marked idle. */
  maxTimeouts: number;
  /** A snapshot is written every this many journal entries. */
  snapshotEvery: number;
}

export function cryptoSeed(): number {
  return randomBytes(4).readUInt32BE(0);
}

export function resolveDeps(partial: Partial<Deps> = {}): Deps {
  return {
    clock: realClock,
    repository: new MemoryRepository(),
    generateMap,
    applyCommand,
    randomSeed: cryptoSeed,
    seatHoldMs: 10 * 60 * 1000,
    hostGraceMs: 30 * 1000,
    idleDelayMs: 2000,
    maxTimeouts: 3,
    snapshotEvery: 50,
    ...partial,
  };
}
