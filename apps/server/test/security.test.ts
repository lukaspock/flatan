// Security model (README "Security model"): what the server must never reveal, and how it is
// checked. Game-level tests use GameSession directly; the seed test records every packet that
// reaches real socket clients.
import type {
  Ack,
  Command,
  ClientToServerEvents,
  JoinedInfo,
  RoomInfo,
  ServerToClientEvents,
} from '@catan/shared';
import { buildView, hexesOfVertex, verticesOfHex } from '@catan/shared';
import { makeSmallMap, seedForRoll, smallGameLayout } from '@catan/shared/testing';
import { io as connect, type Socket } from 'socket.io-client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HIDDEN_SPOT } from '../src/game';
import { createServer } from '../src/server';
import { RoomManager } from '../src/rooms';
import { fillRoom, playSetup, testDeps } from './helpers';

// ---------- game level ----------

function started(
  over: Parameters<typeof testDeps>[0] = {},
  names = ['Ann', 'Ben', 'Cy'],
  setup = true,
) {
  const t = testDeps(over);
  const rooms = new RoomManager({ maxRooms: 5, ttlMs: 3_600_000 }, t.deps);
  const room = fillRoom(rooms, names, { seed: 5, turnSeconds: 90 });
  expect(rooms.start(room, room.hostId)).toEqual({ ok: true });
  const game = room.game!;
  const ids = room.players.map((p) => p.id);
  if (setup) playSetup(ids, (pid, cmd) => game.handleCommand(pid, cmd));
  return { ...t, rooms, room, game, ids };
}

describe('fog: error text never reveals unexplored or hidden spots', () => {
  it('answers every probe of an unexplored, missing or malformed id with the same sentence', () => {
    const { game, ids } = started();
    const [ann] = ids as [string];
    expect(game.handleCommand(ann, { type: 'turn:roll' })).toEqual({ ok: true });
    const explored = buildView(game.state, ann).explored;

    // Spots made only of hexes Ann has never explored (land and sea) plus nonsense ids.
    const dark = Object.keys(game.state.hexes).filter((h) => !explored[h]);
    expect(dark.length).toBeGreaterThan(10);
    const vertices = dark
      .flatMap((h) => verticesOfHex(h))
      .filter((v) => hexesOfVertex(v).every((h) => !explored[h]));
    const land = vertices.find((v) =>
      hexesOfVertex(v).some((h) => game.state.hexes[h] && game.state.hexes[h]?.terrain !== 'sea'),
    ) as string;
    const sea = vertices.find((v) =>
      hexesOfVertex(v).every((h) => !game.state.hexes[h] || game.state.hexes[h]?.terrain === 'sea'),
    ) as string;
    expect(land && sea).toBeTruthy();
    const nowhere = '900,900|900,901|901,900';
    const edgeOf = (v: string) =>
      v.split('|').length === 3 ? v.split('|').slice(0, 2).join('|') : v;

    const probes = [land, sea, nowhere, 'garbage'];
    const errors = new Set<string>();
    for (const v of probes) {
      for (const cmd of [
        { type: 'build:settlement', vertex: v },
        { type: 'build:road', edge: edgeOf(v) },
        { type: 'upgrade:city', vertex: v },
        { type: 'upgrade:village', vertex: v, archetype: 'port' },
        { type: 'upgrade:capital', vertex: v },
        { type: 'recruit', vertex: v, unit: 'infantry', count: 1 },
        { type: 'attack', stackId: 'x', targetVertex: v },
        { type: 'move', stackId: 'x', path: [v] },
      ] as Command[]) {
        const r = game.handleCommand(ann, cmd);
        expect(r.ok).toBe(false);
        if (!r.ok) errors.add(r.error);
      }
    }
    expect([...errors]).toEqual([HIDDEN_SPOT]);
  });

  it('does not say "already a building" about a hidden neighbour, but still explains visible spots', () => {
    const { game, ids } = started({ randomSeed: () => seedForRoll(8) });
    const [ann] = ids as [string];
    game.handleCommand(ann, { type: 'turn:roll' });
    const layout = smallGameLayout(3);
    // Ben's beacon: its hexes are explored by everybody but out of Ann's sight.
    const view = buildView(game.state, ann);
    const benBeacon = layout[1]?.settlementA as string;
    expect(
      hexesOfVertex(benBeacon).every((h) => view.explored[h] && !view.explored[h]?.visible),
    ).toBe(true);
    const hidden = game.handleCommand(ann, { type: 'build:settlement', vertex: benBeacon });
    expect(hidden).toEqual({ ok: false, error: HIDDEN_SPOT });
    // Ann's own, visible road: a normal explanation.
    const own = game.handleCommand(ann, { type: 'build:road', edge: layout[0]?.roadA as string });
    expect(own).toEqual({ ok: false, error: 'There is already a road there.' });
  });

  it('keeps setup errors generic for ids that are not explored', () => {
    const { game, ids } = started({}, ['Ann', 'Ben'], false);
    const [ann] = ids as [string];
    const far = smallGameLayout(2)[1]?.settlementB as string; // Ben's side of the map
    const a = game.handleCommand(ann, { type: 'setup:place', vertex: far });
    const b = game.handleCommand(ann, { type: 'setup:place', vertex: 'garbage' });
    expect(a).toEqual({ ok: false, error: HIDDEN_SPOT });
    expect(b).toEqual(a);
  });
});

