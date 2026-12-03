import { describe, expect, it } from 'vitest';
import { edgeId, parseHexId, vertexId } from '../coords';
import {
  applyErr,
  applyOk,
  makeSmallGame,
  smallGameLayout,
  withHand,
  withRoad,
  withStructure,
} from '../testing/fixtures';
import { balance } from '../config';
import { freeBerths } from './boardQueries';
import type { GameState } from '../types';

const [A, B] = smallGameLayout(2) as [
  ReturnType<typeof smallGameLayout>[number],
  ReturnType<typeof smallGameLayout>[number],
];
const centre = parseHexId(A.centre);
const ring = A.ring.map(parseHexId);
const r = (k: number) => ring[k] as { q: number; r: number };

// Island 0 geometry: A.settlementA - roadA - innerA(c,r0,r1); from innerA the road (c|r0) leads to
// I5 = (c, r5, r0), which is two edges from settlementA and therefore a legal settlement site.
const spokeToR0 = edgeId(centre, r(0));
const I5 = vertexId(centre, r(5), r(0));
const rich = (g: GameState) => withHand(g, 'p1', { wood: 5, brick: 5, wool: 5, grain: 5, ore: 5 });

describe('build:road', () => {
  it('builds a connected road and pays the configured cost', () => {
    const { state, events } = applyOk(rich(makeSmallGame(2)), 'p1', {
      type: 'build:road',
      edge: spokeToR0,
    });
    expect(state.roads[spokeToR0]).toEqual({ owner: 'p1' });
    const hand = state.players[0]?.hand;
    expect(hand?.wood).toBe(5 - (balance.costs.road.wood ?? 0));
    expect(hand?.brick).toBe(5 - (balance.costs.road.brick ?? 0));
    expect(events[0]?.kind).toBe('build-road');
  });

  it('can chain from the end of an existing road', () => {
    let g = rich(makeSmallGame(2));
    g = applyOk(g, 'p1', { type: 'build:road', edge: spokeToR0 }).state;
    expect(
      applyOk(g, 'p1', { type: 'build:road', edge: edgeId(centre, r(5)) }).state.roads[
        edgeId(centre, r(5))
      ],
    ).toBeDefined();
  });

  it('refuses without resources and says what is missing', () => {
    const g = withHand(makeSmallGame(2), 'p1', { wood: 1 });
    expect(applyErr(g, 'p1', { type: 'build:road', edge: spokeToR0 })).toBe(
      'You need 1 more brick.',
    );
  });

  it('refuses when not connected to the own network', () => {
    const disconnected = edgeId(r(1), r(2)); // outer ring edge, no own piece at either end
    expect(
      applyErr(rich(makeSmallGame(2)), 'p1', { type: 'build:road', edge: disconnected }),
    ).toMatch(/connect/);
  });

  it('refuses sea edges, occupied edges, junk ids', () => {
    const g = rich(makeSmallGame(2));
    expect(
      applyErr(g, 'p1', { type: 'build:road', edge: edgeId({ q: 3, r: 0 }, { q: 3, r: 1 }) }),
    ).toMatch(/land/);
    expect(applyErr(g, 'p1', { type: 'build:road', edge: A.roadA })).toMatch(/already a road/);
    expect(applyErr(g, 'p1', { type: 'build:road', edge: 'x|y' })).toMatch(/land/);
    expect(applyErr(g, 'p1', { type: 'build:road', edge: '0,0|5,5' })).toMatch(/land/);
  });

  it('allows a coastal road (land hex on one side, sea on the other)', () => {
    const coastal = edgeId(r(0), { q: r(0).q, r: r(0).r + 1 }); // ring 0 | sea hex, ends at settlementA
    const { state } = applyOk(rich(makeSmallGame(2)), 'p1', { type: 'build:road', edge: coastal });
    expect(state.roads[coastal]).toBeDefined();
  });

  it('is cut by an enemy building on the connecting vertex', () => {
    let g = rich(makeSmallGame(2));
    g = withStructure(g, A.innerA, 'p2'); // enemy on the end of p1's road
    expect(applyErr(g, 'p1', { type: 'build:road', edge: spokeToR0 })).toMatch(/connect/);
  });

  it('needs the right turn and phase', () => {
    expect(applyErr(rich(makeSmallGame(2)), 'p2', { type: 'build:road', edge: B.roadA })).toMatch(
      /Ann/,
    );
    expect(
      applyErr(rich(makeSmallGame(2, { phase: 'roll' })), 'p1', {
        type: 'build:road',
        edge: spokeToR0,
      }),
    ).toMatch(/Roll/);
  });
});

