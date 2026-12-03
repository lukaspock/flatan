import { describe, expect, it } from 'vitest';
import { bagTotal } from '../bag';
import { edgeId, vertexId } from '../coords';
import { applyErr, applyOk, makeSetupGame, smallGameLayout } from '../testing/fixtures';
import type { Command } from '../protocol';
import type { GameState } from '../types';

const L = smallGameLayout(2);
const [p1, p2] = L as [(typeof L)[number], (typeof L)[number]];

/** Plays the whole setup in snake order p1 p2 p2 p1 with the fixture layout. */
function fullSetup(): GameState {
  const steps: Array<[string, Command]> = [
    ['p1', { type: 'setup:place', vertex: p1.settlementA }],
    ['p1', { type: 'setup:place', edge: p1.roadA }],
    ['p2', { type: 'setup:place', vertex: p2.settlementA }],
    ['p2', { type: 'setup:place', edge: p2.roadA }],
    ['p2', { type: 'setup:place', vertex: p2.settlementB }],
    ['p2', { type: 'setup:place', edge: p2.roadB }],
    ['p1', { type: 'setup:place', vertex: p1.settlementB }],
    ['p1', { type: 'setup:place', edge: p1.roadB }],
  ];
  let state = makeSetupGame(2);
  for (const [pid, cmd] of steps) state = applyOk(state, pid, cmd).state;
  return state;
}

