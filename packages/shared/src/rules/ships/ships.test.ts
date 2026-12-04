import { describe, expect, it } from 'vitest';
import { balance } from '../../config';
import { verticesOfHex } from '../../coords';
import { buildView } from '../../fog';
import {
  applyErr,
  applyOk,
  makeSmallGame,
  smallGameLayout,
  withHand,
  withStructure,
  withTurn,
} from '../../testing/fixtures';
import type { GameState, PlayerId, Stack, UnitCounts, VertexId } from '../../types';
import { freeBerths, isCoastalVertex, violatesDistanceRule } from '../boardQueries';
import { beginTurn } from '../turn';
import { bankRatio } from '../trade';
import { legalActions, victoryPoints } from '../index';
import { putStack, landNeighbours } from '../units/testHelpers';
import { cargoUnits, berthsOf, seaPath } from './shipUtils';

const [L1, L2] = smallGameLayout(2) as [
  ReturnType<typeof smallGameLayout>[0],
  ReturnType<typeof smallGameLayout>[0],
];
const A = L1.settlementA;
const B = L1.settlementB;
const B2 = L2.settlementB;
const rich = { wood: 30, brick: 30, wool: 30, grain: 30, ore: 30 };
const newTurn = (s: GameState): GameState => beginTurn(s, { config: balance, now: 0 });

function game(): GameState {
  let g = withHand(makeSmallGame(2), 'p1', rich);
  g = withStructure(g, A, 'p1', 'city', { port: true });
  return g;
}

/** Add (or replace) a ship stack. */
function putShip(
  state: GameState,
  id: string,
  owner: PlayerId,
  vertex: VertexId,
  units: UnitCounts,
  mpLeft = 5,
  cargo?: Stack['cargo'],
): GameState {
  const next = JSON.parse(JSON.stringify(state)) as GameState;
  next.stacks[id] = {
    id,
    owner,
    vertex,
    units,
    mpLeft,
    lastActedTurn: -1,
    ...(cargo ? { cargo } : {}),
  };
  return next;
}

function stackIn(s: GameState, pred: (x: Stack) => boolean): Stack {
  const found = Object.values(s.stacks).find(pred);
  if (!found) throw new Error('stack not found');
  return found;
}

/** A free sea neighbour of `v` that is not a building spot. */
function seaNeighbour(s: GameState, v: VertexId, skip: VertexId[] = []): VertexId {
  const n = berthsOf(s, v).find((x) => !s.structures[x] && !skip.includes(x));
  if (!n) throw new Error('no sea neighbour');
  return n;
}

