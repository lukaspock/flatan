// Glue between the offline TutorialSession and the app: while the tutorial runs, the Game screen
// reads the tutorial's view from the session store and sends its commands to the session
// instead of the server. This file owns that swap and mirrors the session for the coach UI.
import { useGame, setTransport } from '../store/game';
import { useSession } from '../store/session';
import { loadName } from '../store/session';
import { create } from 'zustand';
import type { BoardHints } from '../board';
import { tt } from './text';
import { writeFlag } from './flag';
import { TutorialSession } from './session';
import { STEPS } from './steps';
import type { Step, StepContext } from './types';

export interface TutorialStore {
  active: boolean;
  /** 0-based index of the current step; equals stepCount when the tutorial is finished. */
  index: number;
  stepCount: number;
  stepId: string;
  kind: 'explain' | 'do';
  complete: boolean;
  /** The Bot is moving: the player waits. */
  botBusy: boolean;
  /** Placeholders for the step text (numbers from the balance config). */
  params: Record<string, string | number>;
  anchor: string[];
  hints: BoardHints | null;
  /** Camera request: a new `n` means "centre on `id` now". */
  focus: { id: string; n: number } | null;
  confirmExit: boolean;
  start: () => void;
  restart: () => void;
  exit: () => void;
  next: () => void;
  back: () => void;
  skip: () => void;
  askExit: (on: boolean) => void;
}

let session: TutorialSession | null = null;
let stopSession: (() => void) | null = null;
let stopUi: (() => void) | null = null;
let focusCount = 0;
const TRADE_STEPS = new Set(['bank', 'tradeOffer', 'harbor']);
let lastIndex = -1;

const INACTIVE = {
  active: false,
  index: 0,
  stepCount: STEPS.length,
  stepId: '',
  kind: 'explain' as const,
  complete: false,
  botBusy: false,
  params: {},
  anchor: [] as string[],
  hints: null,
  focus: null,
  confirmExit: false,
};

/** Hints look up units of the step's world; in the instant a command just used them up there is nothing to show. */
function safeHints(step: Step | undefined, ctx: StepContext): BoardHints | null {
  try {
    return step?.hints?.(ctx) ?? null;
  } catch {
    return null;
  }
}

export const useTutorial = create<TutorialStore>((set, get) => {
  /** Copy what the coach needs from the session into the store, and the view into the app. */
  const mirror = () => {
    if (!session) return;
    const step = session.step;
    const ctx = session.context;
    useSession.getState().setOfflineView(session.view);
    const index = session.cursor.index;
    let focus = get().focus;
    if (index !== lastIndex) {
      lastIndex = index;
      const id = step?.focus?.(ctx);
      if (id) focus = { id, n: ++focusCount };
      // the trade window belongs to the trade steps only; the attack keeps the forecast target
      if (!TRADE_STEPS.has(step?.id ?? '')) useGame.getState().setDrawer(null);
      if (step?.id !== 'attack') {
        useGame.setState({
          selection: null,
          pending: null,
          mode: null,
          target: null,
          moveUnits: null,
        });
      }
    }
    set({
      index,
      complete: session.complete,
      stepId: step?.id ?? '',
      kind: step?.kind ?? 'explain',
      botBusy: session.botBusy,
      params: step?.params?.() ?? {},
      anchor: step?.anchor ?? [],
      hints: safeHints(step, ctx),
      focus,
    });
  };

  const begin = () => {
    session = new TutorialSession({
      names: { me: loadName().trim() || tt('tut.name.me'), bot: tt('tut.name.bot') },
    });
    lastIndex = -1;
    stopSession = session.subscribe(mirror);
    const reportUi = () => {
      const g = useGame.getState();
      session?.reportUi({ target: g.target, selection: g.selection });
    };
    stopUi = useGame.subscribe(reportUi);
    useGame.setState({ selection: null, pending: null, drawer: null, sevenDismissedAt: null });
    setTransport(async (command) => session?.send(command) ?? { ok: false, error: '' });
    useSession.getState().enterOffline(session.view);
    set({ ...INACTIVE, active: true });
    mirror();
  };

  const teardown = () => {
    stopSession?.();
    stopUi?.();
    session?.dispose();
    session = null;
    stopSession = null;
    stopUi = null;
    setTransport(null);
    useGame.setState({ selection: null, pending: null, drawer: null, sevenDismissedAt: null });
    useSession.getState().leaveOffline();
    set(INACTIVE);
  };

  return {
    ...INACTIVE,
    start: () => {
      if (!get().active) begin();
    },
    restart: () => {
      teardown();
      begin();
    },
    exit: () => {
      if (get().complete) writeFlag('done');
      teardown();
    },
    next: () => session?.next(),
    back: () => session?.back(),
    skip: () => void session?.skip(),
    askExit: (confirmExit) => set({ confirmExit }),
  };
});

// finishing the tutorial remembers it, even if the player then closes the tab on the recap
useTutorial.subscribe((s, prev) => {
  if (s.complete && !prev.complete) writeFlag('done');
});

/** Test hook: the live session. */
export const currentSession = () => session;
