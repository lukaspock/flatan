import { describe, expect, it } from 'vitest';
import { generateMap } from '../src/mapgen';
import { fillRoom, testRooms } from './helpers';

const TEN_MINUTES = 10 * 60 * 1000;

describe('room lifecycle', () => {
  it('creates, joins, rejects duplicates, wrong passwords and full rooms', () => {
    const { rooms } = testRooms();
    const made = rooms.createRoom('Ann', { maxPlayers: 2 }, 'secret');
    if (!made.ok) throw new Error('create failed');
    const code = made.room.code;
    expect(rooms.joinRoom(code, 'Ben', undefined)).toEqual({
      ok: false,
      error: 'Wrong room password.',
    });
    expect(rooms.joinRoom(code, 'ann', 'secret')).toMatchObject({ ok: false });
    expect(rooms.joinRoom(code, 'Ben', 'secret').ok).toBe(true);
    expect(rooms.joinRoom(code, 'Cy', 'secret')).toEqual({
      ok: false,
      error: 'This room is full.',
    });
    expect(rooms.joinRoom('ZZZZZZ', 'Cy', undefined).ok).toBe(false);
  });

  it('enforces MAX_ROOMS', () => {
    const { rooms } = testRooms();
    for (let i = 0; i < 5; i++) expect(rooms.createRoom(`P${i}`, {}, undefined).ok).toBe(true);
    const sixth = rooms.createRoom('Late', {}, undefined);
    expect(sixth).toMatchObject({ ok: false, error: expect.stringContaining('full') });
  });

  it('lets only the host change validated settings and the password', () => {
    const { rooms } = testRooms();
    const room = fillRoom(rooms, ['Ann', 'Ben']);
    const [ann, ben] = room.players;
    expect(rooms.updateSettings(room, ben!.id, { vpTarget: 8 })).toMatchObject({ ok: false });
    expect(rooms.updateSettings(room, ann!.id, { maxPlayers: 9 })).toMatchObject({ ok: false });
    expect(rooms.updateSettings(room, ann!.id, { maxPlayers: 1 })).toMatchObject({ ok: false });
    expect(
      rooms.updateSettings(
        room,
        ann!.id,
        { vpTarget: 8, turnSeconds: 30, fog: false, seed: 42 },
        'pw',
      ),
    ).toEqual({ ok: true });
    expect(room.settings).toMatchObject({ vpTarget: 8, turnSeconds: 30, fog: false, seed: 42 });
    expect(room.password).toBe('pw');
    rooms.updateSettings(room, ann!.id, {}, null);
    expect(room.password).toBeUndefined();
  });

  it('starts only for the host, builds the game and refuses a second start', () => {
    const { rooms } = testRooms();
    const room = fillRoom(rooms, ['Ann', 'Ben', 'Cy']);
    expect(rooms.start(room, room.players[1]!.id)).toMatchObject({ ok: false });
    expect(rooms.start(room, room.hostId)).toEqual({ ok: true });
    expect(room.started).toBe(true);
    expect(room.game?.state.players).toHaveLength(3);
    expect(rooms.start(room, room.hostId)).toMatchObject({ ok: false });
    expect(rooms.joinRoom(room.code, 'Late', undefined)).toMatchObject({ ok: false });
  });

  it('reports a failing map generator as a plain error and stays in the lobby', () => {
    const { rooms } = testRooms({
      generateMap: () => {
        throw new Error('boom');
      },
    });
    const room = fillRoom(rooms, ['Ann']);
    expect(rooms.start(room, room.hostId)).toMatchObject({
      ok: false,
      error: expect.stringContaining('boom'),
    });
    expect(room.started).toBe(false);
  });

  it('starts with the real map generator for 1 to 8 players', () => {
    for (const n of [1, 4, 8]) {
      const { rooms } = testRooms({ generateMap });
      const room = fillRoom(
        rooms,
        Array.from({ length: n }, (_, i) => `P${i}`),
        { maxPlayers: 8 },
      );
      expect(rooms.start(room, room.hostId)).toEqual({ ok: true });
      expect(room.game?.state.players).toHaveLength(n);
    }
  });

  it('keeps the PRNG seed independent of the public map seed', () => {
    const { rooms } = testRooms();
    const room = fillRoom(rooms, ['Ann', 'Ben'], { seed: 777 });
    rooms.start(room, room.hostId);
    expect(room.seed).toBe(777);
    expect(room.rngSeed).toBeDefined();
    expect(room.rngSeed).not.toBe(777);
    expect(room.game?.state.rngState).toBe((room.rngSeed as number) >>> 0);
    expect(room.game?.state.rngState).not.toBe(777);
  });
});

