// Room lifecycle: create / join / rejoin / leave, join codes, settings, host migration, seat
// holds, expiry and persistence. No sockets in here (lobby.ts connects it to Socket.IO), so it is
// easy to test. Timers all go through the injected Clock.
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
import type { Deps } from './deps';
import type { TimerHandle } from './clock';
import {
  repositoryJournal,
  restoreGame,
  startGame,
  type GameSession,
  type SessionHooks,
} from './game';
import type { RoomRecord } from './persistence';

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
  /** Public map seed and the secret PRNG seed of the running game (also saved in the room header). */
  seed?: number;
  rngSeed?: number;
  createdAt: number;
  lastActive: number;
}

export type Outcome<T> = ({ ok: true } & T) | { ok: false; error: string };
type Joined = { room: Room; player: RoomPlayer };

export interface RoomLimits {
  maxRooms: number;
  ttlMs: number;
}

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

/**
 * What one viewer may know about the room. The map seed lets anybody rebuild the whole map, so
 * only the host sees it, and only in the lobby (it is their own setting). Nobody gets it once the
 * game has started, and without a viewer (admin list, tests) it is never included.
 */
export function toRoomInfo(room: Room, viewerId?: string): RoomInfo {
  const { seed, ...publicSettings } = room.settings;
  const showSeed = viewerId !== undefined && viewerId === room.hostId && !room.started;
  return {
    code: room.code,
    hostId: room.hostId,
    started: room.started,
    settings: showSeed && seed !== undefined ? { ...publicSettings, seed } : publicSettings,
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

function toRecord(room: Room): RoomRecord {
  return {
    code: room.code,
    hostId: room.hostId,
    settings: room.settings,
    password: room.password,
    players: room.players.map(({ id, name, colour, token }) => ({ id, name, colour, token })),
    started: room.started,
    seed: room.seed,
    rngSeed: room.rngSeed,
    createdAt: room.createdAt,
  };
}

export class RoomManager {
  private readonly rooms = new Map<string, Room>();
  private readonly seatTimers = new Map<string, TimerHandle>();
  private readonly hostTimers = new Map<string, TimerHandle>();

  /** Set by lobby.ts: push the lobby info / fresh views / a message to everyone in a room. */
  onRoomChanged?: (room: Room) => void;
  onViewsChanged?: (room: Room) => void;
  onNotice?: (room: Room, text: string) => void;
  /** A room is gone (expired or killed): disconnect everybody still in it. */
  onClosed?: (room: Room, reason: string) => void;

  constructor(
    private readonly limits: RoomLimits,
    private readonly deps: Deps,
  ) {}

  get size(): number {
    return this.rooms.size;
  }

  get(code: string): Room | undefined {
    return this.rooms.get(code);
  }

  list(): Room[] {
    return [...this.rooms.values()];
  }

  private now(): number {
    return this.deps.clock.now();
  }

  /** Mark the room as used just now and save the room header. */
  private save(room: Room): void {
    room.lastActive = this.now();
    try {
      this.deps.repository.saveRoom(toRecord(room));
    } catch (err) {
      console.error('Could not save the room:', err);
    }
  }

  touch(room: Room): void {
    room.lastActive = this.now();
  }

  // ---------- create / join / rejoin ----------

  createRoom(
    name: string,
    settings: Partial<RoomSettings> | undefined,
    password: string | undefined,
  ): Outcome<Joined> {
    if (this.rooms.size >= this.limits.maxRooms) {
      return { ok: false, error: 'The server is full right now. Please try again later.' };
    }
    const merged = settingsSchema.safeParse({ ...DEFAULT_SETTINGS, ...settings });
    if (!merged.success) return { ok: false, error: 'Those settings are not allowed.' };
    const code = generateJoinCode((c) => this.rooms.has(c));
    const player = newPlayer(name, []);
    const room: Room = {
      code,
      hostId: player.id,
      settings: merged.data,
      password: password || undefined,
      players: [player],
      started: false,
      createdAt: this.now(),
      lastActive: this.now(),
    };
    this.rooms.set(code, room);
    this.save(room);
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
    this.save(room);
    return { ok: true, room, player };
  }

  rejoin(code: string, token: string): Outcome<Joined> {
    const room = this.rooms.get(code);
    const player = room?.players.find((p) => p.token === token);
    if (!room || !player) {
      return { ok: false, error: 'Your seat was not found. The room may have been closed.' };
    }
    this.touch(room);
    return { ok: true, room, player };
  }

  // ---------- presence ----------

  /** Remember which socket belongs to a player (also marks them connected, cancels seat holds). */
  attachSocket(room: Room, player: RoomPlayer, socketId: string): void {
    player.socketId = socketId;
    player.connected = true;
    this.clearSeatTimers(room.code, player.id);
    room.game?.setIdle(player.id, false); // welcome back: the server stops playing their turns
    room.game?.resume(); // the turn timer pauses while nobody is connected
    this.touch(room);
  }

  /**
   * A socket dropped. The seat is kept for `seatHoldMs` so the player can come back with their
   * token (R13). Afterwards a lobby seat is freed and a running game marks the player idle.
   */
  detachSocket(code: string, playerId: string, socketId?: string): Room | undefined {
    const room = this.rooms.get(code);
    const player = room?.players.find((p) => p.id === playerId);
    if (!room || !player) return undefined;
    if (socketId && player.socketId && player.socketId !== socketId) return room; // already replaced
    player.connected = false;
    player.socketId = undefined;
    this.touch(room);

    const key = seatKey(code, playerId);
    this.deps.clock.clearTimeout(this.seatTimers.get(key));
    this.seatTimers.set(
      key,
      this.deps.clock.setTimeout(() => this.seatExpired(code, playerId), this.deps.seatHoldMs),
    );
    if (!room.started && room.hostId === playerId) {
      this.deps.clock.clearTimeout(this.hostTimers.get(code));
      this.hostTimers.set(
        code,
        this.deps.clock.setTimeout(
          () => this.hostGraceExpired(code, playerId),
          this.deps.hostGraceMs,
        ),
      );
    }
    return room;
  }

  private clearSeatTimers(code: string, playerId: string): void {
    const key = seatKey(code, playerId);
    this.deps.clock.clearTimeout(this.seatTimers.get(key));
    this.seatTimers.delete(key);
    if (this.rooms.get(code)?.hostId === playerId) {
      this.deps.clock.clearTimeout(this.hostTimers.get(code));
      this.hostTimers.delete(code);
    }
  }

  private seatExpired(code: string, playerId: string): void {
    this.seatTimers.delete(seatKey(code, playerId));
    const room = this.rooms.get(code);
    const player = room?.players.find((p) => p.id === playerId);
    if (!room || !player || player.connected) return;
    if (room.started) {
      room.game?.setIdle(playerId, true);
      this.onNotice?.(
        room,
        `${player.name} has been away for a while. The server will play their turns.`,
      );
      return;
    }
    this.onNotice?.(room, `${player.name} was disconnected for too long and lost their seat.`);
    this.removePlayer(room, playerId);
  }

  private hostGraceExpired(code: string, hostId: string): void {
    this.hostTimers.delete(code);
    const room = this.rooms.get(code);
    if (!room || room.started || room.hostId !== hostId) return;
    if (room.players.find((p) => p.id === hostId)?.connected) return;
    if (this.migrateHost(room, hostId)) this.onRoomChanged?.(room);
  }

  /** Give the host role to a connected player (or any other player). Returns false if nobody is left. */
  private migrateHost(room: Room, leavingId: string): boolean {
    const others = room.players.filter((p) => p.id !== leavingId);
    const next = others.find((p) => p.connected) ?? others[0];
    if (!next) return false;
    room.hostId = next.id;
    this.save(room);
    this.onNotice?.(room, `${next.name} is now the host.`);
    return true;
  }

  // ---------- leaving ----------

  /** Leave on purpose. Before the game starts the seat is freed; afterwards it is only released. */
  leave(code: string, playerId: string): Room | undefined {
    const room = this.rooms.get(code);
    if (!room) return undefined;
    if (room.started) return this.detachSocket(code, playerId);
    return this.removePlayer(room, playerId);
  }

  private removePlayer(room: Room, playerId: string): Room | undefined {
    this.clearSeatTimers(room.code, playerId);
    const wasHost = room.hostId === playerId;
    if (wasHost) {
      this.deps.clock.clearTimeout(this.hostTimers.get(room.code));
      this.hostTimers.delete(room.code);
    }
    room.players = room.players.filter((p) => p.id !== playerId);
    if (room.players.length === 0) {
      this.deleteRoom(room);
      return undefined;
    }
    if (wasHost) this.migrateHost(room, playerId);
    this.save(room);
    this.onRoomChanged?.(room);
    return room;
  }

  // ---------- settings and start ----------

  updateSettings(
    room: Room,
    playerId: string,
    patch: Partial<RoomSettings>,
    password?: string | null,
  ): Outcome<object> {
    if (room.hostId !== playerId)
      return { ok: false, error: 'Only the host can change the settings.' };
    if (room.started) return { ok: false, error: 'The game has already started.' };
    const merged = settingsSchema.safeParse({ ...room.settings, ...patch });
    if (!merged.success) return { ok: false, error: 'Those settings are not allowed.' };
    if (merged.data.maxPlayers < room.players.length) {
      return { ok: false, error: 'There are already more players in the room than that.' };
    }
    room.settings = merged.data;
    if (password !== undefined) room.password = password || undefined; // '' or null removes it
    this.save(room);
    return { ok: true };
  }

  /** Host only: generate the map, create the game and save it. The caller sends the views. */
  start(room: Room, playerId: string): Outcome<object> {
    if (room.hostId !== playerId) return { ok: false, error: 'Only the host can start the game.' };
    if (room.started) return { ok: false, error: 'The game has already started.' };
    if (room.players.length < 1) return { ok: false, error: 'Nobody is in the room.' };
    const started = startGame(
      {
        code: room.code,
        players: room.players.map(({ id, name, colour }) => ({ id, name, colour })),
        settings: room.settings,
      },
      this.deps,
      this.sessionHooks(room),
      repositoryJournal(this.deps.repository, room.code),
    );
    if (!started.ok) return started;
    room.game = started.session;
    room.seed = started.seed;
    room.rngSeed = started.rngSeed;
    room.started = true;
    this.save(room);
    return { ok: true };
  }

  sessionHooks(room: Room): SessionHooks {
    return {
      changed: () => this.onViewsChanged?.(room),
      notice: (text) => this.onNotice?.(room, text),
      isConnected: (pid) => room.players.find((p) => p.id === pid)?.connected ?? false,
      anyConnected: () => room.players.some((p) => p.connected),
    };
  }

  // ---------- expiry, admin, shutdown ----------

  /** Delete rooms nobody touched for the TTL (rooms with someone connected stay). */
  sweepExpired(): number {
    let removed = 0;
    for (const room of this.list()) {
      const idleFor = this.now() - room.lastActive;
      if (idleFor > this.limits.ttlMs && !room.players.some((p) => p.connected)) {
        this.deleteRoom(room);
        removed++;
      }
    }
    return removed;
  }

  /** Admin tool: close a room right now. */
  kill(code: string, reason = 'This room was closed by the server admin.'): boolean {
    const room = this.rooms.get(code);
    if (!room) return false;
    this.onClosed?.(room, reason);
    this.deleteRoom(room);
    return true;
  }

  private deleteRoom(room: Room): void {
    room.game?.dispose();
    for (const p of room.players) this.clearSeatTimers(room.code, p.id);
    this.deps.clock.clearTimeout(this.hostTimers.get(room.code));
    this.hostTimers.delete(room.code);
    this.rooms.delete(room.code);
    try {
      this.deps.repository.deleteRoom(room.code);
    } catch (err) {
      console.error('Could not delete the room from storage:', err);
    }
  }

  /** Stop all timers (shutdown). Everything is already on disk: SQLite writes are synchronous. */
  dispose(): void {
    for (const room of this.rooms.values()) room.game?.dispose();
    for (const h of this.seatTimers.values()) this.deps.clock.clearTimeout(h);
    for (const h of this.hostTimers.values()) this.deps.clock.clearTimeout(h);
    this.seatTimers.clear();
    this.hostTimers.clear();
  }

  // ---------- boot ----------

  /**
   * Reload rooms from the repository: lobby rooms as they were, running games from their latest
   * snapshot plus the commands after it. Everybody starts disconnected and has a fresh seat hold.
   * Returns how many rooms were restored.
   */
  loadPersisted(): number {
    let restored = 0;
    for (const loaded of this.deps.repository.loadAll()) {
      const rec = loaded.record;
      try {
        const room: Room = {
          code: rec.code,
          hostId: rec.hostId,
          settings: settingsSchema.parse(rec.settings),
          password: rec.password,
          players: rec.players.map((p) => ({ ...p, connected: false })),
          started: rec.started,
          seed: rec.seed,
          rngSeed: rec.rngSeed,
          createdAt: rec.createdAt,
          lastActive: this.now(),
        };
        if (room.started) {
          room.game = restoreGame(
            loaded,
            this.deps,
            this.sessionHooks(room),
            repositoryJournal(this.deps.repository, room.code),
          );
        }
        this.rooms.set(room.code, room);
        for (const p of room.players) {
          this.seatTimers.set(
            seatKey(room.code, p.id),
            this.deps.clock.setTimeout(
              () => this.seatExpired(room.code, p.id),
              this.deps.seatHoldMs,
            ),
          );
        }
        restored++;
      } catch (err) {
        console.error(`Could not restore room ${rec.code}; leaving it on disk:`, err);
      }
    }
    return restored;
  }
}

function seatKey(code: string, playerId: string): string {
  return `${code}:${playerId}`;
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
