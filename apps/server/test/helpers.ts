// Shared test helpers: dependency injection with a fake clock and a tiny hand-made map, plus a
// scripted setup phase that works for any "send a command as a player" function.
import type { Ack, Command } from '@catan/shared';
import { makeSmallMap, smallGameLayout } from '@catan/shared/testing';
import { expect } from 'vitest';
import { FakeClock } from '../src/clock';
import { resolveDeps, type Deps } from '../src/deps';
import { MemoryRepository } from '../src/persistence';
import { RoomManager, type Room } from '../src/rooms';

export function testDeps(over: Partial<Deps> = {}) {
  const clock = new FakeClock();
  const repository = new MemoryRepository();
  const deps = resolveDeps({
    clock,
    repository,
    generateMap: (_seed, players) => makeSmallMap(players),
    ...over,
  });
  return { deps, clock, repository };
}

export function testRooms(over: Partial<Deps> = {}) {
  const t = testDeps(over);
  const rooms = new RoomManager({ maxRooms: 5, ttlMs: 60 * 60 * 1000 }, t.deps);
  const events: string[] = [];
  rooms.onNotice = (_r, text) => events.push(text);
  return { ...t, rooms, events };
}

/** Create a room with `names.length` players (everyone "connected" with a fake socket). */
export function fillRoom(
  rooms: RoomManager,
  names: string[],
  settings: Parameters<RoomManager['createRoom']>[1] = {},
): Room {
  const created = rooms.createRoom(names[0] as string, settings, undefined);
  if (!created.ok) throw new Error(created.error);
  rooms.attachSocket(created.room, created.player, 's0');
  names.slice(1).forEach((name, i) => {
    const joined = rooms.joinRoom(created.room.code, name, undefined);
    if (!joined.ok) throw new Error(joined.error);
    rooms.attachSocket(joined.room, joined.player, `s${i + 1}`);
  });
  return created.room;
}

/** Play the whole setup phase using the fixture layout (seat i owns island i). */
export function playSetup(ids: string[], send: (playerId: string, cmd: Command) => Ack): void {
  const layout = smallGameLayout(ids.length);
  const placed = new Set<string>();
  for (const pid of [...ids, ...[...ids].reverse()]) {
    const l = layout[ids.indexOf(pid)];
    if (!l) throw new Error('no layout');
    const second = placed.has(pid);
    placed.add(pid);
    const vertex = send(pid, {
      type: 'setup:place',
      vertex: second ? l.settlementB : l.settlementA,
    });
    expect(vertex).toEqual({ ok: true });
    const edge = send(pid, { type: 'setup:place', edge: second ? l.roadB : l.roadA });
    expect(edge).toEqual({ ok: true });
  }
}