describe('shipyard (recruit)', () => {
  it('builds ships at a port onto a free berth, charges the cost, ships arrive with 0 MP', () => {
    const { state } = applyOk(game(), 'p1', {
      type: 'recruit',
      vertex: A,
      unit: 'transport',
      count: 1,
    });
    const ship = stackIn(state, (s) => (s.units.transport ?? 0) > 0);
    expect(berthsOf(state, A)).toContain(ship.vertex);
    expect(ship.mpLeft).toBe(0);
    expect(state.players[0]?.hand).toMatchObject({
      wood: 30 - (balance.costs.transport.wood ?? 0),
      wool: 30 - (balance.costs.transport.wool ?? 0),
    });
    // a second ship of the same kind joins the fleet on the same spot
    const again = applyOk(state, 'p1', {
      type: 'recruit',
      vertex: A,
      unit: 'frigate',
      count: 1,
    }).state;
    expect(
      Object.values(again.stacks).filter((s) => s.owner === 'p1' && s.units.frigate),
    ).toHaveLength(1);
  });

  it('needs a port, and a galleon needs a port that is also a city', () => {
    const noPort = withStructure(game(), B, 'p1', 'settlement');
    expect(
      applyErr(noPort, 'p1', { type: 'recruit', vertex: B, unit: 'frigate', count: 1 }),
    ).toMatch(/port/);
    const settlementPort = withStructure(game(), B, 'p1', 'settlement', { port: true });
    expect(
      applyErr(settlementPort, 'p1', { type: 'recruit', vertex: B, unit: 'galleon', count: 1 }),
    ).toMatch(/city/);
    expect(
      applyOk(game(), 'p1', { type: 'recruit', vertex: A, unit: 'galleon', count: 1 }).state,
    ).toBeDefined();
    expect(
      applyErr(game(), 'p2', { type: 'recruit', vertex: A, unit: 'frigate', count: 1 }),
    ).toMatch(/turn/);
  });

  it('fleet cap grows with the port level: village 3, city 4, capital 5', () => {
    let g = game(); // port city: 4
    g = applyOk(g, 'p1', { type: 'recruit', vertex: A, unit: 'frigate', count: 3 }).state;
    // the start-kit scout ship is already one of the 4
    expect(applyErr(g, 'p1', { type: 'recruit', vertex: A, unit: 'frigate', count: 1 })).toMatch(
      /fleet is full: 4 of 4/,
    );
    g = withStructure(g, B, 'p1', 'village', { port: true });
    g = applyOk(g, 'p1', { type: 'recruit', vertex: B, unit: 'frigate', count: 3 }).state;
    expect(applyErr(g, 'p1', { type: 'recruit', vertex: B, unit: 'transport', count: 1 })).toMatch(
      /fleet is full: 7 of 7/,
    );
    g = withStructure(g, A, 'p1', 'capital', { port: true });
    expect(
      applyOk(g, 'p1', { type: 'recruit', vertex: A, unit: 'frigate', count: 1 }).state,
    ).toBeDefined();
  });

  it('needs a free berth next to the port', () => {
    let g = game();
    let i = 0;
    for (const b of freeBerths(g, A, 'p1')) {
      g = putShip(g, `foe${i++}`, 'p2', b, { scoutShip: 1 });
    }
    expect(applyErr(g, 'p1', { type: 'recruit', vertex: A, unit: 'scoutShip', count: 1 })).toMatch(
      /free sea spot/,
    );
  });

  it('a blockade closes the shipyard and the harbour ratio', () => {
    let g = game();
    expect(bankRatio(g, 'p1')).toBe(balance.portRatio);
    g = putShip(g, 'foe', 'p2', berthsOf(g, A)[0] as VertexId, { frigate: 1 });
    expect(bankRatio(g, 'p1')).toBe(balance.bankRatio);
    expect(applyErr(g, 'p1', { type: 'recruit', vertex: A, unit: 'scoutShip', count: 1 })).toMatch(
      /blockade/,
    );
    // a scout ship does not blockade
    let h = game();
    h = putShip(h, 'foe', 'p2', berthsOf(h, A)[0] as VertexId, { scoutShip: 1 });
    expect(bankRatio(h, 'p1')).toBe(balance.portRatio);
    // removing the warship opens the harbour again
    delete g.stacks.foe;
    expect(bankRatio(g, 'p1')).toBe(balance.portRatio);
  });
});

