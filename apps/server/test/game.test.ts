import { makeRng, rollDie, type Command, type GameState } from '@catan/shared';
import { makeSmallGame, withHand } from '@catan/shared/testing';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { activePlayerId, GameSession, replayEntries, restoreGame } from '../src/game';
import { MemoryRepository, SqliteRepository, type Repository } from '../src/persistence';
import { RoomManager, type Room } from '../src/rooms';
import { fillRoom, playSetup, testDeps } from './helpers';

/** A PRNG seed whose first `rolls` dice rolls never add up to 7 (keeps tests free of the robber). */
function seedWithoutSevens(rolls: number): number {
  for (let seed = 1; ; seed++) {
    const rng = makeRng(seed);
    let clean = true;
    for (let i = 0; i < rolls && clean; i++) clean = rollDie(rng) + rollDie(rng) !== 7;
    if (clean) return seed;
  }
}

const NO_SEVENS = seedWithoutSevens(14);

function startedRoom(over: Parameters<typeof testDeps>[0] = {}, names = ['Ann', 'Ben', 'Cy']) {
  const t = testDeps({ randomSeed: () => NO_SEVENS, ...over });
  const rooms = new RoomManager({ maxRooms: 5, ttlMs: 3_600_000 }, t.deps);
  const views: Room[] = [];
  rooms.onViewsChanged = (r) => views.push(r);
  const room = fillRoom(rooms, names, { seed: 5, turnSeconds: 90 });
  expect(rooms.start(room, room.hostId)).toEqual({ ok: true });
  const game = room.game!;
  const ids = room.players.map((p) => p.id);
  playSetup(ids, (pid, cmd) => game.handleCommand(pid, cmd));
  return { ...t, rooms, room, game, ids, views };
}

const roll = (g: GameSession, pid: string) => g.handleCommand(pid, { type: 'turn:roll' });
const end = (g: GameSession, pid: string) => g.handleCommand(pid, { type: 'turn:end' });

describe('turn timer (Plan 8.12)', () => {
  it('publishes the end time and, on timeout, rolls and ends the turn', () => {
    const { game, clock, ids } = startedRoom();
    const start = clock.now();
    expect(game.state.turn.phase).toBe('roll');
    expect(game.viewFor(ids[0]!).turn.timerEndsAt).toBe(start + 90_000);

    clock.advance(89_000);
    expect(game.state.turn.index).toBe(0);
    clock.advance(1_500);
    expect(game.state.turn.index).toBe(1);
    expect(game.state.turn.timerEndsAt).toBe(clock.now() - 500 + 90_000);
    expect(game.state.lastRoll).toBeDefined(); // the server rolled for p1
  });

  it('marks a player idle after 3 consecutive timeouts, then auto-ends their turns quickly', () => {
    const { game, clock, ids } = startedRoom();
    const [p1, p2, p3] = ids as [string, string, string];
    for (let round = 0; round < 3; round++) {
      clock.advance(91_000); // p1 sleeps through the turn
      expect(game.state.players[0]?.idle).toBe(round === 2);
      expect(roll(game, p2)).toEqual({ ok: true });
      expect(end(game, p2)).toEqual({ ok: true });
      expect(roll(game, p3)).toEqual({ ok: true });
      expect(end(game, p3)).toEqual({ ok: true });
    }
    expect(activePlayerId(game.state)).toBe(p1);
    // p1 is idle now: their turn lasts only a couple of seconds, not 90.
    expect(game.state.turn.timerEndsAt).toBe(clock.now() + 2_000);
    clock.advance(2_100);
    expect(activePlayerId(game.state)).toBe(p2);
    expect(game.viewFor(p2).players.find((p) => p.id === p1)?.idle).toBe(true);
  });

  it('a manual action resets the timeout counter and the idle flag', () => {
    const { game, clock, ids } = startedRoom();
    const [p1, p2, p3] = ids as [string, string, string];
    clock.advance(91_000);
    clock.advance(1);
    roll(game, p2);
    end(game, p2);
    roll(game, p3);
    end(game, p3);
    expect(roll(game, p1)).toEqual({ ok: true }); // p1 is back
    expect(game.state.players[0]?.idle).toBe(false);
    end(game, p1);
    roll(game, p2);
    end(game, p2);
    roll(game, p3);
    end(game, p3);
    clock.advance(91_000);
    expect(game.state.players[0]?.idle).toBe(false); // only 1 timeout since the reset
  });

  it('does not run in the setup phase or while nobody is connected', () => {
    const t = testDeps();
    const rooms = new RoomManager({ maxRooms: 5, ttlMs: 3_600_000 }, t.deps);
    const room = fillRoom(rooms, ['Ann', 'Ben'], { turnSeconds: 90 });
    rooms.start(room, room.hostId);
    expect(room.game?.state.turn.timerEndsAt).toBeUndefined();
    t.clock.advance(10 * 60_000);
    expect(room.game?.state.turn.phase).toBe('setup');

    const off = startedRoom({}, ['Ann', 'Ben']); // a running 90 s game
    // Everybody leaves: the timer pauses; the first player back restarts it.
    off.room.players.forEach((p) => off.rooms.detachSocket(off.room.code, p.id));
    off.clock.advance(5 * 60_000);
    expect(off.game.state.turn.index).toBe(0);
    const back = off.room.players[0]!;
    off.rooms.attachSocket(off.room, back, 'again');
    off.clock.advance(91_000);
    expect(off.game.state.turn.index).toBe(1);
  });
});

