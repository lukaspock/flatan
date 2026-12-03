// End-to-end over real sockets: three clients, lobby, setup, turns, reconnect, limits, admin.
import type {
  Ack,
  ClientToServerEvents,
  Command,
  JoinedInfo,
  PlayerView,
  RoomInfo,
  ServerToClientEvents,
} from '@catan/shared';
import { makeSmallMap, smallGameLayout } from '@catan/shared/testing';
import { io as connect, type Socket } from 'socket.io-client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer } from '../src/server';

type Client = Socket<ServerToClientEvents, ClientToServerEvents> & {
  latest?: { view: PlayerView; rev: number };
  revs: number[];
  notices: string[];
  errors: string[];
  rooms: RoomInfo[];
};
type JoinAck = Ack<JoinedInfo & { room: RoomInfo }>;

const ORIGIN = 'https://game.example.com';
const ADMIN = 'admin-secret-token';
let server: Awaited<ReturnType<typeof createServer>>;
let url: string;
const clients: Client[] = [];

function newClient(): Promise<Client> {
  const c = connect(`${url}/game`, { transports: ['websocket'], forceNew: true }) as Client;
  c.revs = [];
  c.notices = [];
  c.errors = [];
  c.rooms = [];
  c.on('view', (p) => {
    c.latest = p;
    c.revs.push(p.rev);
  });
  c.on('notice', (n) => c.notices.push(n.text));
  c.on('error', (e) => c.errors.push(e.message));
  c.on('room', (r) => c.rooms.push(r));
  clients.push(c);
  return new Promise((resolve, reject) => {
    c.on('connect', () => resolve(c));
    c.on('connect_error', reject);
  });
}

const call = <T>(fn: (cb: (r: T) => void) => void) => new Promise<T>((resolve) => fn(resolve));
const send = (c: Client, cmd: Command) => call<Ack>((cb) => c.emit('command', cmd, cb));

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
    PUBLIC_ORIGIN: `${ORIGIN}/`,
    ADMIN_TOKEN: ADMIN,
    deps: { generateMap: (_s, n) => makeSmallMap(n) },
  });
  url = `http://127.0.0.1:${await server.listen()}`;
});

afterAll(async () => {
  clients.forEach((c) => c.close());
  await server.close();
});

