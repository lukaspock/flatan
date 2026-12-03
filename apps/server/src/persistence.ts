// Persistence (Plan section 11): SQLite tables rooms, commands (room, seq, json) and
// snapshots (room, rev, json). The game is a journal of entries (applied commands plus the few
// server-side actions such as timer re-arming), so a game is rebuilt as snapshot + replay.
import type { Command, GameState } from '@catan/shared';
import Database from 'better-sqlite3';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

// ---------- data written to the repository ----------

export interface PersistedPlayer {
  id: string;
  name: string;
  colour: string;
  /** Secret reconnect token. Stored server-side only. */
  token: string;
}

/** Room header: everything about a room except the game itself. */
export interface RoomRecord {
  code: string;
  hostId: string;
  /** Plain JSON of the lobby settings. */
  settings: Record<string, unknown>;
  password?: string;
  players: PersistedPlayer[];
  started: boolean;
  /** Public map seed. */
  seed?: number;
  /** Secret PRNG seed for dice and combat; independent of `seed`. */
  rngSeed?: number;
  createdAt: number;
}

/** One replayable step of a game. `at` is the server time the step happened. */
export type JournalEntry =
  | { k: 'cmd'; pid: string; cmd: Command; at: number; auto?: true }
  /** A player let the turn timer run out (counts towards going idle). */
  | { k: 'timeout'; pid: string; at: number }
  /** Seat released (or reclaimed): flips the idle flag. */
  | { k: 'idle'; pid: string; idle: boolean; at: number }
  /** Start the turn timer afresh (after a server restart). */
  | { k: 'timer'; at: number };

export interface SnapshotData {
  /** Sequence number of the last journal entry included in `state`. */
  seq: number;
  rev: number;
  state: GameState;
  /** Consecutive turn timeouts per player. */
  timeouts: Record<string, number>;
}

export interface LoadedRoom {
  record: RoomRecord;
  /** Latest snapshot (the first one is written when the game starts). */
  snapshot?: SnapshotData;
  /** Entries after the snapshot, in order. */
  journal: Array<{ seq: number; entry: JournalEntry }>;
}

export interface Repository {
  saveRoom(record: RoomRecord): void;
  deleteRoom(code: string): void;
  appendEntry(code: string, seq: number, entry: JournalEntry): void;
  saveSnapshot(code: string, snapshot: SnapshotData): void;
  loadAll(): LoadedRoom[];
  close(): void;
}

// ---------- in-memory (tests, and the default when no DATA_DIR is used) ----------

const clone = <T>(v: T): T => (v === undefined ? v : (JSON.parse(JSON.stringify(v)) as T));

export class MemoryRepository implements Repository {
  private readonly rooms = new Map<string, RoomRecord>();
  private readonly entries = new Map<string, Array<{ seq: number; entry: JournalEntry }>>();
  private readonly snapshots = new Map<string, SnapshotData>();

  saveRoom(record: RoomRecord): void {
    this.rooms.set(record.code, clone(record));
  }

  deleteRoom(code: string): void {
    this.rooms.delete(code);
    this.entries.delete(code);
    this.snapshots.delete(code);
  }

  appendEntry(code: string, seq: number, entry: JournalEntry): void {
    const list = this.entries.get(code) ?? [];
    list.push({ seq, entry: clone(entry) });
    this.entries.set(code, list);
  }

  saveSnapshot(code: string, snapshot: SnapshotData): void {
    this.snapshots.set(code, clone(snapshot));
  }

  loadAll(): LoadedRoom[] {
    return [...this.rooms.values()].map((record) => {
      const snapshot = this.snapshots.get(record.code);
      const after = (this.entries.get(record.code) ?? []).filter(
        (e) => e.seq > (snapshot?.seq ?? 0),
      );
      return { record: clone(record), snapshot: clone(snapshot), journal: clone(after) };
    });
  }

  close(): void {}
}

// ---------- SQLite ----------

const SCHEMA = `
CREATE TABLE IF NOT EXISTS rooms (
  code TEXT PRIMARY KEY,
  json TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS commands (
  room TEXT NOT NULL,
  seq INTEGER NOT NULL,
  json TEXT NOT NULL,
  PRIMARY KEY (room, seq)
);
CREATE TABLE IF NOT EXISTS snapshots (
  room TEXT NOT NULL,
  rev INTEGER NOT NULL,
  json TEXT NOT NULL,
  PRIMARY KEY (room, rev)
);
`;

/** How many old snapshots to keep per room (the newest is what boot uses). */
const KEEP_SNAPSHOTS = 2;

export class SqliteRepository implements Repository {
  private readonly db: Database.Database;

  /** `file` is a path, or ':memory:'. Missing folders are created. */
  constructor(file: string) {
    if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
    this.db = new Database(file);
    this.db.pragma('journal_mode = WAL');
    this.db.pragma('synchronous = NORMAL');
    this.db.exec(SCHEMA);
  }

  saveRoom(record: RoomRecord): void {
    this.db
      .prepare(
        `INSERT INTO rooms (code, json, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(code) DO UPDATE SET json = excluded.json, updated_at = excluded.updated_at`,
      )
      .run(record.code, JSON.stringify(record), Date.now());
  }

  deleteRoom(code: string): void {
    const remove = this.db.transaction(() => {
      this.db.prepare('DELETE FROM commands WHERE room = ?').run(code);
      this.db.prepare('DELETE FROM snapshots WHERE room = ?').run(code);
      this.db.prepare('DELETE FROM rooms WHERE code = ?').run(code);
    });
    remove();
  }

  appendEntry(code: string, seq: number, entry: JournalEntry): void {
    this.db
      .prepare('INSERT OR REPLACE INTO commands (room, seq, json) VALUES (?, ?, ?)')
      .run(code, seq, JSON.stringify(entry));
  }

  saveSnapshot(code: string, snapshot: SnapshotData): void {
    const save = this.db.transaction(() => {
      this.db
        .prepare('INSERT OR REPLACE INTO snapshots (room, rev, json) VALUES (?, ?, ?)')
        .run(code, snapshot.rev, JSON.stringify(snapshot));
      this.db
        .prepare(
          `DELETE FROM snapshots WHERE room = ? AND rev NOT IN
             (SELECT rev FROM snapshots WHERE room = ? ORDER BY rev DESC LIMIT ?)`,
        )
        .run(code, code, KEEP_SNAPSHOTS);
    });
    save();
  }

  loadAll(): LoadedRoom[] {
    const rows = this.db.prepare('SELECT json FROM rooms ORDER BY updated_at').all() as Array<{
      json: string;
    }>;
    return rows.map((row) => {
      const record = JSON.parse(row.json) as RoomRecord;
      const snap = this.db
        .prepare('SELECT json FROM snapshots WHERE room = ? ORDER BY rev DESC LIMIT 1')
        .get(record.code) as { json: string } | undefined;
      const snapshot = snap ? (JSON.parse(snap.json) as SnapshotData) : undefined;
      const entries = this.db
        .prepare('SELECT seq, json FROM commands WHERE room = ? AND seq > ? ORDER BY seq')
        .all(record.code, snapshot?.seq ?? 0) as Array<{ seq: number; json: string }>;
      return {
        record,
        snapshot,
        journal: entries.map((e) => ({ seq: e.seq, entry: JSON.parse(e.json) as JournalEntry })),
      };
    });
  }

  close(): void {
    if (this.db.open) this.db.close();
  }
}
