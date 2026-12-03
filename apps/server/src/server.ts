// Builds the Fastify + Socket.IO server. index.ts starts it; tests start it on a random port.
import helmet from '@fastify/helmet';
import fastifyStatic from '@fastify/static';
import Fastify from 'fastify';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Server } from 'socket.io';
import type { Env } from './env';
import { registerLobby, type GameServer } from './lobby';
import { RoomManager } from './rooms';

/** apps/client/dist, relative to apps/server/src and apps/server/dist alike. */
export const DEFAULT_CLIENT_DIR = resolve(
  fileURLToPath(new URL('.', import.meta.url)),
  '../../client/dist',
);

export type ServerOptions = Pick<
  Env,
  'PORT' | 'HOST' | 'PUBLIC_ORIGIN' | 'MAX_ROOMS' | 'ROOM_TTL_HOURS' | 'LOG_LEVEL'
> & { clientDir?: string };

export async function createServer(options: ServerOptions) {
  const app = Fastify({ logger: { level: options.LOG_LEVEL } });
  const rooms = new RoomManager({
    maxRooms: options.MAX_ROOMS,
    ttlMs: options.ROOM_TTL_HOURS * 3600 * 1000,
  });

  // CSP is off for now: the PixiJS renderer needs to be checked against a strict policy first.
  await app.register(helmet, { contentSecurityPolicy: false });

  app.get('/healthz', async () => ({ ok: true, rooms: rooms.size, uptime: process.uptime() }));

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
    cors: options.PUBLIC_ORIGIN ? { origin: options.PUBLIC_ORIGIN } : undefined,
    maxHttpBufferSize: 100_000, // payload size cap
  });
  registerLobby(io, rooms);

  const sweeper = setInterval(() => rooms.sweepExpired(), 10 * 60 * 1000);
  sweeper.unref();

  return {
    app,
    io,
    rooms,
    /** Starts listening and returns the port actually used (useful with PORT=0). */
    async listen(): Promise<number> {
      await app.listen({ port: options.PORT, host: options.HOST });
      const addr = app.server.address();
      return typeof addr === 'object' && addr ? addr.port : options.PORT;
    },
    async close(): Promise<void> {
      clearInterval(sweeper);
      await io.close();
      await app.close().catch(() => undefined);
    },
  };
}