describe('sailing', () => {
  it('moves along sea edges for 1 MP per step and refuses land and too long paths', () => {
    const g0 = game();
    const start = berthsOf(g0, A)[0] as VertexId;
    const g = putShip(g0, 'sh', 'p1', start, { transport: 1 }, 2);
    const s1 = seaNeighbour(g, start, [A]);
    const s2 = seaNeighbour(g, s1, [start, A]);
    const { state } = applyOk(g, 'p1', { type: 'move', stackId: 'sh', path: [s1, s2] });
    expect(state.stacks.sh).toMatchObject({ vertex: s2, mpLeft: 0 });
    const s3 = seaNeighbour(g, s2, [s1]);
    expect(applyErr(g, 'p1', { type: 'move', stackId: 'sh', path: [s1, s2, s3] })).toMatch(
      /Not enough movement/,
    );
    // a land-only edge: inland vertex next to the island centre
    expect(applyErr(g, 'p1', { type: 'move', stackId: 'sh', path: [L1.innerA] })).toMatch(
      /neighbouring|land/,
    );
    expect(applyErr(g, 'p1', { type: 'move', stackId: 'sh', path: [A, L1.innerA] })).toMatch(
      /land/,
    );
  });

  it('cannot sail into another player building or land stack', () => {
    const g0 = game();
    const start = berthsOf(g0, A)[0] as VertexId;
    let g = putShip(g0, 'sh', 'p1', start, { scoutShip: 1 }, 4);
    const next = seaNeighbour(g, start, [A]);
    g = withStructure(g, next, 'p2');
    expect(applyErr(g, 'p1', { type: 'move', stackId: 'sh', path: [next] })).toMatch(/blocked/);
  });

  it('splits a fleet and refuses to split cargo away from its transports', () => {
    const g0 = game();
    const start = berthsOf(g0, A)[0] as VertexId;
    const g = putShip(g0, 'sh', 'p1', start, { frigate: 2, scoutShip: 1 }, 6);
    const next = seaNeighbour(g, start, [A]);
    const { state } = applyOk(g, 'p1', {
      type: 'move',
      stackId: 'sh',
      path: [next],
      split: { scoutShip: 1 },
    });
    expect(state.stacks.sh?.units).toEqual({ frigate: 2 });
    expect(stackIn(state, (s) => s.units.scoutShip === 1 && !s.id.startsWith('setup')).vertex).toBe(
      next,
    );
    const loaded = putShip(g0, 'tr', 'p1', start, { transport: 2, frigate: 1 }, 5, { infantry: 2 });
    expect(
      applyErr(loaded, 'p1', {
        type: 'move',
        stackId: 'tr',
        path: [next],
        split: { transport: 1 },
      }),
    ).toMatch(/cargo/);
  });

  it('ships arriving on a spot of their own fleet merge into one stack', () => {
    const g0 = game();
    const start = berthsOf(g0, A)[0] as VertexId;
    const next = seaNeighbour(g0, start, [A]);
    let g = putShip(g0, 'one', 'p1', start, { frigate: 1 }, 3);
    g = putShip(g, 'two', 'p1', next, { transport: 1 }, 3);
    const { state } = applyOk(g, 'p1', { type: 'move', stackId: 'one', path: [next] });
    const here = Object.values(state.stacks).filter((s) => s.vertex === next && s.owner === 'p1');
    expect(here).toHaveLength(1);
    expect(here[0]?.units).toEqual({ transport: 1, frigate: 1 });
  });
});