describe('build:settlement', () => {
  const withSpoke = (): GameState => withRoad(rich(makeSmallGame(2)), spokeToR0, 'p1');

  it('builds on a legal, connected spot two edges away', () => {
    const { state } = applyOk(withSpoke(), 'p1', { type: 'build:settlement', vertex: I5 });
    expect(state.structures[I5]).toEqual({
      owner: 'p1',
      kind: 'settlement',
      port: false,
      castle: false,
    });
    const hand = state.players[0]?.hand;
    expect(hand).toEqual({ wood: 4, brick: 4, wool: 4, grain: 4, ore: 5 });
  });

  it('obeys the distance rule: not on or next to a settlement', () => {
    const g = withSpoke();
    expect(applyErr(g, 'p1', { type: 'build:settlement', vertex: A.innerA })).toMatch(/Too close/);
    expect(applyErr(g, 'p1', { type: 'build:settlement', vertex: A.settlementA })).toMatch(
      /already a building/,
    );
    // an enemy settlement blocks too
    expect(
      applyErr(withStructure(g, I5, 'p2'), 'p1', { type: 'build:settlement', vertex: I5 }),
    ).toMatch(/already a building/);
    const nextToEnemy = withStructure(g, vertexId(centre, r(4), r(5)), 'p2');
    expect(applyErr(nextToEnemy, 'p1', { type: 'build:settlement', vertex: I5 })).toMatch(
      /Too close/,
    );
  });

  it('needs an own road at the vertex', () => {
    const g = rich(makeSmallGame(2));
    expect(applyErr(g, 'p1', { type: 'build:settlement', vertex: I5 })).toMatch(
      /connected to one of your roads/,
    );
    const enemyRoad = withRoad(g, spokeToR0, 'p2');
    expect(applyErr(enemyRoad, 'p1', { type: 'build:settlement', vertex: I5 })).toMatch(
      /connected/,
    );
  });

  it('refuses open water, junk ids and a missing cost', () => {
    const g = withSpoke();
    const water = vertexId({ q: 3, r: 0 }, { q: 3, r: 1 }, { q: 2, r: 1 });
    expect(applyErr(g, 'p1', { type: 'build:settlement', vertex: water })).toMatch(/land/);
    expect(applyErr(g, 'p1', { type: 'build:settlement', vertex: 'junk' })).toMatch(/land/);
    const poor = withHand(g, 'p1', { wood: 1, brick: 1, wool: 1 });
    expect(applyErr(poor, 'p1', { type: 'build:settlement', vertex: I5 })).toBe(
      'You need 1 more grain.',
    );
  });

  it('does not mutate the input state (frozen inputs)', () => {
    // applyOk freezes a copy; surviving it proves purity. Also check the original is untouched.
    const g = withSpoke();
    const snapshot = JSON.stringify(g);
    applyOk(g, 'p1', { type: 'build:settlement', vertex: I5 });
    expect(JSON.stringify(g)).toBe(snapshot);
  });
});

