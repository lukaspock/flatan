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
import { broadcastViews } from './game';
import { TokenBucket } from './ratelimit';
import { toRoomInfo, type Room, type RoomManager, type RoomPlayer } from './rooms';

export interface SocketData {
  code?: string;
  playerId?: string;
}
export type GameServer = Server<ClientToServerEvents, ServerToClientEvents, object, SocketData>;
type GameSocket = Socket<ClientToServerEvents, ServerToClientEvents, object, SocketData>;

/** Plan section 10: 20 requests per second per socket. */
export const REQUESTS_PER_SECOND = 20;
/** Chat is flooded more easily than it is useful, so it gets its own, smaller budget. */
const CHAT_PER_SECOND = 2;
const BAD_REQUEST = 'That request was not understood.';
const NOT_IN_ROOM = 'You are not in a room.';

export function registerLobby(io: GameServer, rooms: RoomManager): void {
  const nsp = io.of('/game') as unknown as GameServer;

  // One message per player: the host's copy may carry the map seed, nobody else's ever does.
  const sendRoom = (room: Room) => {
    for (const p of room.players) {
      if (p.socketId) nsp.to(p.socketId).emit('room', toRoomInfo(room, p.id));
    }
  };
  const sendViews = (room: Room) =>
    broadcastViews(room.players, room.game, (socketId, payload) =>
      nsp.to(socketId).emit('view', payload),
    );
  const sendNotice = (room: Room, text: string) => nsp.to(room.code).emit('notice', { text });

  rooms.onRoomChanged = sendRoom;
  rooms.onViewsChanged = sendViews;
  rooms.onNotice = sendNotice;
  rooms.onClosed = (room, reason) => {
    nsp.to(room.code).emit('error', { message: reason });
    nsp.in(room.code).disconnectSockets(true);
  };

  nsp.on('connection', (socket: GameSocket) => {
    const bucket = new TokenBucket(REQUESTS_PER_SECOND);
    const chatBucket = new TokenBucket(CHAT_PER_SECOND);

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
          socket.emit('error', { message: 'Something went wrong on the server.' });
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
    const seat = (
      room: Room,
      player: RoomPlayer,
      verb: 'joined' | 'is back',
    ): Ack<JoinedInfo & { room: RoomInfo }> => {
      // The same seat opened in a second tab: the older connection steps aside.
      const older = player.socketId ? io.of('/game').sockets.get(player.socketId) : undefined;
      if (older && older.id !== socket.id) {
        (older as unknown as GameSocket).data = {};
        older.emit('notice', {
          text: 'You opened this game in another tab. This tab is now idle.',
        });
        older.disconnect(true);
      }
      rooms.attachSocket(room, player, socket.id);
      socket.data = { code: room.code, playerId: player.id };
      void socket.join(room.code);
      sendRoom(room);
      socket.to(room.code).emit('notice', { text: `${player.name} ${verb}.` });
      if (room.started) {
        const view = room.game?.viewFor(player.id);
        if (view) socket.emit('view', { view, rev: view.rev });
      }
      return {
        ok: true,
        code: room.code,
        playerId: player.id,
        token: player.token,
        room: toRoomInfo(room, player.id),
      };
    };

    on('room:create', roomCreateSchema, (m) => {
      if (current()) return { ok: false, error: 'You are already in a room. Leave it first.' };
      const r = rooms.createRoom(m.name, m.settings, m.password);
      return r.ok ? seat(r.room, r.player, 'joined') : r;
    });

    on('room:join', roomJoinSchema, (m) => {
      if (current()) return { ok: false, error: 'You are already in a room. Leave it first.' };
      const r = rooms.joinRoom(m.code, m.name, m.password);
      return r.ok ? seat(r.room, r.player, 'joined') : r;
    });

    on('room:rejoin', roomRejoinSchema, (m) => {
      const r = rooms.rejoin(m.code, m.token);
      return r.ok ? seat(r.room, r.player, 'is back') : r;
    });

    on('room:settings', roomSettingsSchema, (m) => {
      const cur = current();
      if (!cur) return { ok: false, error: NOT_IN_ROOM };
      const r = rooms.updateSettings(cur.room, cur.player.id, m.settings, m.password);
      if (r.ok) sendRoom(cur.room);
      return r;
    });

    on('room:start', null, () => {
      const cur = current();
      if (!cur) return { ok: false, error: NOT_IN_ROOM };
      const started = rooms.start(cur.room, cur.player.id);
      if (!started.ok) return started;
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
      if (command.type === 'chat' && !chatBucket.take()) {
        return { ok: false, error: 'You are chatting too fast.' };
      }
      rooms.touch(cur.room);
      // On success the session pushes fresh views to everyone through its `changed` hook.
      return cur.room.game.handleCommand(cur.player.id, command);
    });

    socket.on('disconnect', () => {
      const { code, playerId } = socket.data;
      if (!code || !playerId) return;
      const name = rooms.get(code)?.players.find((p) => p.id === playerId)?.name;
      const room = rooms.detachSocket(code, playerId, socket.id);
      if (!room) return;
      sendRoom(room);
      if (name) sendNotice(room, `${name} disconnected.`);
    });
  });
}
