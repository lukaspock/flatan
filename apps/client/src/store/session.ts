// Who am I, which room am I in, and the latest view from the server.
import type { PlayerView, RoomInfo } from '@catan/shared';
import { create } from 'zustand';
import { setViewSource } from './game';
import { harnessSeed, installHarnessTransport } from './harness';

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
  /** True while the offline tutorial shows its own view; real server views are parked meanwhile. */
  offline: boolean;
  parked: PlayerView | null;
  setIdentity: (identity: Identity | null) => void;
  setRoom: (room: RoomInfo | null) => void;
  /** Ignores views older than the one we already have (Plan 4.3). */
  setView: (view: PlayerView) => void;
  reset: () => void;
  /** The tutorial takes over the view; the real one waits in `parked`. */
  enterOffline: (view: PlayerView) => void;
  /** Push a new tutorial view (no rev check: the tutorial owns it). */
  setOfflineView: (view: PlayerView) => void;
  leaveOffline: () => void;
}

const seed = harnessSeed(); // null unless the dev-only ?harness=ui URL is used

export const useSession = create<SessionState>((set, get) => ({
  identity: seed
    ? { code: 'HARNES', playerId: seed.view.me, token: 'harness-token' }
    : loadIdentity(),
  room: seed?.room ?? null,
  view: seed?.view ?? null,
  offline: false,
  parked: null,
  setIdentity: (identity) => {
    if (identity) localStorage.setItem(IDENTITY_KEY, JSON.stringify(identity));
    else localStorage.removeItem(IDENTITY_KEY);
    set({ identity });
  },
  setRoom: (room) => set({ room }),
  setView: (view) => {
    // during the tutorial a server view must not replace the tutorial board: park it
    if (get().offline) return set({ parked: view });
    const current = get().view;
    // A different game id means a new game: accept it even though its rev restarts low.
    if (!current || current.gameId !== view.gameId || view.rev >= current.rev) set({ view });
  },
  reset: () => {
    localStorage.removeItem(IDENTITY_KEY);
    set({ identity: null, room: null, view: null, parked: null });
  },
  enterOffline: (view) => set((s) => ({ offline: true, parked: s.view, view })),
  setOfflineView: (view) => set({ view }),
  leaveOffline: () => set((s) => ({ offline: false, view: s.parked, parked: null })),
}));

if (seed)
  installHarnessTransport((patch) =>
    useSession.setState((s) => (s.view ? { view: patch(s.view) } : s)),
  );

setViewSource(() => useSession.getState().view);

// Dev only: handy in the browser console and for the screenshot harness.
if (import.meta.env.DEV && typeof window !== 'undefined') {
  (window as unknown as { __session?: typeof useSession }).__session = useSession;
}