describe('upgrade:city', () => {
  it('turns a settlement into a city for the configured cost', () => {
    const { state } = applyOk(rich(makeSmallGame(2)), 'p1', {
      type: 'upgrade:city',
      vertex: A.settlementA,
    });
    expect(state.structures[A.settlementA]?.kind).toBe('city');
    expect(state.players[0]?.hand).toEqual({ wood: 5, brick: 5, wool: 5, grain: 3, ore: 2 });
  });

  it('rejects empty spots, enemy buildings, existing cities and missing resources', () => {
    const g = rich(makeSmallGame(2));
    expect(applyErr(g, 'p1', { type: 'upgrade:city', vertex: A.innerA })).toMatch(/do not have/);
    expect(applyErr(g, 'p1', { type: 'upgrade:city', vertex: B.settlementA })).toMatch(
      /do not have/,
    );
    expect(
      applyErr(withStructure(g, A.settlementA, 'p1', 'city'), 'p1', {
        type: 'upgrade:city',
        vertex: A.settlementA,
      }),
    ).toMatch(/already a city/);
    expect(applyErr(makeSmallGame(2), 'p1', { type: 'upgrade:city', vertex: A.settlementA })).toBe(
      'You need 1 more grain and 3 more ore.',
    );
  });
});

describe('upgrade:port', () => {
  it('upgrades a coastal settlement that has a free berth', () => {
    const { state } = applyOk(rich(makeSmallGame(2)), 'p1', {
      type: 'upgrade:port',
      vertex: A.settlementB,
    });
    expect(state.structures[A.settlementB]).toMatchObject({ port: true, kind: 'settlement' });
    expect(state.players[0]?.hand).toEqual({ wood: 3, brick: 4, wool: 5, grain: 5, ore: 4 });
  });

  it('also works on a city and refuses a second port', () => {
    let g = withStructure(rich(makeSmallGame(2)), A.settlementA, 'p1', 'city');
    g = applyOk(g, 'p1', { type: 'upgrade:port', vertex: A.settlementA }).state;
    expect(g.structures[A.settlementA]).toMatchObject({ kind: 'city', port: true });
    expect(applyErr(g, 'p1', { type: 'upgrade:port', vertex: A.settlementA })).toMatch(
      /already a port/,
    );
  });

  it('refuses inland buildings', () => {
    const g = withStructure(rich(makeSmallGame(2)), I5, 'p1');
    expect(applyErr(g, 'p1', { type: 'upgrade:port', vertex: I5 })).toMatch(/coast/);
  });

  it('refuses when every berth next to it is taken by foreign ships', () => {
    let g = rich(makeSmallGame(2));
    const berths = freeBerths(g, A.settlementB, 'p1');
    expect(berths.length).toBeGreaterThan(0);
    g = JSON.parse(JSON.stringify(g)) as GameState;
    berths.forEach((vertex, i) => {
      g.stacks[`enemy-${i}`] = {
        id: `enemy-${i}`,
        owner: 'p2',
        vertex,
        units: { scoutShip: 1 },
        mpLeft: 0,
        lastActedTurn: -1,
      };
    });
    expect(applyErr(g, 'p1', { type: 'upgrade:port', vertex: A.settlementB })).toMatch(
      /free sea spot/,
    );
  });
});

describe('upgrade:castle', () => {
  it('needs an own city', () => {
    const g = rich(makeSmallGame(2));
    expect(applyErr(g, 'p1', { type: 'upgrade:castle', vertex: A.settlementA })).toMatch(
      /only be built on a city/,
    );
    const city = withStructure(g, A.settlementA, 'p1', 'city');
    const { state } = applyOk(city, 'p1', { type: 'upgrade:castle', vertex: A.settlementA });
    expect(state.structures[A.settlementA]).toMatchObject({ kind: 'city', castle: true });
    expect(state.players[0]?.hand).toEqual({ wood: 5, brick: 2, wool: 5, grain: 4, ore: 2 });
    expect(
      applyErr({ ...state, players: state.players }, 'p1', {
        type: 'upgrade:castle',
        vertex: A.settlementA,
      }),
    ).toMatch(/already has a castle/);
  });

  it('is refused for other players buildings and missing resources', () => {
    const city = withStructure(rich(makeSmallGame(2)), A.settlementA, 'p1', 'city');
    expect(applyErr(city, 'p2', { type: 'upgrade:castle', vertex: A.settlementA })).toMatch(/Ann/);
    const poor = withHand(city, 'p1', {});
    expect(applyErr(poor, 'p1', { type: 'upgrade:castle', vertex: A.settlementA })).toBe(
      'You need 3 more brick and 3 more ore and 1 more grain.',
    );
  });
});
