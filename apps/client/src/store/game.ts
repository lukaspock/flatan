// In-game UI state: what is selected on the board, which build action waits for a click, which
// panels are open, and send(), the single door for game commands.
//
// The latest PlayerView lives in store/session.ts (it ignores out-of-order revs).
import type {
  Ack,
  Command,
  PlayerView,
  Selection,
  UnitCounts,
  UnitType,
  VertexId,
} from '@catan/shared';
import { create } from 'zustand';
import { t } from '../i18n';
import { buildCommand, type BuildKind } from '../ui/derive';
import { resolveStackClick, type StackMode } from '../ui/moves';
import { t as tt } from '../ui/text';
import { toastError, toastInfo } from './toasts';

/** How a command reaches the server. Replaced in tests and in the ?harness=ui mock. */
export type Transport = (command: Command) => Promise<Ack>;

async function socketTransport(command: Command): Promise<Ack> {
  // Imported lazily so that tests and the harness never open a real socket.
  const { sendCommand } = await import('../net/socket');
  return sendCommand(command);
}

let transport: Transport = socketTransport;

/**
 * Where select() reads the latest PlayerView from. store/session.ts registers itself here (the
 * session store imports the harness, which imports this file, so importing it back would loop).
 */
let currentView: () => PlayerView | null = () => null;
export const setViewSource = (source: () => PlayerView | null) => {
  currentView = source;
};
export const setTransport = (next: Transport | null) => {
  transport = next ?? socketTransport;
};

/** A build/recruit choice that waits for the player to click a spot on the map. */
export type Pending = { kind: BuildKind } | { kind: 'recruit'; unit: UnitType } | null;

export type Drawer = 'trade' | null;

interface GameUiState {
  selection: Selection;
  pending: Pending;
  drawer: Drawer;
  /** Turn number for which the "seven rolled" dialog was dismissed. */
  /** Number of commands waiting for an answer (used to disable buttons against double clicks). */
  inFlight: number;
  /** What a click does while one of my stacks is selected (keyboard M / A). null = anything legal. */
  mode: StackMode;
  /** Enemy vertex picked as attack target; a second click or Attack confirms it. */
  target: VertexId | null;
  /** Units picked in the split dialog; null = move the whole stack. */
  moveUnits: UnitCounts | null;
  /** The Recruit button was pressed: the next click on one of my buildings lists its units. */
  recruitMode: boolean;
  /** What the mouse is over (drives the path preview). */
  hover: Selection;

  /** Called by the board when the player clicks something. */
  select: (selection: Selection) => void;
  setPending: (pending: Pending) => void;
  setDrawer: (drawer: Drawer) => void;
  setMode: (mode: StackMode) => void;
  setRecruitMode: (on: boolean) => void;
  setTarget: (target: VertexId | null) => void;
  setMoveUnits: (units: UnitCounts | null) => void;
  setHover: (hover: Selection) => void;
  /** Esc: drop the selection, any waiting build action and open drawers. */
  cancel: () => void;
  /** Send a game command. Never rejects; a refusal is shown as a toast and returned as the ack. */
  send: (command: Command) => Promise<Ack>;
}

const SELECTION_FOR: Record<'road' | 'other', 'edge' | 'vertex'> = {
  road: 'edge',
  other: 'vertex',
};

function commandForPending(pending: NonNullable<Pending>, selection: NonNullable<Selection>) {
  if (pending.kind === 'recruit') {
    if (selection.kind !== 'vertex') return null;
    return { type: 'recruit', vertex: selection.id, unit: pending.unit, count: 1 } as Command;
  }
  const want = pending.kind === 'road' ? SELECTION_FOR.road : SELECTION_FOR.other;
  return selection.kind === want ? buildCommand(pending.kind, selection.id) : null;
}

export const useGame = create<GameUiState>((set, get) => ({
  selection: null,
  pending: null,
  drawer: null,
  inFlight: 0,
  mode: null,
  target: null,
  moveUnits: null,
  recruitMode: false,
  hover: null,

  select: (selection) => {
    const { pending } = get();
    if (pending && selection) {
      const command = commandForPending(pending, selection);
      if (command) {
        set({ selection, pending: null });
        void get().send(command);
        return;
      }
      toastInfo(tt('act.placing', { what: tt(pendingWhat(pending)) }));
    }
    const view = currentView();
    if (view && selection) {
      const { mode, target, moveUnits } = get();
      const intent = resolveStackClick(view, get().selection, selection, {
        mode,
        target,
        moveUnits,
      });
      if (intent.kind === 'command') {
        set({ target: null, moveUnits: null });
        void get().send(intent.command);
        return;
      }
      if (intent.kind === 'target') {
        set({ target: intent.vertex });
        return;
      }
      if (intent.kind === 'blocked') {
        toastInfo(intent.reason);
        return;
      }
    }
    const same = get().selection?.kind === selection?.kind && get().selection?.id === selection?.id;
    set(same ? { selection } : { selection, mode: null, target: null, moveUnits: null });
  },
  setMode: (mode) => set({ mode, target: null }),
  setRecruitMode: (recruitMode) => set({ recruitMode, selection: null, pending: null }),
  setTarget: (target) => set({ target }),
  setMoveUnits: (moveUnits) => set({ moveUnits }),
  setHover: (hover) => set({ hover }),
  setPending: (pending) => set({ pending, selection: pending ? null : get().selection }),
  setDrawer: (drawer) => set({ drawer }),
  /** Esc: step back one level (mode / target first), then drop everything. */
  cancel: () => {
    const { mode, target, recruitMode, selection } = get();
    if (mode || target) set({ mode: null, target: null, moveUnits: null });
    else if (recruitMode) set(selection ? { selection: null } : { recruitMode: false });
    else set({ selection: null, pending: null, drawer: null, moveUnits: null });
  },

  send: async (command) => {
    set((s) => ({ inFlight: s.inFlight + 1 }));
    let ack: Ack;
    try {
      ack = await transport(command);
    } catch {
      ack = { ok: false, error: t('net.timeout') };
    }
    set((s) => ({ inFlight: Math.max(0, s.inFlight - 1) }));
    // The socket layer already toasts refusals; toasts with the same text are merged, so showing
    // it here as well costs nothing and guarantees that no failed ack is ever silent.
    if (!ack.ok) toastError(ack.error);
    return ack;
  },
}));

export function pendingWhat(pending: NonNullable<Pending>) {
  return `menu.what.${pending.kind}` as const;
}

/** Convenience for non-React code and tests. */
export const sendGameCommand = (command: Command) => useGame.getState().send(command);

// Dev only: lets the harness (and a human in the console) drive the UI state.
if (import.meta.env.DEV && typeof window !== 'undefined') {
  (window as unknown as { __game?: typeof useGame }).__game = useGame;
}