describe('timers: setup and robber never stall the game', () => {
  it('places for a player whose setup time ran out, and finishes setup on its own', () => {
    const { game, clock, ids } = started({}, ['Ann', 'Ben', 'Cy'], false);
    expect(game.state.turn.phase).toBe('setup');
    expect(game.viewFor(ids[0]!).turn.timerEndsAt).toBeDefined();

    clock.advance(91_000); // Ann does nothing: settlement AND road are placed for her
    expect(game.state.setup?.step).toBe(1);
    expect(Object.values(game.state.structures).filter((s) => s.owner === ids[0])).toHaveLength(1);
    expect(Object.values(game.state.roads).filter((r) => r.owner === ids[0])).toHaveLength(1);
    expect(game.state.beacons[ids[0]!]).toBeDefined();

    for (let i = 0; i < 30 && game.state.turn.phase === 'setup'; i++) clock.advance(91_000);
    expect(game.state.turn.phase).toBe('roll');
    for (const id of ids) {
      expect(Object.values(game.state.structures).filter((s) => s.owner === id)).toHaveLength(2);
      expect(Object.values(game.state.roads).filter((r) => r.owner === id)).toHaveLength(2);
    }
  });

  it('a placed move restarts the timer for the next step instead of stacking timeouts', () => {
    const { game, clock, ids } = started({}, ['Ann', 'Ben'], false);
    const [ann, ben] = ids as [string, string];
    const l = smallGameLayout(2)[0]!;
    expect(game.handleCommand(ann, { type: 'setup:place', vertex: l.settlementA })).toEqual({
      ok: true,
    });
    clock.advance(91_000); // only the road is missing: the server adds it (and nothing else)
    expect(game.state.setup?.step).toBe(1);
    expect(game.state.setup?.order[1]).toBe(ben);
    expect(Object.values(game.state.structures)).toHaveLength(1);
  });

  it('resolves a robber phase by itself (no pending discard can block the turn)', () => {
    const { game, clock, ids } = started({ randomSeed: () => seedForRoll(7) });
    expect(game.state.pendingDiscards).toBeUndefined();
    clock.advance(91_000); // Ann is asleep: roll (a 7), discards are automatic, robber moves, turn ends
    expect(game.state.turn.index).toBe(1);
    expect(game.state.turn.phase).toBe('roll');
    expect(game.state.pendingDiscards).toBeUndefined();
    expect(game.state.robber).not.toBe('0,0');
    expect(ids).toHaveLength(3);
  });
});

