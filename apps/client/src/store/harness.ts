// Dev-only UI harness: open the client with `?harness=ui` (npm run dev -w apps/client) to see the
// whole game screen with a mock view and a fake server. Add `&players=8` for a full table,
// `&phase=roll|main|robber|setup` and `&over=1` for the game-over screen, `&discard=1` for the
// choose-your-discards dialog after a 7.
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
import { makeMockView } from '../dev/mockView';
import { setTransport } from './game';
import { pathCost } from '../ui/moves';
import { toastInfo } from './toasts';

export function harnessRequested(): boolean {
  if (!import.meta.env.DEV || typeof window === 'undefined') return false;
  return new URLSearchParams(window.location.search).get('harness') === 'ui';
}

const NAMES = ['Kim', 'Alex', 'Robin', 'Sam', 'Jo', 'Lee', 'Max', 'Ada'];

/**
 * A full archipelago view (stacks, ships, castles, enemy raiders, fog) for the ?harness=ui game
 * screen: add `&units=1` to the URL. Only referenced in dev builds, so it is tree-shaken out.
 */
function buildWarView(opts: { players: number; phase: TurnPhase; over: boolean }): PlayerView {
  const base = makeMockView({ radius: 8, war: true });
  const extra = Array.from({ length: Math.max(0, opts.players - base.players.length) }, (_, i) => ({
    id: `p${base.players.length + i + 1}`,
    name: NAMES[base.players.length + i] ?? `P${i}`,
    colour: PLAYER_COLOURS[base.players.length + i] ?? '#888',
    connected: true,
    idle: false,
    vp: 3,
    cardCount: 5,
    devCardCount: 0,
  }));
  const logLine = (id: number, kind: string, text: string, actor?: string) => ({
    id,
    rev: 7,
    kind,
    text,
    public: true,
    ...(actor ? { actor } : {}),
  });
  return {
    ...base,
    gameId: 'harness',
    settings: { ...base.settings, maxPlayers: opts.players },
    players: [...base.players, ...extra],
    turn: {
      activePlayer: base.me,
      phase: opts.phase,
      n: 4,
      timerEndsAt: Date.now() + 75_000,
      lastRoll: opts.phase === 'roll' ? undefined : { dice: [3, 4], total: 7 },
    },
    winner: opts.over ? 'p2' : undefined,
    hand: { wood: 6, brick: 4, wool: 5, grain: 4, ore: 5 },
    devCards: [],
    hiddenVp: 0,
    devDeckCount: 29,
    tradeOffer: { from: 'p2', give: { ore: 1 }, get: { wood: 1 }, id: 1 },
    log: [
      logLine(1, 'roll', 'Bo rolled 7.'),
      logLine(
        2,
        'battle',
        "Bo attacked Ada's 2 Infantry with 3 Infantry: the attackers win (9 against 6). Attackers lost 1 Infantry, defenders lost 2 Infantry.",
        'p2',
      ),
      logLine(
        3,
        'battle',
        "Ada attacked Cy's 1 Frigate with 2 Frigate: the defenders hold (7 against 9). Attackers lost 2 Frigate, defenders lost 0.",
        base.me,
      ),
      logLine(4, 'recruit', 'Ada recruited 1 Cavalry.', base.me),
    ],
  };
}

export function buildMockView(opts: {
  players: number;
  phase: TurnPhase;
  over: boolean;
  /** Use the archipelago scenario with armies and fleets instead of the tiny 5-hex map. */
  units?: boolean;
}): PlayerView {
  if (opts.units) return buildWarView(opts);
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
    devCardCount: 0,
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
    devCards: [],
    hiddenVp: 0,
    devDeckCount: 29,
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
  let view = buildMockView({
    players,
    phase,
    over: q.get('over') === '1',
    units: q.get('units') === '1',
  });
  if (q.get('discard') === '1') {
    view = {
      ...view,
      hand: { wood: 4, brick: 3, wool: 2, grain: 2, ore: 2 },
      devCards: [],
      hiddenVp: 0,
      devDeckCount: 29,
      turn: { ...view.turn, phase: 'robber', lastRoll: { dice: [3, 4], total: 7 } },
      pendingDiscards: { [view.me]: 6, p1: 4 },
    };
  }
  const room: RoomInfo = {
    code: 'HARNES',
    hostId: view.me,
    started: true,
    hasPassword: false,
    settings: view.settings,
    players: view.players.map((p) => ({ ...p, isHost: p.id === view.me })),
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
    if (command.type === 'robber:discard') {
      apply((v) => {
        const hand = { ...v.hand };
        for (const [r, n] of Object.entries(command.cards)) {
          hand[r as keyof typeof hand] = (hand[r as keyof typeof hand] ?? 0) - (n ?? 0);
        }
        const rest = { ...v.pendingDiscards };
        delete rest[v.me];
        return {
          ...v,
          rev: v.rev + 1,
          hand,
          ...(Object.keys(rest).length > 0
            ? { pendingDiscards: rest }
            : { pendingDiscards: undefined }),
        };
      });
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
    if (command.type === 'move') {
      apply((v) => {
        const stack = v.stacks[command.stackId];
        const dest = command.path[command.path.length - 1];
        if (!stack || !dest) return v;
        const cost = pathCost(v, stack, command.path);
        return {
          ...v,
          rev: v.rev + 1,
          stacks: {
            ...v.stacks,
            [stack.id]: { ...stack, vertex: dest, mpLeft: Math.max(0, (stack.mpLeft ?? 0) - cost) },
          },
        };
      });
      return { ok: true };
    }
    if (command.type === 'attack') {
      apply((v) => {
        const stack = v.stacks[command.stackId];
        if (!stack) return v;
        const id = v.log.length + 1;
        return {
          ...v,
          rev: v.rev + 1,
          stacks: { ...v.stacks, [stack.id]: { ...stack, mpLeft: 0 } },
          log: [
            ...v.log,
            {
              id,
              rev: v.rev + 1,
              kind: 'battle',
              actor: v.me,
              public: true,
              text: 'You attacked: the attackers win (11 against 7). Attackers lost 1 Infantry, defenders lost 2 Infantry.',
            },
          ],
        };
      });
      return { ok: true };
    }
    toastInfo(`Harness: ${command.type} sent`);
    return { ok: false, error: `Harness server says no to ${command.type}: not implemented here.` };
  });
}
