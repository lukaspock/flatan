// Who am I, which room am I in, and the latest view from the server.
import type { PlayerView, RoomInfo } from '@catan/shared';
import { create } from 'zustand';

export interface Identity {
  code: string;
  playerId: string;
  token: string;
}

const IDENTITY_KEY = 'catan.identity';
const NAME_KEY = 'catan.name';

function readJson<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export const loadIdentity = () => readJson<Identity>(IDENTITY_KEY);
export const loadName = () => localStorage.getItem(NAME_KEY) ?? '';
export const saveName = (name: string) => localStorage.setItem(NAME_KEY, name);

interface SessionState {
  identity: Identity | null;
  room: RoomInfo | null;
  view: PlayerView | null;
  setIdentity: (identity: Identity | null) => void;
  setRoom: (room: RoomInfo | null) => void;
  /** Ignores views older than the one we already have (Plan 4.3). */
  setView: (view: PlayerView) => void;
  reset: () => void;
}

export const useSession = create<SessionState>((set, get) => ({
  identity: loadIdentity(),
  room: null,
  view: null,
  setIdentity: (identity) => {
    if (identity) localStorage.setItem(IDENTITY_KEY, JSON.stringify(identity));
    else localStorage.removeItem(IDENTITY_KEY);
    set({ identity });
  },
  setRoom: (room) => set({ room }),
  setView: (view) => {
    const current = get().view;
    if (!current || view.rev >= current.rev) set({ view });
  },
  reset: () => {
    localStorage.removeItem(IDENTITY_KEY);
    set({ identity: null, room: null, view: null });
  },
}));