describe('naval combat', () => {
  it('ambush: sailing into enemy ships fights them; the winner takes the spot', () => {
    const g0 = game();
    const start = berthsOf(g0, A)[0] as VertexId;
    const next = seaNeighbour(g0, start, [A]);
    let g = putShip(g0, 'att', 'p1', start, { galleon: 3 }, 4);
    g = putShip(g, 'def', 'p2', next, { scoutShip: 1 });
    const { state, events } = applyOk(g, 'p1', { type: 'move', stackId: 'att', path: [next] });
    expect(events.some((e) => e.kind === 'naval-battle')).toBe(true);
    expect(state.stacks.def).toBeUndefined();
    expect(state.stacks.att?.vertex).toBe(next);
    expect(state.stacks.att?.mpLeft).toBe(0);
  });

  it('attack: results are deterministic for a seed and the loser flees or sinks', () => {
    const g0 = game();
    const start = berthsOf(g0, A)[0] as VertexId;
    const next = seaNeighbour(g0, start, [A]);
    let g = putShip(g0, 'att', 'p1', start, { galleon: 3 }, 4);
    g = putShip(g, 'def', 'p2', next, { frigate: 1 });
    const cmd = { type: 'attack', stackId: 'att', targetVertex: next } as const;
    const a = applyOk(g, 'p1', cmd).state;
    const b = applyOk(g, 'p1', cmd).state;
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    expect(applyErr(g, 'p1', { ...cmd, targetVertex: A })).toMatch(/nothing|water/);
    expect(applyErr(putShip(g, 'att', 'p1', start, { scoutShip: 1 }, 4), 'p1', cmd)).toMatch(
      /cannot attack/,
    );
  });

  it('a sunk transport takes its cargo with it; survivors keep what still fits', () => {
    const g0 = game();
    const start = berthsOf(g0, A)[0] as VertexId;
    const next = seaNeighbour(g0, start, [A]);
    let g = putShip(g0, 'att', 'p1', start, { frigate: 4 }, 4);
    g = putShip(g, 'def', 'p2', next, { transport: 1 }, 5, { infantry: 4 });
    let s = applyOk(g, 'p1', { type: 'attack', stackId: 'att', targetVertex: next }).state;
    expect(Object.values(s.stacks).some((x) => x.owner === 'p2' && x.cargo)).toBe(false);
    expect(Object.values(s.stacks).some((x) => x.owner === 'p2' && x.units.transport)).toBe(false);
    // four transports lose three: cargo of 8 supply is trimmed to the 4 that fit
    g = putShip(g0, 'att', 'p1', start, { frigate: 4 }, 4);
    g = putShip(g, 'def', 'p2', next, { transport: 4 }, 5, { infantry: 4, cavalry: 2 });
    s = applyOk(g, 'p1', { type: 'attack', stackId: 'att', targetVertex: next }).state;
    const rest = Object.values(s.stacks).find((x) => x.owner === 'p2' && x.units.transport);
    if (rest) {
      const supply = Object.entries(cargoUnits(rest)).reduce(
        (n, [t, c]) => n + (balance.units[t as 'infantry'].supply ?? 0) * (c as number),
        0,
      );
      expect(supply).toBeLessThanOrEqual((rest.units.transport ?? 0) * 4);
    }
  });

  it('bombardment hurts the garrison only and never captures', () => {
    let g = game();
    const berth = freeBerths(g, B2, 'p1')[0] as VertexId;
    g = putShip(g, 'fleet', 'p1', berth, { galleon: 8 }, 4);
    g = putStack(g, 'garrison', 'p2', B2, { infantry: 3 });
    const { state, events } = applyOk(g, 'p1', {
      type: 'attack',
      stackId: 'fleet',
      targetVertex: B2,
    });
    expect(state.structures[B2]?.owner).toBe('p2');
    expect(state.stacks.garrison).toBeUndefined();
    expect(state.stacks.fleet?.units.galleon).toBe(8); // shelling costs the ships nothing
    expect(events.some((e) => /bombarded/.test(e.text))).toBe(true);
    // no garrison, nothing to shell
    const empty = applyErr(putShip(game(), 'fleet', 'p1', berth, { galleon: 1 }, 4), 'p1', {
      type: 'attack',
      stackId: 'fleet',
      targetVertex: B2,
    });
    expect(empty).toMatch(/garrison/);
  });
});

