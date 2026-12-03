// Dev-only UI harness: open the client with `?harness=ui` (npm run dev -w apps/client) to see the
// whole game screen with a mock view and a fake server. Add `&players=8` for a full table,
// `&phase=roll|main|robber|setup` and `&over=1` for the game-over screen.
// Nothing here runs unless import.meta.env.DEV is true AND the URL asks for it.
import {
  PLAYER_COLOURS,
  hexCorners,
  edgesOfHex,
  type PlayerView,
  type RoomInfo,
  type TurnPhase,
  type Command,
  type Ack,
} from '@catan/shared';
import { setTransport } from './game';
import { toastInfo } from './toasts';

export function harnessRequested(): boolean {
  if (!import.meta.env.DEV || typeof window === 'undefined') return false;
  return new URLSearchParams(window.location.search).get('harness') === 'ui';
}

const NAMES = ['Kim', 'Alex', 'Robin', 'Sam', 'Jo', 'Lee', 'Max', 'Ada'];

export function buildMockView(opts: {
  players: number;
  phase: TurnPhase;
  over: boolean;
}): PlayerView {
  const hexes = [
    { q: 0, r: 0, terrain: 'wood' as const, number: 8 },
    { q: 1, r: 0, terrain: 'brick' as const, number: 5 },
    { q: 0, r: 1, terrain: 'grain' as const, number: 9 },
    { q: -1, r: 1, terrain: 'ore' as const, number: 6 },
    { q: 2, r: -1, terrain: 'sea' as const },
  ];
  const explored = Object.fromEntries(hexes.map((h) => [`${h.q},${h.r}`, { ...h, visible: true }]));
  const corners = hexCorners({ q: 0, r: 0 });
  const players = Array.from({ length: opts.players }, (_, i) => ({
    id: `p${i}`,
    name: NAMES[i] ?? `P${i}`,
    colour: PLAYER_COLOURS[i] ?? '#888',
    connected: i !== 2,
    idle: i === 3,
    vp: 2 + (i % 4),
    cardCount: 3 + i * 2,
  }));
  const setup = opts.phase === 'setup';
  return {
    rev: 1,
    gameId: 'harness',
    me: 'p0',
    settings: { maxPlayers: opts.players, vpTarget: 12, turnSeconds: 90, fog: true },
    players,
    turn: {
      activePlayer: 'p0',
      phase: opts.phase,
      n: 4,
      timerEndsAt: Date.now() + 75_000,
      lastRoll: opts.phase === 'roll' || setup ? undefined : { dice: [3, 4], total: 7 },
    },
    setup: setup ? { activePlayer: 'p0', sub: 'settlement' } : undefined,
    winner: opts.over ? 'p1' : undefined,
    hand: { wood: 3, brick: 2, wool: 1, grain: 2, ore: 0 },
    explored,
    robber: '0,0',
    structures: {
      [corners[0] as string]: { owner: 'p0', kind: 'settlement', port: false, castle: false },
      [corners[3] as string]: { owner: 'p1', kind: 'city', port: true, castle: false },
      [corners[5] as string]: { owner: 'p2', kind: 'settlement', port: false, castle: false },
    },
    roads: { [edgesOfHex('0,0')[0] as string]: { owner: 'p0' } },
    stacks: {},
    ghosts: {},
    beacons: {},
    tradeOffer: { from: 'p1', give: { ore: 1 }, get: { wood: 2 } },
    log: [
      { id: 1, rev: 1, kind: 'roll', text: 'Alex rolled 7.', public: true },
      { id: 2, rev: 1, kind: 'build', text: 'Kim built a road.', public: true },
      { id: 3, rev: 1, kind: 'chat', text: 'Alex: good luck everyone!', public: true },
    ],
  };
}

/** Starting state for the session store, or null when the harness is not requested. */
export function harnessSeed(): { room: RoomInfo; view: PlayerView } | null {
  if (!harnessRequested()) return null;
  const q = new URLSearchParams(window.location.search);
  const players = Math.min(8, Math.max(2, Number(q.get('players')) || 6));
  const phase = (q.get('phase') as TurnPhase | null) ?? 'main';
  const view = buildMockView({ players, phase, over: q.get('over') === '1' });
  const room: RoomInfo = {
    code: 'HARNES',
    hostId: 'p0',
    started: true,
    hasPassword: false,
    settings: view.settings,
    players: view.players.map((p) => ({ ...p, isHost: p.id === 'p0' })),
  };
  return { room, view };
}

/** Fake server: accepts roll and end turn, refuses everything else with a readable message. */
export function installHarnessTransport(apply: (patch: (v: PlayerView) => PlayerView) => void) {
  setTransport(async (command: Command): Promise<Ack> => {
    await new Promise((r) => setTimeout(r, 150));
    if (command.type === 'turn:roll') {
      apply((v) => ({
        ...v,
        rev: v.rev + 1,
        turn: { ...v.turn, phase: 'main', lastRoll: { dice: [2, 5], total: 7 } },
      }));
      return { ok: true };
    }
    if (command.type === 'turn:end') {
      apply((v) => ({
        ...v,
        rev: v.rev + 1,
        turn: { ...v.turn, phase: 'roll', lastRoll: undefined },
      }));
      return { ok: true };
    }
    if (command.type === 'chat') {
      apply((v) => ({
        ...v,
        rev: v.rev + 1,
        log: [
          ...v.log,
          {
            id: v.log.length + 1,
            rev: v.rev + 1,
            kind: 'chat',
            text: `Kim: ${command.text}`,
            public: true,
          },
        ],
      }));
      return { ok: true };
    }
    toastInfo(`Harness: ${command.type} sent`);
    return { ok: false, error: `Harness server says no to ${command.type}: not implemented here.` };
  });
}
