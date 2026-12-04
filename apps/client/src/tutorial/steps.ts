// The tutorial script: pure data. One entry per step; the texts live in text.ts under the keys
// `tut.<id>.title` and `tut.<id>.body`. The order follows the rules a new player has to learn.
//
// A 'do' step lists the commands the player must send (`expect`). The offline session only lets
// exactly those through, so every step teaches by doing. Card shortfalls are topped up in
// `prepare`, so nobody has to wait for dice luck. Dice are rigged where the lesson needs them.
import {
  applyCommand,
  balance,
  bagAdd,
  bagGet,
  bagTotal,
  legalActions,
  type Bag,
  type Command,
  type GameState,
  type LegalAction,
  type PlayerView,
  type Stack,
  type UnitType,
} from '@catan/shared';
import { seedForRoll } from '@catan/shared/testing';
import { describeBag } from '../ui/derive';
import { addOutpost, ME } from './world';
import type { Expected, Refusal, Step, StepContext } from './types';

// ---------- helpers ----------

const myStack = (state: GameState, unit: UnitType): Stack | undefined =>
  Object.values(state.stacks).find((s) => s.owner === ME && (s.units[unit] ?? 0) > 0);

const mustStack = (state: GameState, unit: UnitType): Stack => {
  const stack = myStack(state, unit);
  if (!stack) throw new Error(`tutorial: no ${unit} stack`);
  return stack;
};

/** Give the player whatever is missing from `need` (the "teacher tops up your hand" rule). */
export function topUp(state: GameState, need: Bag): GameState {
  return {
    ...state,
    players: state.players.map((p) => {
      if (p.id !== ME) return p;
      const missing: Bag = {};
      for (const [res, n] of Object.entries(need) as Array<[keyof Bag, number]>) {
        const lack = n - bagGet(p.hand, res);
        if (lack > 0) missing[res] = lack;
      }
      return { ...p, hand: bagAdd(p.hand, missing) };
    }),
  };
}

const sum = (...bags: Bag[]): Bag => bags.reduce((a, b) => bagAdd(a, b), {});
const times = (bag: Bag, n: number): Bag =>
  Object.fromEntries(Object.entries(bag).map(([r, c]) => [r, (c ?? 0) * n]));
const cost = balance.costs;

/** The move command a click on `dest` would send for this stack (so Skip and tests match the UI). */
function moveCommand(view: PlayerView, stackId: string, dest: string): Command {
  const found = legalActions(view, { kind: 'stack', id: stackId }).find(
    (a: LegalAction) =>
      a.command.type === 'move' &&
      !a.command.split &&
      a.command.path[a.command.path.length - 1] === dest,
  );
  return found?.command ?? { type: 'move', stackId, path: [dest] };
}

const rollRig = (total: number) => (_: GameState, command: Command) =>
  command.type === 'turn:roll' ? seedForRoll(total) : undefined;

/** First rng state (from a fixed list of seeds) under which `command` has the wanted outcome. */
function rigOutcome(
  state: GameState,
  command: Command,
  wanted: (after: GameState) => boolean,
): number | undefined {
  for (let seed = 1; seed < 4000; seed++) {
    const result = applyCommand({ ...state, rngState: seed }, ME, command, { now: 0 });
    if (result.ok && wanted(result.state)) return seed;
  }
  return undefined;
}

const total = (bag: Bag | undefined) => bagTotal(bag ?? {});

const refuse = (reason: string, params?: Refusal['params']): Refusal => ({ reason, params });
const bank = (give: number): Expected => ({
  command: { type: 'trade:bank', give: { wool: give }, get: { ore: 1 } },
  accept: (c) =>
    c.type !== 'trade:bank'
      ? refuse('tut.reason.notNow')
      : total(c.give) === give
        ? undefined
        : refuse('tut.reason.bankRatio', { n: give }),
});

const end: Expected = { command: { type: 'turn:end' } };
const roll: Expected = { command: { type: 'turn:roll' } };

// ---------- the steps ----------

