// Builds the Fastify + Socket.IO server. index.ts starts it; tests start it on a random port.
import helmet from '@fastify/helmet';
import fastifyStatic from '@fastify/static';
import Fastify from 'fastify';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { timingSafeEqual } from 'node:crypto';
import { Server } from 'socket.io';
import { resolveDeps, type Deps } from './deps';
import type { Env } from './env';
import { registerLobby, type GameServer } from './lobby';
import { RoomManager, toRoomInfo } from './rooms';

/** apps/client/dist, relative to apps/server/src and apps/server/dist alike. */
export const DEFAULT_CLIENT_DIR = resolve(
  fileURLToPath(new URL('.', import.meta.url)),
  '../../client/dist',
);

export type ServerOptions = Pick<
  Env,
  'PORT' | 'HOST' | 'PUBLIC_ORIGIN' | 'MAX_ROOMS' | 'ROOM_TTL_HOURS' | 'LOG_LEVEL'
> & {
  clientDir?: string;
  /** Enables the /admin endpoints (list and kill rooms) when set. */
  ADMIN_TOKEN?: string;
  /** Test seams: clock, repository, rules engine, map generator, seat hold times... */
  deps?: Partial<Deps>;
};

/** "https://x.example/" -> "https://x.example"; undefined when unset or not a URL. */
function normaliseOrigin(origin: string | undefined): string | undefined {
  if (!origin) return undefined;
  try {
    return new URL(origin).origin;
  } catch {
    return undefined;
  }
}

function sameSecret(given: string | undefined, expected: string): boolean {
  const a = Buffer.from(given ?? '');
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function createServer(options: ServerOptions) {
  const app = Fastify({ logger: { level: options.LOG_LEVEL } });
  const deps = resolveDeps(options.deps);
  const origin = normaliseOrigin(options.PUBLIC_ORIGIN);
  const rooms = new RoomManager(
    { maxRooms: options.MAX_ROOMS, ttlMs: options.ROOM_TTL_HOURS * 3600 * 1000 },
    deps,
  );

  // CSP is off for now: the PixiJS renderer needs to be checked against a strict policy first.
  await app.register(helmet, { contentSecurityPolicy: false });

  // CORS: only PUBLIC_ORIGIN may read our HTTP responses from another origin.
  app.addHook('onRequest', async (req, reply) => {
    if (origin && req.headers.origin === origin) {
      reply.header('Access-Control-Allow-Origin', origin).header('Vary', 'Origin');
    }
  });

  app.get('/healthz', async () => ({ ok: true, rooms: rooms.size, uptime: process.uptime() }));

  // Optional admin endpoints, only when ADMIN_TOKEN is set: Authorization: Bearer <token>.
  const adminToken = options.ADMIN_TOKEN;
  if (adminToken) {
    const allowed = (header: string | undefined) =>
      sameSecret(header?.replace(/^Bearer\s+/i, ''), adminToken);
    app.get('/admin/rooms', async (req, reply) => {
      if (!allowed(req.headers.authorization))
        return reply.code(401).send({ error: 'Unauthorized' });
      return rooms.list().map((r) => ({
        ...toRoomInfo(r),
        players: r.players.map((p) => ({ name: p.name, connected: p.connected })),
        rev: r.game?.state.rev,
        lastActive: r.lastActive,
      }));
    });
    app.delete<{ Params: { code: string } }>('/admin/rooms/:code', async (req, reply) => {
      if (!allowed(req.headers.authorization))
        return reply.code(401).send({ error: 'Unauthorized' });
      return rooms.kill(req.params.code.toUpperCase())
        ? { ok: true }
        : reply.code(404).send({ error: 'No such room' });
    });
  }

  const clientDir = options.clientDir ?? DEFAULT_CLIENT_DIR;
  if (existsSync(resolve(clientDir, 'index.html'))) {
    await app.register(fastifyStatic, { root: clientDir });
    // Unknown GET paths fall back to the single-page app (so /?room=CODE and reloads work).
    app.setNotFoundHandler((req, reply) => {
      if (req.method === 'GET' && !req.url.startsWith('/socket.io'))
        return reply.sendFile('index.html');
      return reply.code(404).send({ error: 'Not found' });
    });
  } else {
    app.get('/', async (_req, reply) =>
      reply
        .type('text/plain')
        .send('The client has not been built yet. Run "npm run build", or use "npm run dev".'),
    );
  }

  await app.ready();
  const io: GameServer = new Server(app.server, {
    cors: origin ? { origin } : undefined,
    maxHttpBufferSize: 100_000, // payload size cap
  });
  registerLobby(io, rooms);
  const restored = rooms.loadPersisted(); // after the hooks exist, before anyone connects
  if (restored > 0) app.log.info(`Restored ${restored} room(s) from storage.`);

  const sweeper = setInterval(() => rooms.sweepExpired(), 10 * 60 * 1000);
  sweeper.unref();

  return {
    app,
    io,
    rooms,
    deps,
    /** Starts listening and returns the port actually used (useful with PORT=0). */
    async listen(): Promise<number> {
      await app.listen({ port: options.PORT, host: options.HOST });
      const addr = app.server.address();
      return typeof addr === 'object' && addr ? addr.port : options.PORT;
    },
    /** Graceful shutdown: tell players, stop timers, close sockets, HTTP and the database. */
    async close(): Promise<void> {
      clearInterval(sweeper);
      for (const room of rooms.list()) {
        (io.of('/game') as unknown as GameServer)
          .to(room.code)
          .emit('notice', { text: 'The server is restarting. Your game is saved.' });
      }
      rooms.dispose();
      await io.close();
      await app.close().catch(() => undefined);
      deps.repository.close(); // SQLite writes are synchronous, so nothing is left to flush
    },
  };
}