describe('boarding, landing, colonies', () => {
  it('loads a land stack onto a transport next to it, within cargo capacity', () => {
    let g = game();
    const berth = berthsOf(g, A)[0] as VertexId;
    g = putShip(g, 'tr', 'p1', berth, { transport: 1 }, 5);
    g = putStack(g, 'army', 'p1', A, { infantry: 3, cavalry: 1 }); // supply 5 > 4
    expect(applyErr(g, 'p1', { type: 'load', stackId: 'army', shipId: 'tr' })).toMatch(
      /room for 4/,
    );
    const ok = applyOk(g, 'p1', {
      type: 'load',
      stackId: 'army',
      shipId: 'tr',
      units: { infantry: 3 },
    });
    expect(ok.state.stacks.tr?.cargo).toEqual({ infantry: 3 });
    expect(ok.state.stacks.army?.units).toEqual({ cavalry: 1 });
    // far away or not own
    const far = putShip(g, 'tr', 'p1', seaNeighbour(g, berth, [A]), { transport: 1 }, 5);
    expect(
      applyErr(far, 'p1', { type: 'load', stackId: 'army', shipId: 'tr', units: { infantry: 1 } }),
    ).toMatch(/right next/);
    expect(applyErr(g, 'p2', { type: 'load', stackId: 'army', shipId: 'tr' })).toMatch(/turn/);
    // no MP
    expect(
      applyErr(putStack(g, 'army', 'p1', A, { infantry: 1 }, 0), 'p1', {
        type: 'load',
        stackId: 'army',
        shipId: 'tr',
      }),
    ).toMatch(/movement/);
  });

  it('unloads onto an adjacent land spot for 1 ship MP; the land stack acts next turn', () => {
    const g0 = game();
    const berth = berthsOf(g0, A)[0] as VertexId;
    const g = putShip(g0, 'tr', 'p1', berth, { transport: 1 }, 3, { infantry: 2 });
    const { state } = applyOk(g, 'p1', {
      type: 'unload',
      shipId: 'tr',
      vertex: A,
      units: { infantry: 1 },
    });
    expect(state.stacks.tr).toMatchObject({ mpLeft: 2, cargo: { infantry: 1 } });
    const landed = stackIn(state, (s) => s.vertex === A && s.units.infantry === 1);
    expect(landed.mpLeft).toBe(0);
    expect(applyErr(g, 'p1', { type: 'unload', shipId: 'tr', vertex: L2.settlementA })).toMatch(
      /right next/,
    );
    expect(
      applyErr(putShip(g0, 'tr', 'p1', berth, { transport: 1 }, 0, { infantry: 1 }), 'p1', {
        type: 'unload',
        shipId: 'tr',
        vertex: A,
      }),
    ).toMatch(/movement/);
    expect(
      applyErr(putShip(g0, 'tr', 'p1', berth, { transport: 1 }, 3), 'p1', {
        type: 'unload',
        shipId: 'tr',
        vertex: A,
      }),
    ).toMatch(/carries nothing/);
  });

  it('build:settlement: any own ship that reached a free coast spot lets you settle there', () => {
    const g0 = game();
    const v = verticesOfHex('15,0').find(
      (x) => isCoastalVertex(g0, x) && !violatesDistanceRule(g0, x),
    ) as VertexId;
    // no road and no ship: refused
    expect(applyErr(g0, 'p1', { type: 'build:settlement', vertex: v })).toMatch(/ships/);
    // a frigate (not a transport) lies at the spot: allowed
    const g = putShip(g0, 'fr', 'p1', v, { frigate: 1 }, 5);
    const { state } = applyOk(g, 'p1', { type: 'build:settlement', vertex: v });
    expect(state.structures[v]).toMatchObject({ owner: 'p1', kind: 'settlement' });
    // somebody else's ship does not count
    const foreign = putShip(g0, 'fr', 'p2', v, { frigate: 1 }, 5);
    expect(applyErr(foreign, 'p1', { type: 'build:settlement', vertex: v })).toMatch(/ships/);
  });

  it('colonize: a transport founds a settlement on a free coast spot (cost, distance rule)', () => {
    const g0 = game();
    // a coastal vertex of the neutral island, far from every building
    const v = verticesOfHex('15,0').find(
      (x) => isCoastalVertex(g0, x) && !violatesDistanceRule(g0, x),
    ) as VertexId;
    let g = putShip(g0, 'tr', 'p1', v, { transport: 1 }, 5);
    const { state } = applyOk(g, 'p1', { type: 'colonize', transportId: 'tr' });
    expect(state.structures[v]).toMatchObject({ owner: 'p1', kind: 'settlement' });
    expect(state.players[0]?.hand.wood).toBe(29);
    expect(victoryPoints(state, 'p1')).toBe(victoryPoints(g, 'p1') + 1);
    // too close to our own colony
    g = putShip(state, 'tr2', 'p1', v, { transport: 1 }, 5);
    expect(applyErr(g, 'p1', { type: 'colonize', transportId: 'tr2' })).toMatch(/already|close/);
    // open sea: not a coast
    const sea = '-3,0|-3,1|-2,0';
    g = putShip(g0, 'tr', 'p1', sea, { transport: 1 }, 5);
    expect(applyErr(g, 'p1', { type: 'colonize', transportId: 'tr' })).toMatch(/coast/);
    expect(
      applyErr(withHand(putShip(g0, 'tr', 'p1', v, { transport: 1 }), 'p1', {}), 'p1', {
        type: 'colonize',
        transportId: 'tr',
      }),
    ).toMatch(/need/);
    expect(
      applyErr(putShip(g0, 'tr', 'p1', v, { frigate: 1 }), 'p1', {
        type: 'colonize',
        transportId: 'tr',
      }),
    ).toMatch(/transport/);
  });

  it('offers the right legal actions to the client', () => {
    let g = game();
    const berth = berthsOf(g, A)[0] as VertexId;
    g = putShip(g, 'tr', 'p1', berth, { transport: 1 }, 5, { infantry: 1 });
    g = putStack(g, 'army', 'p1', A, { infantry: 1 });
    const view = buildView(g, 'p1');
    const land = legalActions(view, { kind: 'stack', id: 'army' }).filter(
      (a) => a.command.type === 'load',
    );
    expect(land).toHaveLength(1);
    expect(land[0]?.enabled).toBe(true);
    const sea = legalActions(view, { kind: 'stack', id: 'tr' });
    expect(sea.some((a) => a.command.type === 'unload' && a.enabled)).toBe(true);
  });
});