export const STEPS: readonly Step[] = [
  // 1. goal and the board
  {
    id: 'goal',
    kind: 'explain',
    anchor: ['[data-testid="my-vp"]'],
    params: () => ({ vp: balance.victoryPointsTarget }),
  },
  {
    id: 'board',
    kind: 'explain',
    anchor: ['.game-board'],
    focus: ({ layout }) => layout.centre,
  },

  // 2. setup: beacon settlement, road, second settlement
  {
    id: 'setupBeacon',
    kind: 'do',
    anchor: ['.topbar'],
    focus: ({ layout }) => layout.beacon,
    expect: ({ layout }) => [{ command: { type: 'setup:place', vertex: layout.beacon } }],
    hints: ({ layout }) => ({ vertices: [layout.beacon], focusVertex: layout.beacon }),
  },
  {
    id: 'setupBeaconRoad',
    kind: 'do',
    focus: ({ layout }) => layout.beacon,
    expect: ({ layout }) => [{ command: { type: 'setup:place', edge: layout.beaconRoad } }],
    hints: ({ layout }) => ({ edges: [layout.beaconRoad] }),
  },
  {
    id: 'setupSecond',
    kind: 'do',
    focus: ({ layout }) => layout.second,
    expect: ({ layout }) => [{ command: { type: 'setup:place', vertex: layout.second } }],
    hints: ({ layout }) => ({ vertices: [layout.second], focusVertex: layout.second }),
  },
  {
    id: 'setupSecondRoad',
    kind: 'do',
    focus: ({ layout }) => layout.second,
    expect: ({ layout }) => [{ command: { type: 'setup:place', edge: layout.secondRoad } }],
    hints: ({ layout }) => ({ edges: [layout.secondRoad] }),
  },

  // 3. fog of war
  {
    id: 'fog',
    kind: 'explain',
    anchor: ['.game-board'],
    focus: ({ layout }) => layout.botBeacon,
    prepare: addOutpost,
  },

  // 4. dice and production
  {
    id: 'roll',
    kind: 'do',
    anchor: ['.dice-roll'],
    focus: ({ layout }) => layout.beacon,
    expect: () => [roll],
    rig: rollRig(8),
  },
  { id: 'production', kind: 'explain', anchor: ['.handbar'] },

  // 5. building: road, settlement (distance rule), city
  {
    id: 'road',
    kind: 'do',
    anchor: ['.build-menu', '.actionbar'],
    focus: ({ layout }) => layout.newRoad,
    prepare: (s) => topUp(s, sum(cost.road, cost.settlement)),
    expect: ({ layout }) => [{ command: { type: 'build:road', edge: layout.newRoad } }],
    hints: ({ layout }) => ({ edges: [layout.newRoad] }),
    params: () => ({ cost: describeBag(cost.road) }),
  },
  {
    id: 'settlement',
    kind: 'do',
    anchor: ['.build-menu', '.actionbar'],
    focus: ({ layout }) => layout.newSettlement,
    expect: ({ layout }) => [
      { command: { type: 'build:settlement', vertex: layout.newSettlement } },
    ],
    hints: ({ layout }) => ({
      vertices: [layout.newSettlement],
      focusVertex: layout.newSettlement,
    }),
    params: () => ({ cost: describeBag(cost.settlement) }),
  },
  // 6. hand and trading
  {
    id: 'hand',
    kind: 'explain',
    anchor: ['.handbar'],
    params: () => ({ limit: balance.discardThreshold }),
  },
  {
    id: 'bank',
    kind: 'do',
    anchor: ['.drawer', '.trade-open'],
    prepare: (s) => topUp(s, { wool: 4 }),
    expect: () => [bank(balance.bankRatio)],
    params: () => ({ ratio: balance.bankRatio }),
  },
  {
    id: 'tradeOffer',
    kind: 'do',
    anchor: ['.drawer', '.trade-open'],
    prepare: (s) => topUp(s, { wool: 1 }),
    expect: () => [{ command: { type: 'trade:offer', give: { wool: 1 }, get: { ore: 1 } } }],
    doneAfter: (command) => command.type === 'trade:accept',
  },
  {
    id: 'endTurn',
    kind: 'do',
    anchor: ['.turn-buttons'],
    expect: () => [end],
  },

  // 7. the robber and a 7
  {
    id: 'seven',
    kind: 'do',
    anchor: ['.turn-buttons'],
    expect: () => [roll],
    rig: rollRig(7),
    params: () => ({ limit: balance.discardThreshold }),
  },
  {
    id: 'robber',
    kind: 'do',
    anchor: ['.actionbar'],
    focus: ({ layout }) => layout.robberHex,
    expect: ({ layout }) => [{ command: { type: 'robber:move', hex: layout.robberHex } }],
    hints: ({ layout }) => ({ hexes: [layout.robberHex] }),
  },

  // 8. city (keeps the port), harbour trade, first ship
  {
    id: 'archetypes',
    kind: 'explain',
    anchor: ['.structure-panel', '.actionbar'],
    focus: ({ layout }) => layout.beacon,
  },
  {
    id: 'city',
    kind: 'do',
    anchor: ['.structure-panel', '.actionbar'],
    focus: ({ layout }) => layout.beacon,
    prepare: (s) => topUp(s, cost.village),
    expect: ({ layout }) => [
      { command: { type: 'upgrade:village', vertex: layout.beacon, archetype: 'port' } },
    ],
    hints: ({ layout }) => ({ vertices: [layout.beacon] }),
    params: () => ({ cost: describeBag(cost.village) }),
  },

  {
    id: 'port',
    kind: 'do',
    anchor: ['.structure-panel', '.actionbar'],
    focus: ({ layout }) => layout.beacon,
    prepare: (s) => topUp(s, cost.city),
    expect: ({ layout }) => [{ command: { type: 'upgrade:city', vertex: layout.beacon } }],
    hints: ({ layout }) => ({ vertices: [layout.beacon] }),
    params: () => ({ cost: describeBag(cost.city) }),
  },
  {
    id: 'harbor',
    kind: 'do',
    anchor: ['.drawer', '.trade-open'],
    prepare: (s) => topUp(s, { wool: 3 }),
    expect: () => [bank(balance.portRatio)],
    params: () => ({ ratio: balance.portRatio }),
  },
  {
    id: 'ship',
    kind: 'do',
    anchor: ['.structure-panel', '.actionbar'],
    focus: ({ layout }) => layout.beacon,
    prepare: (s) => topUp(s, cost.transport),
    expect: ({ layout }) => [
      { command: { type: 'recruit', vertex: layout.beacon, unit: 'transport', count: 1 } },
    ],
    hints: ({ layout }) => ({ vertices: [layout.beacon] }),
    params: () => ({ cost: describeBag(cost.transport) }),
  },

  // 9. land units, scouts, caps, army
  {
    id: 'recruit',
    kind: 'do',
    anchor: ['.structure-panel', '.actionbar'],
    focus: ({ layout }) => layout.newSettlement,
    prepare: (s) => topUp(s, sum(times(cost.infantry, 3), cost.scout)),
    expect: ({ layout }) => [
      {
        command: { type: 'recruit', vertex: layout.newSettlement, unit: 'infantry', count: 3 },
        accept: (c) =>
          c.type !== 'recruit' || c.vertex !== layout.newSettlement || c.unit !== 'infantry'
            ? refuse('tut.reason.notNow')
            : c.count === 3
              ? undefined
              : refuse('tut.reason.count', { n: 3 }),
      },
    ],
    hints: ({ layout }) => ({ vertices: [layout.newSettlement] }),
    params: () => ({ cost: describeBag(cost.infantry) }),
  },
  {
    id: 'scout',
    kind: 'do',
    anchor: ['.structure-panel', '.actionbar'],
    focus: ({ layout }) => layout.second,
    expect: ({ layout }) => [
      {
        command: { type: 'recruit', vertex: layout.second, unit: 'scout', count: 1 },
        accept: (c) =>
          c.type === 'recruit' && c.unit === 'scout' ? undefined : refuse('tut.reason.notNow'),
      },
    ],
    hints: ({ layout }) => ({ vertices: [layout.second] }),
    params: () => ({ cost: describeBag(cost.scout) }),
  },
  {
    id: 'caps',
    kind: 'explain',
    anchor: ['.structure-panel', '.actionbar'],
    focus: ({ layout }) => layout.beacon,
    params: () => ({
      settlement: balance.structures.settlement.supply,
      city: balance.structures.city.supply,
      fleet: balance.archetypes.port.fleetCap.city,
    }),
  },
  {
    id: 'army',
    kind: 'explain',
    anchor: ['.scoreboard'],
    params: () => ({
      supply: balance.combat.largestArmy.minSupply,
      vp: balance.combat.largestArmy.vp,
      value: balance.combat.masterOfTheSeas.minValue,
    }),
  },

  // 10. a new turn, then exploring and moving
  {
    id: 'nextTurn',
    kind: 'do',
    anchor: ['.turn-buttons'],
    expect: () => [end, roll],
    rig: rollRig(9),
  },
  {
    id: 'explore',
    kind: 'do',
    anchor: ['.actionbar'],
    focus: ({ layout }) => layout.exploreTo,
    expect: ({ state, view, layout }) => [
      { command: moveCommand(view, mustStack(state, 'scoutShip').id, layout.exploreTo) },
    ],
    hints: ({ state, layout }) => ({
      stacks: [mustStack(state, 'scoutShip').id],
      focusVertex: layout.exploreTo,
    }),
  },
  {
    id: 'move',
    kind: 'do',
    anchor: ['.actionbar'],
    focus: ({ layout }) => layout.newSettlement,
    expect: ({ state, view, layout }) => [
      { command: moveCommand(view, mustStack(state, 'infantry').id, layout.beacon) },
    ],
    hints: ({ state, layout }) => ({
      stacks: [mustStack(state, 'infantry').id],
      focusVertex: layout.beacon,
    }),
  },

  // 11. loading, sailing, landing, colonising
  {
    id: 'load',
    kind: 'do',
    anchor: ['.actionbar'],
    focus: ({ layout }) => layout.beacon,
    expect: ({ state }) => [
      {
        command: {
          type: 'load',
          stackId: mustStack(state, 'infantry').id,
          shipId: mustStack(state, 'transport').id,
        },
      },
    ],
    hints: ({ state }) => ({ stacks: [mustStack(state, 'infantry').id] }),
  },
  {
    id: 'sail',
    kind: 'do',
    anchor: ['.actionbar'],
    focus: ({ layout }) => layout.colony,
    expect: ({ state, view, layout }) => [
      { command: moveCommand(view, mustStack(state, 'transport').id, layout.colony) },
    ],
    hints: ({ state, layout }) => ({
      stacks: [mustStack(state, 'transport').id],
      focusVertex: layout.colony,
    }),
  },
  {
    id: 'unload',
    kind: 'do',
    anchor: ['.actionbar'],
    focus: ({ layout }) => layout.landing,
    expect: ({ state, layout }) => [
      {
        command: {
          type: 'unload',
          shipId: mustStack(state, 'transport').id,
          vertex: layout.landing,
        },
      },
    ],
    hints: ({ state, layout }) => ({
      stacks: [mustStack(state, 'transport').id],
      focusVertex: layout.landing,
    }),
  },
  {
    id: 'colonize',
    kind: 'do',
    anchor: ['.actionbar'],
    focus: ({ layout }) => layout.colony,
    prepare: (s) => topUp(s, cost.settlement),
    expect: ({ state }) => [
      { command: { type: 'colonize', transportId: mustStack(state, 'transport').id } },
    ],
    hints: ({ state }) => ({ stacks: [mustStack(state, 'transport').id] }),
    params: () => ({ cost: describeBag(cost.settlement) }),
  },

  // 12. combat
  {
    id: 'turnAfterLanding',
    kind: 'do',
    anchor: ['.turn-buttons'],
    expect: () => [end, roll],
    rig: rollRig(11),
  },
  {
    id: 'forecast',
    kind: 'do',
    anchor: ['.actionbar'],
    focus: ({ layout }) => layout.outpost,
    hints: ({ state, layout }) => ({
      stacks: [mustStack(state, 'infantry').id],
      attackVertices: [layout.outpost],
    }),
    uiDone: (ui, { layout }) => ui.target === layout.outpost,
  },
  {
    id: 'attack',
    kind: 'do',
    anchor: ['.actionbar'],
    focus: ({ layout }) => layout.outpost,
    expect: ({ state, layout }) => [
      {
        command: {
          type: 'attack',
          stackId: mustStack(state, 'infantry').id,
          targetVertex: layout.outpost,
        },
      },
    ],
    hints: ({ state, layout }) => ({
      stacks: [mustStack(state, 'infantry').id],
      attackVertices: [layout.outpost],
      focusVertex: layout.outpost,
    }),
    rig: (state, command) =>
      command.type === 'attack'
        ? rigOutcome(
            state,
            command,
            (after) => after.structures[command.targetVertex]?.owner === ME,
          )
        : undefined,
  },
  {
    id: 'turnAfterConquest',
    kind: 'do',
    anchor: ['.turn-buttons'],
    expect: () => [end, roll],
    rig: rollRig(6),
  },
  {
    id: 'pillage',
    kind: 'do',
    anchor: ['.actionbar'],
    focus: ({ layout }) => layout.outpost,
    expect: ({ state, layout }) => [
      {
        command: {
          type: 'pillage',
          stackId: mustStack(state, 'infantry').id,
          edge: layout.outpostRoad2,
        },
      },
    ],
    hints: ({ state, layout }) => ({
      stacks: [mustStack(state, 'infantry').id],
      pillageEdges: [layout.outpostRoad2],
    }),
    params: () => ({ threshold: balance.combat.pillageThreshold }),
    rig: (state, command) =>
      command.type === 'pillage'
        ? rigOutcome(state, command, (after) => after.roads[command.edge]?.owner === ME)
        : undefined,
  },
  { id: 'siege', kind: 'explain', anchor: ['.actionbar'], params: siegeParams },
  { id: 'naval', kind: 'explain', anchor: ['.game-board'] },
  {
    id: 'win',
    kind: 'explain',
    anchor: ['.scoreboard'],
    params: () => ({ vp: balance.victoryPointsTarget }),
  },
];

function siegeParams() {
  return {
    defense: balance.archetypes.fortress.defense.city,
    mult: balance.units.siege.structureMult ?? 4,
  };
}

export const STEP_COUNT = STEPS.length;

/** Everything the headless test and the Skip button need: the commands of a step, right now. */
export function commandsOf(step: Step, ctx: StepContext): Command[] {
  return (step.expect?.(ctx) ?? []).map((e) => e.command);
}