describe('setup:place', () => {
  it('places a settlement, then asks for a road, in snake order', () => {
    let { state } = applyOk(makeSetupGame(2), 'p1', {
      type: 'setup:place',
      vertex: p1.settlementA,
    });
    expect(state.structures[p1.settlementA]).toMatchObject({ owner: 'p1', kind: 'settlement' });
    expect(state.setup).toMatchObject({ step: 0, sub: 'road', lastVertex: p1.settlementA });
    ({ state } = applyOk(state, 'p1', { type: 'setup:place', edge: p1.roadA }));
    expect(state.roads[p1.roadA]?.owner).toBe('p1');
    expect(state.setup).toMatchObject({ step: 1, sub: 'settlement' });
    expect(state.setup?.lastVertex).toBeUndefined();
  });

  it('makes the first settlement a public beacon', () => {
    const { state, events } = applyOk(makeSetupGame(2), 'p1', {
      type: 'setup:place',
      vertex: p1.settlementA,
    });
    expect(state.beacons.p1).toBe(p1.settlementA);
    expect(events.find((e) => e.kind === 'beacon')?.public).toBe(true);
  });

  it('requires the first settlement to be coastal', () => {
    expect(applyErr(makeSetupGame(2), 'p1', { type: 'setup:place', vertex: p1.innerA })).toMatch(
      /coast/,
    );
  });

  it('only lets the active player place, and only on the home island', () => {
    expect(
      applyErr(makeSetupGame(2), 'p2', { type: 'setup:place', vertex: p2.settlementA }),
    ).toMatch(/Ann/);
    expect(
      applyErr(makeSetupGame(2), 'p1', { type: 'setup:place', vertex: p2.settlementA }),
    ).toMatch(/home island/);
  });

  it('rejects garbage, sea and missing ids with plain messages', () => {
    const g = makeSetupGame(2);
    expect(applyErr(g, 'p1', { type: 'setup:place' })).toMatch(/Choose a spot/);
    expect(applyErr(g, 'p1', { type: 'setup:place', vertex: 'nonsense' })).toMatch(/valid spot/);
    const sea = vertexId({ q: 3, r: 0 }, { q: 3, r: 1 }, { q: 2, r: 1 });
    expect(applyErr(g, 'p1', { type: 'setup:place', vertex: sea })).toMatch(/valid spot/);
  });

  it('enforces the distance rule for the second settlement', () => {
    let { state } = applyOk(makeSetupGame(2), 'p1', {
      type: 'setup:place',
      vertex: p1.settlementA,
    });
    ({ state } = applyOk(state, 'p1', { type: 'setup:place', edge: p1.roadA }));
    ({ state } = applyOk(state, 'p2', { type: 'setup:place', vertex: p2.settlementA }));
    ({ state } = applyOk(state, 'p2', { type: 'setup:place', edge: p2.roadA }));
    // p2 now places again; a spot next to their own settlement is too close
    expect(applyErr(state, 'p2', { type: 'setup:place', vertex: p2.innerA })).toMatch(/Too close/);
  });

  it('requires the road to touch the settlement just placed', () => {
    const { state } = applyOk(makeSetupGame(2), 'p1', {
      type: 'setup:place',
      vertex: p1.settlementA,
    });
    expect(applyErr(state, 'p1', { type: 'setup:place', edge: p1.roadB })).toMatch(/touch/);
    expect(applyErr(state, 'p1', { type: 'setup:place', vertex: p1.settlementB })).toMatch(/road/i);
    const seaEdge = edgeId({ q: 3, r: 0 }, { q: 3, r: 1 });
    expect(applyErr(state, 'p1', { type: 'setup:place', edge: seaEdge })).toMatch(/land/);
  });

  it('pays one resource per adjacent land hex for the second settlement only', () => {
    let state = makeSetupGame(2);
    for (const [pid, cmd] of [
      ['p1', { type: 'setup:place', vertex: p1.settlementA }],
      ['p1', { type: 'setup:place', edge: p1.roadA }],
    ] as Array<[string, Command]>) {
      state = applyOk(state, pid, cmd).state;
    }
    expect(state.players[0]?.hand).toEqual({}); // first settlement pays nothing
    for (const [pid, cmd] of [
      ['p2', { type: 'setup:place', vertex: p2.settlementA }],
      ['p2', { type: 'setup:place', edge: p2.roadA }],
    ] as Array<[string, Command]>) {
      state = applyOk(state, pid, cmd).state;
    }
    const placed = applyOk(state, 'p2', { type: 'setup:place', vertex: p2.settlementB });
    // two land hexes touch the second settlement, so two cards
    expect(bagTotal(placed.state.players[1]?.hand ?? {})).toBe(2);
    expect(placed.events.some((e) => e.kind === 'setup-payout' && e.actor === 'p2')).toBe(true);
  });

  it('finishes with the start kit, units, and the first roll', () => {
    const s = fullSetup();
    expect(s.setup).toBeUndefined();
    expect(s.turn).toMatchObject({ index: 0, phase: 'roll', n: 0 });
    for (const l of [p1, p2]) {
      const hand = s.players.find((p) => p.id === l.player)?.hand ?? {};
      expect(bagTotal(hand)).toBe(4 + 2); // kit + payout of 2 land hexes
      expect(s.stacks[`setup-${l.player}-scout`]).toMatchObject({
        vertex: l.settlementA,
        units: { scout: 1 },
        mpLeft: 4,
      });
      expect(s.stacks[`setup-${l.player}-scoutShip`]).toMatchObject({
        vertex: l.shipVertex,
        units: { scoutShip: 1 },
      });
    }
    expect(Object.keys(s.structures)).toHaveLength(4);
    expect(Object.keys(s.roads)).toHaveLength(4);
  });

  it('puts the scout ship on a water vertex next to the first settlement', () => {
    const s = fullSetup();
    const ship = s.stacks['setup-p1-scoutShip'];
    expect(ship?.vertex).not.toBe(p1.settlementA);
    expect(ship?.vertex.split('|').some((h) => s.hexes[h]?.terrain === 'sea')).toBe(true);
  });

  it('sets the turn timer when the game starts if turns are timed', () => {
    let state = makeSetupGame(1, { settings: { turnSeconds: 90 } });
    const l = smallGameLayout(1)[0] as (typeof L)[number];
    for (const cmd of [
      { type: 'setup:place', vertex: l.settlementA },
      { type: 'setup:place', edge: l.roadA },
      { type: 'setup:place', vertex: l.settlementB },
      { type: 'setup:place', edge: l.roadB },
    ] as Command[]) {
      state = applyOk(state, 'p1', cmd, { now: 1000 }).state;
    }
    expect(state.turn.timerEndsAt).toBe(1000 + 90_000);
  });

  it('refuses after setup is over', () => {
    expect(applyErr(fullSetup(), 'p1', { type: 'setup:place', vertex: p1.innerA })).toMatch(
      /not in the setup/,
    );
  });
});

describe('randomSetupCommand', () => {
  it('plays a whole legal setup by itself, for any seed', async () => {
    const { randomSetupCommand } = await import('./setup');
    const { makeRng } = await import('../rng');
    for (const seed of [1, 2, 3, 99]) {
      const rng = makeRng(seed);
      let state = makeSetupGame(3);
      for (let i = 0; i < 12; i++) {
        const pid = state.setup?.order[state.setup.step] as string;
        const cmd = randomSetupCommand(state, pid, rng);
        expect(cmd).toBeDefined();
        state = applyOk(state, pid, cmd as Command).state;
      }
      expect(state.turn.phase).toBe('roll');
      for (const p of state.players) {
        expect(Object.values(state.structures).filter((s) => s.owner === p.id)).toHaveLength(2);
      }
    }
  });

  it('answers nothing for a player who is not the one to place', async () => {
    const { randomSetupCommand } = await import('./setup');
    const { makeRng } = await import('../rng');
    expect(randomSetupCommand(makeSetupGame(2), 'p2', makeRng(1))).toBeUndefined();
  });
});