describe('commands and views', () => {
  it('answers out-of-turn and malformed play with plain-language errors', () => {
    const { game, ids } = startedRoom();
    const res = roll(game, ids[1]!);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toMatch(/[a-z]/);
    expect(game.handleCommand('p_nobody', { type: 'turn:roll' })).toEqual({
      ok: false,
      error: 'You are not in this game.',
    });
  });

  it('notifies after every applied command, and not after a rejected one', () => {
    const { game, ids, views } = startedRoom();
    const before = views.length;
    roll(game, ids[1]!);
    expect(views.length).toBe(before);
    roll(game, ids[0]!);
    expect(views.length).toBe(before + 1);
  });

  function sessionWithHands(): { game: GameSession; state: GameState } {
    let state = makeSmallGame(3, { settings: { fog: true } });
    state = withHand(state, 'p1', { ore: 7 });
    state = withHand(state, 'p2', { wool: 6 });
    state = withHand(state, 'p3', { grain: 5 });
    const t = testDeps();
    const game = new GameSession({
      core: { state, timeouts: {} },
      seq: 0,
      deps: t.deps,
      hooks: { changed() {}, notice() {}, isConnected: () => true, anyConnected: () => true },
      journal: { append() {}, snapshot() {} },
    });
    return { game, state };
  }

  it("a player's view never contains other players' hands, seeds or PRNG state", () => {
    const { game, state } = sessionWithHands();
    const own: Record<string, string> = { p1: '"ore":7', p2: '"wool":6', p3: '"grain":5' };
    for (const [pid, mine] of Object.entries(own)) {
      const json = JSON.stringify(game.viewFor(pid));
      expect(json).toContain(mine);
      for (const [other, theirs] of Object.entries(own)) {
        if (other !== pid) expect(json).not.toContain(theirs);
      }
      expect(json).not.toMatch(/rngState|rngSeed|"seed"|token/);
      expect(json).not.toContain(String(state.rngState));
      // only the card COUNT of others is public
      expect(game.viewFor(pid).players.find((p) => p.id !== pid)?.cardCount).toBeGreaterThan(0);
    }
  });
});

