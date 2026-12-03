// Socket.IO wiring: every inbound message is rate-limited, zod-validated, routed to the room
// manager or the game session, and answered with an ack. Plain-language errors only.
import {
  commandSchema,
  roomCreateSchema,
  roomJoinSchema,
  roomRejoinSchema,
  roomSettingsSchema,
  type Ack,
  type ClientToServerEvents,
  type JoinedInfo,
  type RoomInfo,
  type ServerToClientEvents,
} from '@catan/shared';
import type { Server, Socket } from 'socket.io';
import type { ZodType } from 'zod';
import { broadcastViews, startGame } from './game';
import { TokenBucket } from './ratelimit';
import { toRoomInfo, type Room, type RoomManager, type RoomPlayer } from './rooms';

export interface SocketData {
  code?: string;
  playerId?: string;
}
export type GameServer = Server<ClientToServerEvents, ServerToClientEvents, object, SocketData>;
type GameSocket = Socket<ClientToServerEvents, ServerToClientEvents, object, SocketData>;

const COMMANDS_PER_SECOND = 20;
const BAD_REQUEST = 'That request was not understood.';
const NOT_IN_ROOM = 'You are not in a room.';

export function registerLobby(io: GameServer, rooms: RoomManager): void {
  const nsp = io.of('/game') as unknown as GameServer;

  const sendRoom = (room: Room) => nsp.to(room.code).emit('room', toRoomInfo(room));
  const sendViews = (room: Room) =>
    broadcastViews(room, (socketId, payload) => nsp.to(socketId).emit('view', payload));

  nsp.on('connection', (socket: GameSocket) => {
    const bucket = new TokenBucket(COMMANDS_PER_SECOND);

    /** Wrap a handler: rate limit + validate + always answer the ack. */
    function on<T>(
      event: keyof ClientToServerEvents,
      schema: ZodType<T> | null,
      run: (msg: T) => Ack<object>,
    ) {
      socket.on(event as 'room:start', (...args: unknown[]) => {
        const ack = args[args.length - 1];
        const reply = (r: Ack<object>) =>
          typeof ack === 'function' && (ack as (r: Ack<object>) => void)(r);
        if (!bucket.take()) return reply({ ok: false, error: 'Slow down: too many requests.' });
        let msg = undefined as T;
        if (schema) {
          const parsed = schema.safeParse(args[0]);
          if (!parsed.success) return reply({ ok: false, error: BAD_REQUEST });
          msg = parsed.data;
        }
        try {
          reply(run(msg));
        } catch (err) {
          console.error(`Error while handling ${event}:`, err);
          reply({ ok: false, error: 'Something went wrong on the server.' });
        }
      });
    }

    const current = (): { room: Room; player: RoomPlayer } | undefined => {
      const { code, playerId } = socket.data;
      const room = code ? rooms.get(code) : undefined;
      const player = room?.players.find((p) => p.id === playerId);
      return room && player ? { room, player } : undefined;
    };

    /** Bind this socket to a seat and tell everyone. */
    const seat = (room: Room, player: RoomPlayer): Ack<JoinedInfo & { room: RoomInfo }> => {
      rooms.attachSocket(room, player, socket.id);
      socket.data = { code: room.code, playerId: player.id };
      void socket.join(room.code);
      sendRoom(room);
      if (room.started) sendViews(room);
      return {
        ok: true,
        code: room.code,
        playerId: player.id,
        token: player.token,
        room: toRoomInfo(room),
      };
    };

    on('room:create', roomCreateSchema, (m) => {
      if (current()) return { ok: false, error: 'You are already in a room. Leave it first.' };
      const r = rooms.createRoom(m.name, m.settings, m.password);
      return r.ok ? seat(r.room, r.player) : r;
    });

    on('room:join', roomJoinSchema, (m) => {
      if (current()) return { ok: false, error: 'You are already in a room. Leave it first.' };
      const r = rooms.joinRoom(m.code, m.name, m.password);
      return r.ok ? seat(r.room, r.player) : r;
    });

    on('room:rejoin', roomRejoinSchema, (m) => {
      const r = rooms.rejoin(m.code, m.token);
      return r.ok ? seat(r.room, r.player) : r;
    });

    on('room:settings', roomSettingsSchema, (m) => {
      const cur = current();
      if (!cur) return { ok: false, error: NOT_IN_ROOM };
      const r = rooms.updateSettings(cur.room, cur.player.id, m.settings);
      if (r.ok) sendRoom(cur.room);
      return r;
    });

    on('room:start', null, () => {
      const cur = current();
      if (!cur) return { ok: false, error: NOT_IN_ROOM };
      if (cur.room.hostId !== cur.player.id)
        return { ok: false, error: 'Only the host can start the game.' };
      if (cur.room.started) return { ok: false, error: 'The game has already started.' };
      const started = startGame(cur.room);
      if (!started.ok) return started;
      cur.room.game = started.session;
      cur.room.started = true;
      sendRoom(cur.room);
      sendViews(cur.room);
      return { ok: true };
    });

    on('room:leave', null, () => {
      const cur = current();
      if (!cur) return { ok: true };
      void socket.leave(cur.room.code);
      socket.data = {};
      const room = rooms.leave(cur.room.code, cur.player.id);
      if (room) sendRoom(room);
      return { ok: true };
    });

    on('command', commandSchema, (command) => {
      const cur = current();
      if (!cur) return { ok: false, error: NOT_IN_ROOM };
      if (!cur.room.game) return { ok: false, error: 'The game has not started yet.' };
      const ack = cur.room.game.handleCommand(cur.player.id, command);
      if (ack.ok) sendViews(cur.room);
      return ack;
    });

    socket.on('disconnect', () => {
      const { code, playerId } = socket.data;
      if (!code || !playerId) return;
      const room = rooms.detachSocket(code, playerId);
      if (room) sendRoom(room);
    });
  });
}