describe('M5 acceptance: an army crosses the sea and captures a town', () => {
  function run(): GameState {
    let g = withHand(game(), 'p1', rich);
    // 1. build a transport and four archers
    g = applyOk(g, 'p1', { type: 'recruit', vertex: A, unit: 'transport', count: 1 }).state;
    g = applyOk(g, 'p1', { type: 'recruit', vertex: A, unit: 'archer', count: 4 }).state;
    g = newTurn(g); // next turn: everybody has their movement points back
    const ship = stackIn(g, (s) => (s.units.transport ?? 0) > 0);
    const army = stackIn(g, (s) => s.vertex === A && (s.units.archer ?? 0) > 0);
    // 2. board
    g = applyOk(g, 'p1', {
      type: 'load',
      stackId: army.id,
      shipId: ship.id,
      units: { archer: 4 },
    }).state;
    expect(g.stacks[ship.id]?.cargo).toEqual({ archer: 4 });
    // 3. cross the sea (possibly over several turns)
    const goals = new Set(berthsOf(g, B2).filter((b) => !g.structures[b]));
    for (let turns = 0; turns < 6; turns++) {
      const here = g.stacks[ship.id] as Stack;
      if (goals.has(here.vertex)) break;
      const path = seaPath(g, 'p1', [here.vertex], goals) as VertexId[];
      expect(path).toBeDefined();
      g = applyOk(g, 'p1', {
        type: 'move',
        stackId: ship.id,
        path: path.slice(0, here.mpLeft),
      }).state;
      g = newTurn(g);
    }
    const docked = g.stacks[ship.id] as Stack;
    expect(goals.has(docked.vertex)).toBe(true);
    // 4. storm the town from the ship
    return applyOk(g, 'p1', { type: 'unload', shipId: ship.id, vertex: B2 }).state;
  }

  it('captures the enemy settlement, deterministically', () => {
    const end = run();
    expect(end.structures[B2]).toMatchObject({ owner: 'p1', kind: 'settlement' });
    const garrison = stackIn(end, (s) => s.vertex === B2 && s.owner === 'p1');
    expect(garrison.units.archer ?? 0).toBeGreaterThan(0);
    expect(garrison.mpLeft).toBe(0);
    expect(JSON.stringify(run())).toBe(JSON.stringify(end));
  });

  it('a failed assault sends the survivors back on board', () => {
    let g = game();
    const berth = freeBerths(g, B2, 'p1')[0] as VertexId;
    g = putShip(g, 'tr', 'p1', berth, { transport: 1 }, 3, { scout: 1, infantry: 1 });
    g = withStructure(g, B2, 'p2', 'city', { castle: true }); // far too strong
    g = putStack(g, 'wall', 'p2', B2, { infantry: 4 });
    const { state } = applyOk(g, 'p1', { type: 'unload', shipId: 'tr', vertex: B2 });
    expect(state.structures[B2]?.owner).toBe('p2');
    // nobody stands on land at the ship's spot; survivors (if any) sit in the cargo hold
    expect(
      Object.values(state.stacks).some(
        (s) => s.owner === 'p1' && !s.units.transport && !s.id.startsWith('setup'),
      ),
    ).toBe(false);
    expect(state.stacks.tr?.mpLeft).toBe(2);
  });
});