describe('host migration and seat holds', () => {
  it('moves the host role when the host leaves', () => {
    const { rooms } = testRooms();
    const room = fillRoom(rooms, ['Ann', 'Ben', 'Cy']);
    const [ann, ben] = room.players;
    rooms.leave(room.code, ann!.id);
    expect(room.hostId).toBe(ben!.id);
    expect(room.players).toHaveLength(2);
  });

  it('moves the host role after a disconnected host stays away, but keeps the seat', () => {
    const { rooms, clock, events } = testRooms();
    const room = fillRoom(rooms, ['Ann', 'Ben']);
    const [ann, ben] = room.players;
    rooms.detachSocket(room.code, ann!.id);
    expect(room.hostId).toBe(ann!.id);
    clock.advance(31_000);
    expect(room.hostId).toBe(ben!.id);
    expect(room.players).toHaveLength(2);
    expect(events.some((e) => e.includes('Ben is now the host'))).toBe(true);
  });

  it('does not migrate the host when they come back in time', () => {
    const { rooms, clock } = testRooms();
    const room = fillRoom(rooms, ['Ann', 'Ben']);
    const ann = room.players[0]!;
    rooms.detachSocket(room.code, ann.id);
    clock.advance(10_000);
    const back = rooms.rejoin(room.code, ann.token);
    if (!back.ok) throw new Error('rejoin failed');
    rooms.attachSocket(back.room, back.player, 'new-socket');
    clock.advance(TEN_MINUTES);
    expect(room.hostId).toBe(ann.id);
    expect(room.players).toHaveLength(2);
    expect(ann.connected).toBe(true);
  });

  it('frees a lobby seat after the 10 minute hold; the token then stops working', () => {
    const { rooms, clock } = testRooms();
    const room = fillRoom(rooms, ['Ann', 'Ben']);
    const ben = room.players[1]!;
    rooms.detachSocket(room.code, ben.id);
    clock.advance(TEN_MINUTES - 1000);
    expect(room.players).toHaveLength(2);
    expect(rooms.rejoin(room.code, ben.token).ok).toBe(true);
    clock.advance(2000);
    expect(room.players).toHaveLength(1);
    expect(rooms.rejoin(room.code, ben.token).ok).toBe(false);
  });

  it('in a running game a disconnected seat shows connected:false, can be reclaimed, and goes idle after the hold', () => {
    const { rooms, clock } = testRooms();
    const room = fillRoom(rooms, ['Ann', 'Ben']);
    rooms.start(room, room.hostId);
    const [ann, ben] = room.players;
    rooms.detachSocket(room.code, ben!.id);
    expect(room.game?.viewFor(ann!.id).players.find((p) => p.id === ben!.id)?.connected).toBe(
      false,
    );
    clock.advance(TEN_MINUTES + 1000);
    expect(room.game?.state.players.find((p) => p.id === ben!.id)?.idle).toBe(true);
    // The token still works, and coming back clears the idle flag.
    const back = rooms.rejoin(room.code, ben!.token);
    if (!back.ok) throw new Error('rejoin failed');
    rooms.attachSocket(back.room, back.player, 'again');
    expect(room.game?.state.players.find((p) => p.id === ben!.id)?.idle).toBe(false);
    expect(room.game?.viewFor(ann!.id).players.find((p) => p.id === ben!.id)?.connected).toBe(true);
  });
});

describe('expiry and persistence of room headers', () => {
  it('removes idle rooms after the TTL and from storage, but not rooms with players online', () => {
    const { rooms, clock, repository } = testRooms();
    const online = fillRoom(rooms, ['Ann']);
    const abandoned = fillRoom(rooms, ['Bob']);
    rooms.detachSocket(abandoned.code, abandoned.players[0]!.id);
    clock.advance(2 * 60 * 60 * 1000);
    // The seat hold already freed Bob's seat and deleted the (now empty) room.
    expect(rooms.get(abandoned.code)).toBeUndefined();
    rooms.touch(online);
    expect(rooms.sweepExpired()).toBe(0);
    rooms.detachSocket(online.code, online.players[0]!.id);
    expect(repository.loadAll().map((r) => r.record.code)).toContain(online.code);
    expect(rooms.kill(online.code)).toBe(true);
    expect(repository.loadAll()).toHaveLength(0);
  });

  it('sweeps rooms nobody touched for the TTL', () => {
    const { rooms, clock } = testRooms();
    const room = rooms.createRoom('Ann', {}, undefined);
    if (!room.ok) throw new Error('x');
    clock.advance(61 * 60 * 1000);
    expect(rooms.sweepExpired()).toBe(1);
    expect(rooms.size).toBe(0);
  });

  it('restores lobby rooms with players, host and password after a restart', () => {
    const first = testRooms();
    const room = fillRoom(first.rooms, ['Ann', 'Ben'], { vpTarget: 7 });
    first.rooms.updateSettings(room, room.hostId, {}, 'pw');
    const second = testRooms();
    for (const loaded of first.repository.loadAll()) second.repository.saveRoom(loaded.record);
    expect(second.rooms.loadPersisted()).toBe(1);
    const again = second.rooms.get(room.code)!;
    expect(again.players.map((p) => p.name)).toEqual(['Ann', 'Ben']);
    expect(again.players.every((p) => !p.connected)).toBe(true);
    expect(again.settings.vpTarget).toBe(7);
    expect(again.password).toBe('pw');
    expect(second.rooms.rejoin(room.code, room.players[1]!.token).ok).toBe(true);
  });
});
