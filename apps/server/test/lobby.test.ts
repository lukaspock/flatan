// M0 acceptance: two Socket.IO clients create/join a room and see each other's names.
import type {
  Ack,
  ClientToServerEvents,
  JoinedInfo,
  RoomInfo,
  ServerToClientEvents,
} from '@catan/shared';
import { io as connect, type Socket } from 'socket.io-client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeSmallMap } from '@catan/shared/testing';
import { createServer } from '../src/server';

type Client = Socket<ServerToClientEvents, ClientToServerEvents>;
type JoinAck = Ack<JoinedInfo & { room: RoomInfo }>;

let server: Awaited<ReturnType<typeof createServer>>;
let url: string;
const clients: Client[] = [];

function newClient(): Promise<Client> {
  const c: Client = connect(`${url}/game`, { transports: ['websocket'], forceNew: true });
  clients.push(c);
  return new Promise((resolve, reject) => {
    c.on('connect', () => resolve(c));
    c.on('connect_error', reject);
  });
}

/** Wait until a `room` event satisfies the predicate. */
function waitForRoom(c: Client, test: (r: RoomInfo) => boolean): Promise<RoomInfo> {
  return new Promise((resolve) => {
    const handler = (r: RoomInfo) => {
      if (test(r)) {
        c.off('room', handler);
        resolve(r);
      }
    };
    c.on('room', handler);
  });
}

const call = <T>(fn: (cb: (r: T) => void) => void) => new Promise<T>((resolve) => fn(resolve));

beforeAll(async () => {
  server = await createServer({
    PORT: 0,
    HOST: '127.0.0.1',
    MAX_ROOMS: 5,
    ROOM_TTL_HOURS: 1,
    LOG_LEVEL: 'silent',
    deps: { generateMap: (_seed, players) => makeSmallMap(players) },
  });
  const port = await server.listen();
  url = `http://127.0.0.1:${port}`;
});

afterAll(async () => {
  clients.forEach((c) => c.close());
  await server.close();
});

describe('server', () => {
  it('answers /healthz', async () => {
    const res = await fetch(`${url}/healthz`);
    expect(res.status).toBe(200);
    expect(((await res.json()) as { ok: boolean }).ok).toBe(true);
  });

  it('lets two clients create and join a room and see each other', async () => {
    const alice = await newClient();
    const bob = await newClient();

    const created = await call<JoinAck>((cb) => alice.emit('room:create', { name: 'Alice' }, cb));
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    expect(created.code).toMatch(/^[A-HJKMNP-Z2-9]{6}$/);

    const aliceSeesBob = waitForRoom(alice, (r) => r.players.length === 2);
    const joined = await call<JoinAck>((cb) =>
      bob.emit('room:join', { code: created.code, name: 'Bob' }, cb),
    );
    expect(joined.ok).toBe(true);
    if (!joined.ok) return;

    expect(joined.room.players.map((p) => p.name)).toEqual(['Alice', 'Bob']);
    expect(joined.room.players[0]?.isHost).toBe(true);
    const seen = await aliceSeesBob;
    expect(seen.players.map((p) => p.name)).toEqual(['Alice', 'Bob']);
    expect(new Set(seen.players.map((p) => p.colour)).size).toBe(2);
    expect(JSON.stringify(seen)).not.toContain(created.token); // tokens stay secret
  });

  it('gives plain-language errors', async () => {
    const c = await newClient();
    const wrongCode = await call<JoinAck>((cb) =>
      c.emit('room:join', { code: 'ZZZZZZ', name: 'Eve' }, cb),
    );
    expect(wrongCode).toEqual({ ok: false, error: expect.stringContaining('No room') });
    const garbage = await call<JoinAck>((cb) => c.emit('room:join', { nope: 1 } as never, cb));
    expect(garbage.ok).toBe(false);
  });

  it('lets a player rejoin with the reconnect token after a disconnect', async () => {
    const a = await newClient();
    const created = await call<JoinAck>((cb) => a.emit('room:create', { name: 'Rita' }, cb));
    if (!created.ok) throw new Error('create failed');
    a.close();

    const again = await newClient();
    const back = await call<JoinAck>((cb) =>
      again.emit('room:rejoin', { code: created.code, token: created.token }, cb),
    );
    expect(back.ok && back.playerId).toBe(created.playerId);
    const bad = await call<JoinAck>((cb) =>
      again.emit('room:rejoin', { code: created.code, token: 'wrong-token-123' }, cb),
    );
    expect(bad.ok).toBe(false);
  });

  it('starts a solo game and sends the host their own view', async () => {
    const c = await newClient();
    const gotView = new Promise<{ rev: number; view: { me: string } }>((resolve) =>
      c.once('view', resolve),
    );
    const created = await call<JoinAck>((cb) => c.emit('room:create', { name: 'Solo' }, cb));
    const r = await call<Ack>((cb) => c.emit('room:start', cb));
    expect(r).toEqual({ ok: true });
    const { view } = await gotView;
    expect(created.ok && view.me).toBe(created.ok && created.playerId);
  });
});