describe('trade routes', () => {
  function routeGame(): GameState {
    let g = game();
    g = withStructure(g, B, 'p1', 'settlement', { port: true });
    g = withHand(g, 'p1', {});
    const berth = berthsOf(g, B)[0] as VertexId;
    return putShip(g, 'trade', 'p1', berth, { tradeShip: 1 }, 5);
  }
  const assign = { type: 'route:assign', shipId: 'trade', portA: A, portB: B } as const;
  /** p2 ends their turn: p1's turn starts and their routes pay. */
  const p1sTurn = (s: GameState) => applyOk(withTurn(s, 'p2'), 'p2', { type: 'turn:end' });

  it('assigns a route and pays the chosen resource at the start of each own turn', () => {
    let g = applyOk(routeGame(), 'p1', { ...assign, choice: 'ore' }).state;
    expect(g.tradeRoutes).toEqual([
      { owner: 'p1', shipStack: 'trade', portA: A, portB: B, choice: 'ore' },
    ]);
    let r = p1sTurn(g);
    expect(r.state.players[0]?.hand).toEqual({ ore: 1 });
    expect(r.events.some((e) => e.kind === 'route-income')).toBe(true);
    // changing the choice re-uses the route
    g = applyOk(g, 'p1', { ...assign, choice: 'wool' }).state;
    expect(g.tradeRoutes).toHaveLength(1);
    r = p1sTurn(g);
    expect(r.state.players[0]?.hand).toEqual({ wool: 1 });
  });

  it('without a choice it pays the resource the owner holds least of', () => {
    let g = applyOk(routeGame(), 'p1', assign).state;
    g = withHand(g, 'p1', { wood: 2, brick: 1, wool: 1, grain: 1, ore: 1 });
    expect(p1sTurn(g).state.players[0]?.hand).toMatchObject({ brick: 2, wood: 2 });
  });

  it('refuses bad routes', () => {
    const g = routeGame();
    expect(applyErr(g, 'p1', { ...assign, portB: A })).toMatch(/two different/);
    expect(applyErr(g, 'p1', { ...assign, portB: B2 })).toMatch(/own ports/);
    expect(applyErr(g, 'p1', { ...assign, shipId: 'nope' })).toMatch(/do not have/);
    const away = putShip(
      g,
      'trade',
      'p1',
      seaNeighbour(g, berthsOf(g, B)[0] as VertexId, [B]),
      { tradeShip: 1 },
      5,
    );
    expect(
      applyErr(putShip(away, 'x', 'p1', '0,0|1,0|1,1', { scoutShip: 1 }), 'p1', {
        ...assign,
        shipId: 'x',
      }),
    ).toMatch(/trade ship/);
    const far = putShip(g, 'trade', 'p1', '-3,0|-3,1|-2,0', { tradeShip: 1 }, 5);
    expect(applyErr(far, 'p1', assign)).toMatch(/next to one of the two ports/);
  });

  it('a blockade suspends the route; a sunk ship breaks it', () => {
    const g = applyOk(routeGame(), 'p1', { ...assign, choice: 'ore' }).state;
    // our own trade ship may sit on a berth: blockade from another one
    const free = berthsOf(g, A).find((b) => b !== g.stacks.trade?.vertex) as VertexId;
    const b2 = putShip(g, 'foe', 'p2', free, { frigate: 1 });
    const r = p1sTurn(b2);
    expect(r.state.players[0]?.hand).toEqual({});
    expect(r.state.tradeRoutes).toHaveLength(1); // suspended, not broken
    const sunk = JSON.parse(JSON.stringify(g)) as GameState;
    delete sunk.stacks.trade;
    const s = p1sTurn(sunk);
    expect(s.state.tradeRoutes).toHaveLength(0);
    expect(s.events.some((e) => e.kind === 'route-broken')).toBe(true);
    expect(s.state.players[0]?.hand).toEqual({});
  });
});