describe('room password through room:settings (host only)', () => {
  it('sets, changes and removes the password; others cannot', () => {
    const t = testDeps();
    const rooms = new RoomManager({ maxRooms: 5, ttlMs: 3_600_000 }, t.deps);
    const room = fillRoom(rooms, ['Ann', 'Ben']);
    const [ann, ben] = room.players as [(typeof room.players)[0], (typeof room.players)[0]];
    expect(rooms.updateSettings(room, ben.id, {}, 'sneaky')).toMatchObject({ ok: false });
    expect(room.password).toBeUndefined();
    expect(rooms.updateSettings(room, ann.id, { maxPlayers: 5 }, 'pw')).toEqual({ ok: true });
    expect(room.password).toBe('pw');
    expect(rooms.joinRoom(room.code, 'Cy', undefined)).toMatchObject({ ok: false });
    expect(rooms.joinRoom(room.code, 'Cy', 'pw')).toMatchObject({ ok: true });
    expect(rooms.updateSettings(room, ann.id, { maxPlayers: 6 }, undefined)).toEqual({ ok: true });
    expect(room.password).toBe('pw'); // missing keeps it
    expect(rooms.updateSettings(room, ann.id, {}, null)).toEqual({ ok: true });
    expect(room.password).toBeUndefined();
    expect(rooms.joinRoom(room.code, 'Dee', undefined)).toMatchObject({ ok: true });
    expect(rooms.updateSettings(room, ann.id, {}, 'again')).toEqual({ ok: true });
    expect(rooms.updateSettings(room, ann.id, {}, '')).toEqual({ ok: true });
    expect(room.password).toBeUndefined();
  });
});

// ---------- over real sockets ----------

type Client = Socket<ServerToClientEvents, ClientToServerEvents> & {
  /** Every server -> client payload, as JSON text, in order (events and acks). */
  seen: string[];
  views: Array<{ rev: number; me: string }>;
};
type JoinAck = Ack<JoinedInfo & { room: RoomInfo }>;

const MAP_SEED = 3141592653;
const SECRET_PRNG = 2718281828;
let server: Awaited<ReturnType<typeof createServer>>;
let url: string;
const clients: Client[] = [];

function newClient(): Promise<Client> {
  const c = connect(`${url}/game`, { transports: ['websocket'], forceNew: true }) as Client;
  c.seen = [];
  c.views = [];
  c.onAny((event: string, ...args: unknown[]) => {
    const rest = args.filter((a) => typeof a !== 'function');
    c.seen.push(JSON.stringify({ event, rest }));
  });
  c.on('view', (p) => c.views.push({ rev: p.rev, me: p.view.me }));
  clients.push(c);
  return new Promise((resolve, reject) => {
    c.on('connect', () => resolve(c));
    c.on('connect_error', reject);
  });
}

/** Emit and also record the ack, since acks do not go through onAny. */
function call<T>(c: Client, event: string, ...args: unknown[]): Promise<T> {
  return new Promise((resolve) =>
    (c as unknown as Socket).emit(event, ...args, (r: T) => {
      c.seen.push(JSON.stringify({ ack: event, r }));
      resolve(r);
    }),
  );
}

async function until(test: () => boolean, what: string, ms = 3000): Promise<void> {
  const end = Date.now() + ms;
  while (!test()) {
    if (Date.now() > end) throw new Error(`Timed out waiting for: ${what}`);
    await new Promise((r) => setTimeout(r, 10));
  }
}

beforeAll(async () => {
  server = await createServer({
    PORT: 0,
    HOST: '127.0.0.1',
    MAX_ROOMS: 5,
    ROOM_TTL_HOURS: 1,
    LOG_LEVEL: 'silent',
    deps: { generateMap: (_s, n) => makeSmallMap(n), randomSeed: () => SECRET_PRNG },
  });
  url = `http://127.0.0.1:${await server.listen()}`;
});

afterAll(async () => {
  clients.forEach((c) => c.close());
  await server.close();
});

