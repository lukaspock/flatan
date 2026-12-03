// Room lifecycle: create / join / rejoin / leave, join codes, settings, expiry.
// Pure bookkeeping with no sockets in here (lobby.ts connects it to Socket.IO), so it is easy to
// test and to extend (host migration, persistence, admin tools).
import {
  DEFAULT_SETTINGS,
  JOIN_CODE_ALPHABET,
  JOIN_CODE_LENGTH,
  PLAYER_COLOURS,
  settingsSchema,
  type RoomInfo,
} from '@catan/shared';
import { randomBytes, randomInt } from 'node:crypto';
import type { z } from 'zod';
import type { GameSession } from './game';

export type RoomSettings = z.infer<typeof settingsSchema>;

export interface RoomPlayer {
  id: string;
  name: string;
  colour: string;
  /** Secret reconnect token. Never put it in RoomInfo. */
  token: string;
  socketId?: string;
  connected: boolean;
}

export interface Room {
  code: string;
  hostId: string;
  settings: RoomSettings;
  password?: string;
  players: RoomPlayer[];
  started: boolean;
  game?: GameSession;
  createdAt: number;
  lastActive: number;
}

export type Outcome<T> = ({ ok: true } & T) | { ok: false; error: string };
type Joined = { room: Room; player: RoomPlayer };

export function generateJoinCode(taken: (code: string) => boolean): string {
  for (;;) {
    let code = '';
    for (let i = 0; i < JOIN_CODE_LENGTH; i++) {
      code += JOIN_CODE_ALPHABET[randomInt(JOIN_CODE_ALPHABET.length)];
    }
    if (!taken(code)) return code;
  }
}

/** First palette colour that no player in the room uses yet. */
export function freeColour(players: RoomPlayer[]): string {
  const used = new Set(players.map((p) => p.colour));
  return PLAYER_COLOURS.find((c) => !used.has(c)) ?? PLAYER_COLOURS[0];
}

export function toRoomInfo(room: Room): RoomInfo {
  return {
    code: room.code,
    hostId: room.hostId,
    started: room.started,
    settings: room.settings,
    hasPassword: Boolean(room.password),
    players: room.players.map((p) => ({
      id: p.id,
      name: p.name,
      colour: p.colour,
      connected: p.connected,
      isHost: p.id === room.hostId,
    })),
  };
}

export class RoomManager {
  private readonly rooms = new Map<string, Room>();

  constructor(
    private readonly options: { maxRooms: number; ttlMs: number },
    private readonly now: () => number = Date.now,
  ) {}

  get size(): number {
    return this.rooms.size;
  }

  get(code: string): Room | undefined {
    return this.rooms.get(code);
  }

  createRoom(
    name: string,
    settings: Partial<RoomSettings> | undefined,
    password: string | undefined,
  ): Outcome<Joined> {
    if (this.rooms.size >= this.options.maxRooms) {
      return { ok: false, error: 'The server is full right now. Please try again later.' };
    }
    const code = generateJoinCode((c) => this.rooms.has(c));
    const player = newPlayer(name, []);
    const room: Room = {
      code,
      hostId: player.id,
      settings: { ...DEFAULT_SETTINGS, ...settings },
      password: password || undefined,
      players: [player],
      started: false,
      createdAt: this.now(),
      lastActive: this.now(),
    };
    this.rooms.set(code, room);
    return { ok: true, room, player };
  }

  joinRoom(code: string, name: string, password: string | undefined): Outcome<Joined> {
    const room = this.rooms.get(code);
    if (!room)
      return { ok: false, error: 'No room with that code. Check the letters and try again.' };
    if (room.password && room.password !== password)
      return { ok: false, error: 'Wrong room password.' };
    if (room.started) return { ok: false, error: 'This game has already started.' };
    if (room.players.length >= room.settings.maxPlayers)
      return { ok: false, error: 'This room is full.' };
    if (room.players.some((p) => p.name.toLowerCase() === name.toLowerCase())) {
      return { ok: false, error: 'Someone in this room already uses that name. Pick another one.' };
    }
    const player = newPlayer(name, room.players);
    room.players.push(player);
    room.lastActive = this.now();
    return { ok: true, room, player };
  }

  rejoin(code: string, token: string): Outcome<Joined> {
    const room = this.rooms.get(code);
    const player = room?.players.find((p) => p.token === token);
    if (!room || !player) {
      return { ok: false, error: 'Your seat was not found. The room may have been closed.' };
    }
    room.lastActive = this.now();
    return { ok: true, room, player };
  }

  /** Remember which socket belongs to a player (also marks them connected). */
  attachSocket(room: Room, player: RoomPlayer, socketId: string): void {
    player.socketId = socketId;
    player.connected = true;
  }

  /** A socket dropped. Keep the seat so the player can rejoin. Returns the affected room. */
  detachSocket(code: string, playerId: string): Room | undefined {
    const room = this.rooms.get(code);
    const player = room?.players.find((p) => p.id === playerId);
    if (!room || !player) return undefined;
    player.connected = false;
    player.socketId = undefined;
    return room;
  }

  /** Leave on purpose. Before the game starts the seat is freed; afterwards it is only released. */
  leave(code: string, playerId: string): Room | undefined {
    const room = this.rooms.get(code);
    if (!room) return undefined;
    if (room.started) return this.detachSocket(code, playerId);
    room.players = room.players.filter((p) => p.id !== playerId);
    if (room.players.length === 0) {
      this.rooms.delete(code);
      return undefined;
    }
    if (room.hostId === playerId) room.hostId = (room.players[0] as RoomPlayer).id; // host migration
    return room;
  }

  updateSettings(room: Room, playerId: string, patch: Partial<RoomSettings>): Outcome<object> {
    if (room.hostId !== playerId)
      return { ok: false, error: 'Only the host can change the settings.' };
    if (room.started) return { ok: false, error: 'The game has already started.' };
    const merged = settingsSchema.safeParse({ ...room.settings, ...patch });
    if (!merged.success) return { ok: false, error: 'Those settings are not allowed.' };
    if (merged.data.maxPlayers < room.players.length) {
      return { ok: false, error: 'There are already more players in the room than that.' };
    }
    room.settings = merged.data;
    room.lastActive = this.now();
    return { ok: true };
  }

  /** Delete rooms nobody touched for the TTL. Returns how many were removed. */
  sweepExpired(): number {
    let removed = 0;
    for (const [code, room] of this.rooms) {
      if (this.now() - room.lastActive > this.options.ttlMs) {
        this.rooms.delete(code);
        removed++;
      }
    }
    return removed;
  }
}

function newPlayer(name: string, existing: RoomPlayer[]): RoomPlayer {
  return {
    id: `p_${randomBytes(4).toString('hex')}`,
    name,
    colour: freeColour(existing),
    token: randomBytes(16).toString('hex'),
    connected: false,
  };
}