describe('three clients play through setup and a few turns', () => {
  let code = '';
  const ids: string[] = [];
  const tokens: string[] = [];
  let alice: Client, bob: Client, cy: Client;

  it('creates a password room, joins, validates settings and starts (host only)', async () => {
    alice = await newClient();
    bob = await newClient();
    cy = await newClient();

    const created = await call<JoinAck>((cb) =>
      alice.emit('room:create', { name: 'Alice', password: 'pw', settings: { maxPlayers: 4 } }, cb),
    );
    if (!created.ok) throw new Error(created.error);
    code = created.code;
    expect(created.room.hasPassword).toBe(true);
    ids.push(created.playerId);
    tokens.push(created.token);

    const noPw = await call<JoinAck>((cb) => bob.emit('room:join', { code, name: 'Bob' }, cb));
    expect(noPw).toEqual({ ok: false, error: 'Wrong room password.' });
    for (const [c, name] of [
      [bob, 'Bob'],
      [cy, 'Cy'],
    ] as const) {
      const j = await call<JoinAck>((cb) =>
        c.emit('room:join', { code, name, password: 'pw' }, cb),
      );
      if (!j.ok) throw new Error(j.error);
      ids.push(j.playerId);
      tokens.push(j.token);
    }
    await until(() => alice.rooms.at(-1)?.players.length === 3, 'alice sees 3 players');

    // settings: host only, validated
    expect(
      await call<Ack>((cb) => bob.emit('room:settings', { settings: { vpTarget: 5 } }, cb)),
    ).toMatchObject({ ok: false });
    expect(
      await call<Ack>((cb) => alice.emit('room:settings', { settings: { maxPlayers: 12 } }, cb)),
    ).toMatchObject({ ok: false });
    expect(
      await call<Ack>((cb) =>
        alice.emit('room:settings', { settings: { vpTarget: 8, turnSeconds: 0, fog: true } }, cb),
      ),
    ).toEqual({ ok: true });
    await until(() => bob.rooms.at(-1)?.settings.vpTarget === 8, 'bob sees new settings');

    expect(await call<Ack>((cb) => bob.emit('room:start', cb))).toMatchObject({ ok: false });
    expect(await call<Ack>((cb) => alice.emit('room:start', cb))).toEqual({ ok: true });
    await until(() => [alice, bob, cy].every((c) => c.latest), 'everyone got a view');
  });

  it('gives every player only their own view', () => {
    [alice, bob, cy].forEach((c, i) => {
      const view = c.latest!.view;
      expect(view.me).toBe(ids[i]);
      const json = JSON.stringify(view);
      for (const t of tokens) expect(json).not.toContain(t);
      expect(json).not.toMatch(/rngState|rngSeed|"seed"|"knowledge"/);
      expect(view.players.map((p) => p.name)).toEqual(['Alice', 'Bob', 'Cy']);
    });
  });

  it('plays the setup phase and rejects out-of-turn commands with an error ack', async () => {
    const early = await send(bob, { type: 'setup:place', vertex: 'nope' });
    expect(early.ok).toBe(false);

    const layout = smallGameLayout(3);
    const byId: Record<string, Client> = { [ids[0]!]: alice, [ids[1]!]: bob, [ids[2]!]: cy };
    const seen = new Set<string>();
    for (const pid of [...ids, ...[...ids].reverse()]) {
      const l = layout[ids.indexOf(pid)]!;
      const second = seen.has(pid);
      seen.add(pid);
      const c = byId[pid]!;
      expect(
        await send(c, { type: 'setup:place', vertex: second ? l.settlementB : l.settlementA }),
      ).toEqual({ ok: true });
      expect(await send(c, { type: 'setup:place', edge: second ? l.roadB : l.roadA })).toEqual({
        ok: true,
      });
    }
    await until(() => alice.latest?.view.turn.phase === 'roll', 'roll phase reached');
  });

  it('rolls and ends turns, with out-of-turn errors and increasing revisions', async () => {
    const out = await send(bob, { type: 'turn:roll' });
    expect(out.ok).toBe(false);
    if (!out.ok) expect(out.error.length).toBeGreaterThan(5);

    expect(await send(alice, { type: 'turn:roll' })).toEqual({ ok: true });
    // a 7 would need the robber: only continue when the roll was an ordinary one
    await until(() => bob.latest?.view.turn.lastRoll !== undefined, 'bob sees the roll');
    if (alice.latest!.view.turn.phase === 'main') {
      expect(await send(alice, { type: 'turn:end' })).toEqual({ ok: true });
      await until(() => bob.latest?.view.turn.activePlayer === ids[1], 'turn passed to bob');
    }
    for (const c of [alice, bob, cy]) {
      expect([...c.revs]).toEqual([...c.revs].sort((a, b) => a - b));
      expect(c.latest?.rev).toBe(c.latest?.view.rev);
    }
  });

  it('answers chat and lets a client reconnect with its token', async () => {
    expect(await send(cy, { type: 'chat', text: 'hello there' })).toEqual({ ok: true });

    bob.close();
    await until(
      () => alice.rooms.at(-1)?.players.find((p) => p.id === ids[1])?.connected === false,
      'bob shown as disconnected',
    );

    const again = await newClient();
    const back = await call<JoinAck>((cb) =>
      again.emit('room:rejoin', { code, token: tokens[1]! }, cb),
    );
    expect(back.ok && back.playerId).toBe(ids[1]);
    await until(() => again.latest !== undefined, 'rejoined client got a view');
    expect(again.latest!.view.me).toBe(ids[1]);
    await until(
      () => alice.rooms.at(-1)?.players.find((p) => p.id === ids[1])?.connected === true,
      'bob back',
    );

    // the same seat in a second tab steps the first one aside
    const second = await newClient();
    await call<JoinAck>((cb) => second.emit('room:rejoin', { code, token: tokens[1]! }, cb));
    await until(() => !again.connected, 'old tab disconnected');
  });

  it('rate-limits floods of commands and ignores oversized or malformed payloads', async () => {
    const results: Ack[] = [];
    await Promise.all(
      Array.from({ length: 60 }, () =>
        send(alice, { type: 'turn:end' }).then((r) => results.push(r)),
      ),
    );
    expect(results.some((r) => !r.ok && r.error.includes('Slow down'))).toBe(true);

    await new Promise((r) => setTimeout(r, 1100)); // let the token bucket refill
    const bad = await call<Ack>((cb) =>
      alice.emit('command', { type: 'build:road', edge: 5 } as never, cb),
    );
    expect(bad).toEqual({ ok: false, error: 'That request was not understood.' });

    // a payload far above the 100 kB cap makes the server drop the connection
    const flooder = await newClient();
    flooder.emit('command', { type: 'chat', text: 'x'.repeat(300_000) }, () => undefined);
    await until(() => !flooder.connected, 'oversized payload rejected');
  });
});

describe('http: health, headers, CORS and admin tools', () => {
  it('serves /healthz with helmet headers', async () => {
    const res = await fetch(`${url}/healthz`);
    expect(res.status).toBe(200);
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
  });

  it('allows CORS only for PUBLIC_ORIGIN', async () => {
    const ok = await fetch(`${url}/healthz`, { headers: { Origin: ORIGIN } });
    expect(ok.headers.get('access-control-allow-origin')).toBe(ORIGIN);
    const evil = await fetch(`${url}/healthz`, { headers: { Origin: 'https://evil.example' } });
    expect(evil.headers.get('access-control-allow-origin')).toBeNull();
  });

  it('protects the admin endpoints and can list and kill rooms', async () => {
    expect((await fetch(`${url}/admin/rooms`)).status).toBe(401);
    expect(
      (await fetch(`${url}/admin/rooms`, { headers: { Authorization: 'Bearer nope' } })).status,
    ).toBe(401);
    const auth = { Authorization: `Bearer ${ADMIN}` };

    const victim = await newClient();
    const created = await call<JoinAck>((cb) => victim.emit('room:create', { name: 'Vic' }, cb));
    if (!created.ok) throw new Error('create failed');
    const list = (await (await fetch(`${url}/admin/rooms`, { headers: auth })).json()) as Array<{
      code: string;
    }>;
    expect(list.some((r) => r.code === created.code)).toBe(true);
    expect(JSON.stringify(list)).not.toContain(created.token);

    const del = await fetch(`${url}/admin/rooms/${created.code}`, {
      method: 'DELETE',
      headers: auth,
    });
    expect(del.status).toBe(200);
    await until(
      () => victim.errors.length > 0 || !victim.connected,
      'victim told the room is gone',
    );
    expect(server.rooms.get(created.code)).toBeUndefined();
    expect(
      (await fetch(`${url}/admin/rooms/${created.code}`, { method: 'DELETE', headers: auth }))
        .status,
    ).toBe(404);
  });
});