describe('secrets over the wire', () => {
  it('shows the map seed only to the host, only before the start; never the PRNG seed', async () => {
    const alice = await newClient();
    const bob = await newClient();
    const created = await call<JoinAck>(alice, 'room:create', {
      name: 'Alice',
      settings: { seed: MAP_SEED },
    });
    if (!created.ok) throw new Error(created.error);
    const joined = await call<JoinAck>(bob, 'room:join', { code: created.code, name: 'Bob' });
    expect(joined.ok).toBe(true);
    await call(alice, 'room:settings', { settings: { seed: MAP_SEED, vpTarget: 10 } });
    await until(() => alice.seen.some((s) => s.includes('"vpTarget":10')), 'settings echo');

    // Lobby: the host sees their own seed, the guest never does.
    expect(alice.seen.some((s) => s.includes(String(MAP_SEED)))).toBe(true);
    expect(bob.seen.filter((s) => s.includes(String(MAP_SEED)))).toEqual([]);

    const markA = alice.seen.length;
    const markB = bob.seen.length;
    expect(await call<Ack>(alice, 'room:start')).toEqual({ ok: true });
    await until(() => alice.views.length > 0 && bob.views.length > 0, 'first views');
    await call(alice, 'command', { type: 'chat', text: 'hello' });
    await new Promise((r) => setTimeout(r, 50));

    for (const c of [alice, bob]) {
      const after = c.seen.slice(c === alice ? markA : markB).join('\n');
      expect(after).not.toContain(String(MAP_SEED));
      expect(after).not.toContain(String(SECRET_PRNG));
      expect(after).not.toMatch(/"(seed|rngSeed|rngState)"/);
    }
    expect(bob.seen.join('\n')).not.toContain(String(SECRET_PRNG));
    expect(alice.seen.join('\n')).not.toContain(String(SECRET_PRNG));
  });

  it('sends a fresh full view on room:rejoin, with the same rev the client may already hold', async () => {
    const alice = await newClient();
    const created = await call<JoinAck>(alice, 'room:create', { name: 'Rita' });
    if (!created.ok) throw new Error(created.error);
    await call(alice, 'room:start');
    await until(() => alice.views.length > 0, 'first view');
    const rev = alice.views.at(-1)!.rev;
    alice.close();

    const again = await newClient();
    const back = await call<JoinAck>(again, 'room:rejoin', {
      code: created.code,
      token: created.token,
    });
    expect(back.ok).toBe(true);
    await until(() => again.views.length > 0, 'view after rejoin');
    expect(again.views[0]).toEqual({ rev, me: created.playerId });
    expect(again.seen.join('\n')).not.toMatch(/"(seed|rngSeed)"/);
  });

  it('changes the room password only for the host, over sockets', async () => {
    const host = await newClient();
    const guest = await newClient();
    const created = await call<JoinAck>(host, 'room:create', { name: 'Hosty' });
    if (!created.ok) throw new Error(created.error);
    const code = created.code;
    expect(await call<JoinAck>(guest, 'room:join', { code, name: 'Guesty' })).toMatchObject({
      ok: true,
    });
    expect(await call<Ack>(guest, 'room:settings', { settings: {}, password: 'x' })).toMatchObject({
      ok: false,
    });
    expect(await call<Ack>(host, 'room:settings', { settings: {}, password: 'pw' })).toEqual({
      ok: true,
    });
    await until(() => host.seen.some((s) => s.includes('"hasPassword":true')), 'room event');
    const late = await newClient();
    expect(await call<JoinAck>(late, 'room:join', { code, name: 'Late' })).toEqual({
      ok: false,
      error: 'Wrong room password.',
    });
    expect(await call<Ack>(host, 'room:settings', { settings: {}, password: null })).toEqual({
      ok: true,
    });
    expect(await call<JoinAck>(late, 'room:join', { code, name: 'Late' })).toMatchObject({
      ok: true,
    });
  });
});