describe('fortress', () => {
  it('has defense 3/5/8, supply +2/+3/+4 by level and needs siege from a city', () => {
    const g0 = makeSmallGame(2);
    expect(balance.archetypes.fortress).toMatchObject({
      defense: { village: 3, city: 5, capital: 8 },
      supplyBonus: { village: 2, city: 3, capital: 4 },
      siegeFrom: 'city',
    });
    const g = withStructure(g0, B, 'p1', 'city', { castle: true });
    expect(victoryPoints(g, 'p1')).toBe(victoryPoints(g0, 'p1') - 1 + 2);
    const built = applyOk(withHand(withStructure(g0, B, 'p1', 'settlement'), 'p1', rich), 'p1', {
      type: 'upgrade:village',
      vertex: B,
      archetype: 'fortress',
    }).state;
    expect(built.structures[B]).toMatchObject({ archetype: 'fortress', castle: true });
  });

  it('cannot be captured without a siege engine, can with one', () => {
    let g = withStructure(makeSmallGame(2), B2, 'p2', 'city', { castle: true });
    const next = landNeighbours(g, B2)[0] as VertexId;
    g = putStack(g, 'army', 'p1', next, { cavalry: 6 });
    const held = applyOk(g, 'p1', { type: 'attack', stackId: 'army', targetVertex: B2 });
    expect(held.state.structures[B2]?.owner).toBe('p2');
    expect(held.events.some((e) => e.kind === 'castle-holds')).toBe(true);
    g = putStack(g, 'army', 'p1', next, { cavalry: 6, siege: 1 });
    const taken = applyOk(g, 'p1', { type: 'attack', stackId: 'army', targetVertex: B2 });
    expect(taken.state.structures[B2]).toMatchObject({ owner: 'p1', castle: true });
  });
});

describe('Master of the Seas', () => {
  it('gives +2 VP for strictly the most warship value, at least 3', () => {
    const g0 = makeSmallGame(2);
    const base1 = victoryPoints(g0, 'p1');
    const at = (g: GameState, id: string, o: PlayerId, units: UnitCounts) =>
      putShip(g, id, o, `${id}|x`, units); // position is irrelevant for the count
    let g = at(g0, 'a', 'p1', { frigate: 2 }); // value 2: not enough
    expect(victoryPoints(g, 'p1')).toBe(base1);
    g = at(g0, 'a', 'p1', { frigate: 1, galleon: 1 }); // value 3
    expect(victoryPoints(g, 'p1')).toBe(base1 + 2);
    expect(victoryPoints(g, 'p2')).toBe(victoryPoints(g0, 'p2'));
    g = at(g, 'b', 'p2', { galleon: 1, frigate: 1 }); // tie: nobody
    expect(victoryPoints(g, 'p1')).toBe(base1);
    g = at(g, 'c', 'p2', { frigate: 1 }); // p2 strictly more
    expect(victoryPoints(g, 'p2')).toBe(victoryPoints(g0, 'p2') + 2);
  });
});

describe('elimination: turns and last survivor', () => {
  it('skips eliminated players and ends the game when one player is left', () => {
    const g = makeSmallGame(3);
    const out = JSON.parse(JSON.stringify(g)) as GameState;
    (out.players[1] as { eliminated?: boolean }).eliminated = true;
    const r = applyOk(out, 'p1', { type: 'turn:end' });
    expect(r.state.turn.index).toBe(2);
    expect(r.state.winner).toBeUndefined();
    (out.players[2] as { eliminated?: boolean }).eliminated = true;
    const last = applyOk(out, 'p1', { type: 'turn:end' });
    expect(last.state.winner).toBe('p1');
    // a solo game never ends by "last survivor"
    const solo = makeSmallGame(1);
    expect(applyOk(solo, 'p1', { type: 'turn:end' }).state.winner).toBeUndefined();
  });

  it('shows who is eliminated in the public player list', () => {
    const g = makeSmallGame(2);
    const out = JSON.parse(JSON.stringify(g)) as GameState;
    (out.players[1] as { eliminated?: boolean }).eliminated = true;
    const players = buildView(out, 'p1').players;
    expect(players.find((p) => p.id === 'p2')?.eliminated).toBe(true);
    expect(players.find((p) => p.id === 'p1')?.eliminated).toBeUndefined();
  });
});