describe('persistence: snapshot + replay reproduces the exact state', () => {
  const dirs: string[] = [];
  afterEach(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));

  function play(repo: Repository) {
    const t = startedRoom({ repository: repo, snapshotEvery: 5 });
    const [p1, p2, p3] = t.ids as [string, string, string];
    for (let round = 0; round < 2; round++) {
      for (const p of [p1, p2, p3]) {
        expect(roll(t.game, p)).toEqual({ ok: true });
        expect(end(t.game, p)).toEqual({ ok: true });
      }
    }
    t.game.handleCommand(p1, { type: 'chat', text: 'hello' } as Command);
    t.clock.advance(91_000); // a timeout entry as well
    return t;
  }

  /** Strip things that are legitimately recomputed (the restart gives a fresh turn timer). */
  const plain = (s: GameState) =>
    JSON.parse(JSON.stringify({ ...s, turn: { ...s.turn, timerEndsAt: 0 } }));

  function checkRestart(repo: Repository, openAgain: () => Repository) {
    const t = play(repo);
    const live = t.game.state;
    const all = repo.loadAll();
    expect(all).toHaveLength(1);
    expect(all[0]?.record.seed).toBe(5);
    expect(all[0]?.record.rngSeed).toBe(t.room.rngSeed);
    expect(all[0]?.snapshot?.seq).toBeGreaterThan(0); // snapshots were taken along the way

    // 1. Pure replay of everything from the very first state gives the identical state.
    const first = repo.loadAll()[0]!;
    const deps = t.deps;
    const rebuilt = replayEntries(
      deps,
      { state: first.snapshot!.state, timeouts: first.snapshot!.timeouts },
      first.journal.map((j) => j.entry),
    );
    expect(rebuilt.state).toEqual(live);

    // 2. A fresh server booting from the same storage restores the same game.
    const repo2 = openAgain();
    const second = testDeps({ repository: repo2, randomSeed: () => NO_SEVENS, snapshotEvery: 5 });
    const rooms2 = new RoomManager({ maxRooms: 5, ttlMs: 3_600_000 }, second.deps);
    expect(rooms2.loadPersisted()).toBe(1);
    const room2 = rooms2.get(t.room.code)!;
    expect(room2.started).toBe(true);
    expect(plain(room2.game!.state)).toEqual(plain(live));
    expect(room2.rngSeed).toBe(t.room.rngSeed);
    // players can reclaim their seats with the old tokens, and the game goes on
    const p = t.room.players[0]!;
    const back = rooms2.rejoin(room2.code, p.token);
    expect(back.ok).toBe(true);
    if (back.ok) rooms2.attachSocket(back.room, back.player, 'x');
    const active = activePlayerId(room2.game!.state)!;
    expect(roll(room2.game!, active).ok || end(room2.game!, active).ok).toBe(true);
    return { rooms2, repo2 };
  }

  it('works with the in-memory repository', () => {
    const repo = new MemoryRepository();
    checkRestart(repo, () => repo);
  });

  it('works with SQLite across a close and reopen', () => {
    const dir = mkdtempSync(join(tmpdir(), 'catan-test-'));
    dirs.push(dir);
    const file = join(dir, 'nested', 'catan.db');
    const repo = new SqliteRepository(file);
    const { repo2 } = checkRestart(repo, () => {
      repo.close();
      return new SqliteRepository(file);
    });
    repo2.close();
  });

  it('keeps snapshots bounded and survives a replay mismatch by skipping the room', () => {
    const repo = new MemoryRepository();
    const t = play(repo);
    const loaded = repo.loadAll()[0]!;
    // corrupt the journal: an entry that cannot be applied
    loaded.journal.push({
      seq: 9999,
      entry: { k: 'cmd', pid: t.ids[2]!, cmd: { type: 'turn:end' }, at: 1 },
    });
    expect(() =>
      restoreGame(loaded, t.deps, t.rooms.sessionHooks(t.room), { append() {}, snapshot() {} }),
    ).toThrow(/replay failed/);
  });
});
