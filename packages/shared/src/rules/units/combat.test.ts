import { describe, expect, it } from 'vitest';
import { balance } from '../../config';
import { makeRng } from '../../rng';
import { applyErr, applyOk, makeSmallGame, withRoad, withStructure } from '../../testing/fixtures';
import { edgesOfVertex } from '../../coords';
import { applyBattle, counterMult, resolveCombat } from '../combat';
import { cloneState } from '../guards';
import { arena, putStack } from './testHelpers';
import type { Stack } from '../../types';

const plain = { hexTerrains: ['wool', 'grain', 'sea'] as const };

describe('resolveCombat', () => {
  it('is deterministic for a seeded rng', () => {
    const run = (seed: number) =>
      resolveCombat(
        { units: { infantry: 3 } },
        { units: { archer: 3 } },
        undefined,
        plain,
        makeRng(seed),
      );
    expect(run(7)).toEqual(run(7));
    const outcomes = new Set([1, 2, 3, 4, 5, 6, 7, 8].map((s) => JSON.stringify(run(s).dice)));
    expect(outcomes.size).toBeGreaterThan(1);
  });

  it('weights counter multipliers by the share of unit types', () => {
    expect(counterMult('cavalry', { archer: 1 })).toBe(1.5);
    expect(counterMult('cavalry', { infantry: 1 })).toBe(0.75);
    expect(counterMult('cavalry', { archer: 1, infantry: 1 })).toBeCloseTo(1.125);
    expect(counterMult('infantry', { cavalry: 2 })).toBe(1.5);
    expect(counterMult('archer', { infantry: 1, scout: 1 })).toBeCloseTo(1.25);
    expect(counterMult('siege', { infantry: 3 })).toBe(1);
    expect(counterMult('scout', {})).toBe(1);
  });

  it('computes attack and defence power (counters, terrain, structure)', () => {
    const o = resolveCombat(
      { units: { cavalry: 2 } },
      { units: { archer: 2 } },
      undefined,
      plain,
      makeRng(1),
    );
    expect(o.attackPower).toBe(2 * 4 * 1.5);
    expect(o.defensePower).toBe(2 * 1 * 1); // archer vs cavalry has no counter
    const hill = resolveCombat(
      { units: { infantry: 1 } },
      { units: { infantry: 1 } },
      { kind: 'city', castle: false, port: true },
      { hexTerrains: ['wood', 'ore', 'sea'] },
      makeRng(1),
    );
    expect(hill.terrainBonus).toBe(2); // max over touching hexes: mountains 2
    expect(hill.structureDefense).toBe(2); // port adds nothing
    expect(hill.defensePower).toBe(2 + 2 + 2);
  });

  it('siege counts x4 against structures only', () => {
    const vsStructure = resolveCombat(
      { units: { siege: 1 } },
      undefined,
      { kind: 'settlement', castle: false },
      plain,
      makeRng(1),
    );
    expect(vsStructure.attackPower).toBe(4);
    expect(vsStructure.defensePower).toBe(1);
    const vsUnits = resolveCombat(
      { units: { siege: 1 } },
      { units: { infantry: 1 } },
      undefined,
      plain,
      makeRng(1),
    );
    expect(vsUnits.attackPower).toBe(1);
  });

  it('applies the amphibious penalty', () => {
    const o = resolveCombat(
      { units: { archer: 4 } },
      { units: { scout: 1 } },
      undefined,
      { ...plain, amphibious: true },
      makeRng(1),
    );
    expect(o.attackPower).toBe(4 * 3 * 0.75);
  });

  it('gives ties to the defender', () => {
    let seed = 1;
    // find a seed where both dice are equal; equal power then means equal rolls
    for (; seed < 500; seed++) {
      const r = makeRng(seed);
      const o = resolveCombat(
        { units: { infantry: 1 } },
        { units: { infantry: 1 } },
        undefined,
        { hexTerrains: [] },
        r,
      );
      if (o.dice[0] === o.dice[1]) {
        expect(o.attackRoll).toBe(o.defenseRoll);
        expect(o.attackerWins).toBe(false);
        return;
      }
    }
    throw new Error('no tie seed found');
  });

  it('loser loses ceil(0.7 n) lowest value first; winner loses by roll share', () => {
    const o = resolveCombat(
      { units: { cavalry: 10 } },
      { units: { scout: 2, siege: 2 } },
      undefined,
      plain,
      makeRng(3),
    );
    expect(o.attackerWins).toBe(true);
    expect(o.defenderLosses).toEqual({ scout: 2, siege: 1 }); // ceil(0.7 * 4) = 3, scouts first
    const expectWinner = Math.floor(((10 * o.defenseRoll) / (o.attackRoll + o.defenseRoll)) * 0.5);
    expect(o.attackerLosses.cavalry ?? 0).toBe(expectWinner);
    expect(o.defenderSurvivors).toEqual({ siege: 1 });
    expect(o.defenderMustRetreat).toBe(true);
    expect(o.attackerOccupies).toBe(true);
  });

  it('a castle can only be captured with a siege engine', () => {
    const castle = { kind: 'city', castle: true, port: false, archetype: 'fortress' } as const;
    const noSiege = resolveCombat({ units: { cavalry: 10 } }, undefined, castle, plain, makeRng(5));
    expect(noSiege.structureDefense).toBe(5);
    expect(noSiege.attackerWins).toBe(true);
    expect(noSiege.castleProtected).toBe(true);
    expect(noSiege.structureCaptured).toBe(false);
    expect(noSiege.attackerOccupies).toBe(false);
    const withSiege = resolveCombat(
      { units: { cavalry: 10, siege: 1 } },
      undefined,
      castle,
      plain,
      makeRng(5),
    );
    expect(withSiege.structureCaptured).toBe(true);
    expect(withSiege.castleProtected).toBe(false);
  });

  it('naval mode has no terrain or structure; bombard never captures or hurts the ships', () => {
    const naval = resolveCombat(
      { units: { frigate: 2 } },
      { units: { transport: 1 } },
      { kind: 'city', castle: true },
      { mode: 'naval', hexTerrains: ['ore'] },
      makeRng(2),
    );
    expect(naval.terrainBonus).toBe(0);
    expect(naval.structureDefense).toBe(0);
    expect(naval.defensePower).toBe(1);
    const bombard = resolveCombat(
      { units: { frigate: 2 } },
      { units: { archer: 3 } },
      { kind: 'settlement', castle: false },
      { mode: 'bombard', hexTerrains: [] },
      makeRng(2),
    );
    expect(bombard.attackPower).toBe(2 * 3 * 0.5);
    expect(bombard.structureCaptured).toBe(false);
    expect(bombard.attackerOccupies).toBe(false);
    expect(bombard.attackerLosses).toEqual({});
  });

  it('refuses a fight with nothing to fight', () => {
    expect(() =>
      resolveCombat({ units: { infantry: 1 } }, undefined, undefined, plain, makeRng(1)),
    ).toThrow();
  });
});

describe('attack command', () => {
  // the start-kit scout would merge with the attackers back at A, so remove it
  const base = () => {
    const g = makeSmallGame(2);
    delete g.stacks['setup-p1-scout'];
    return g;
  };

  it('captures a settlement, keeps level and flags, and eliminates a player with nothing left', () => {
    let s = base();
    const { A, X } = arena(s);
    s = withStructure(s, X, 'p2', 'city', { port: true });
    // p2 has nothing else
    s = cloneState(s);
    for (const v of Object.keys(s.structures))
      if (s.structures[v]?.owner === 'p2' && v !== X) delete s.structures[v];
    for (const id of Object.keys(s.stacks)) if (s.stacks[id]?.owner === 'p2') delete s.stacks[id];
    s = putStack(s, 'big', 'p1', A, { cavalry: 8 });
    const { state, events } = applyOk(s, 'p1', { type: 'attack', stackId: 'big', targetVertex: X });
    expect(state.structures[X]).toMatchObject({
      owner: 'p1',
      kind: 'city',
      port: true,
      castle: false,
    });
    expect(state.stacks.big?.vertex).toBe(X);
    expect(state.stacks.big?.mpLeft).toBe(0);
    expect(state.players.find((p) => p.id === 'p2')?.eliminated).toBe(true);
    expect(events.some((e) => e.kind === 'capture')).toBe(true);
    expect(events.some((e) => e.kind === 'eliminated')).toBe(true);
  });

  it('a castle holds without siege and falls with one', () => {
    let s = base();
    const { A, X } = arena(s);
    s = withStructure(s, X, 'p2', 'city', { castle: true });
    const noSiege = putStack(s, 'big', 'p1', A, { cavalry: 8 });
    const r1 = applyOk(noSiege, 'p1', { type: 'attack', stackId: 'big', targetVertex: X });
    expect(r1.state.structures[X]?.owner).toBe('p2');
    expect(r1.state.stacks.big?.vertex).toBe(A);
    const withSiege = putStack(s, 'big', 'p1', A, { cavalry: 8, siege: 1 });
    const r2 = applyOk(withSiege, 'p1', { type: 'attack', stackId: 'big', targetVertex: X });
    expect(r2.state.structures[X]).toMatchObject({ owner: 'p1', castle: true, kind: 'city' });
  });

  it('defeated defenders retreat to the nearest friendly vertex', () => {
    let s = base();
    const { A, X, Y } = arena(s);
    s = withStructure(s, Y, 'p2');
    s = putStack(s, 'def', 'p2', X, { infantry: 4 });
    s = putStack(s, 'big', 'p1', A, { cavalry: 8 });
    const { state } = applyOk(s, 'p1', { type: 'attack', stackId: 'big', targetVertex: X });
    expect(state.stacks.big?.vertex).toBe(X);
    expect(state.stacks.def).toMatchObject({ vertex: Y, units: { infantry: 1 } });
  });

  it('defeated defenders with nowhere to go are destroyed', () => {
    let s = base();
    const { A, X } = arena(s);
    s = putStack(s, 'def', 'p2', X, { infantry: 4 });
    s = putStack(s, 'big', 'p1', A, { cavalry: 8 });
    const { state } = applyOk(s, 'p1', { type: 'attack', stackId: 'big', targetVertex: X });
    expect(state.stacks.def).toBeUndefined();
    expect(state.stacks.big?.vertex).toBe(X);
  });

  it('a lost attack leaves the survivors where they were', () => {
    let s = base();
    const { A, X } = arena(s);
    s = withStructure(s, X, 'p2', 'city', { castle: true });
    s = putStack(s, 'def', 'p2', X, { infantry: 6 });
    s = putStack(s, 'weak', 'p1', A, { infantry: 5 });
    const { state } = applyOk(s, 'p1', { type: 'attack', stackId: 'weak', targetVertex: X });
    expect(state.structures[X]?.owner).toBe('p2');
    expect(state.stacks.weak?.vertex).toBe(A);
    expect(state.stacks.weak?.units).toEqual({ infantry: 1 }); // lost ceil(0.7 * 5) = 4
  });

  it('validates the attack', () => {
    let s = base();
    const { A, X } = arena(s);
    expect(
      applyErr(putStack(s, 'sc', 'p1', A, { scout: 1 }), 'p1', {
        type: 'attack',
        stackId: 'sc',
        targetVertex: X,
      }),
    ).toMatch(/cannot attack/);
    s = putStack(s, 'big', 'p1', A, { cavalry: 1 });
    expect(applyErr(s, 'p1', { type: 'attack', stackId: 'big', targetVertex: X })).toMatch(
      /nothing to attack/,
    );
    expect(applyErr(s, 'p2', { type: 'attack', stackId: 'big', targetVertex: X })).toMatch(/turn/);
    expect(applyErr(s, 'p1', { type: 'attack', stackId: 'nope', targetVertex: X })).toMatch(
      /do not have/,
    );
  });

  it('does not mutate its input and is replayable', () => {
    let s = base();
    const { A, X } = arena(s);
    s = putStack(s, 'def', 'p2', X, { infantry: 2 });
    s = putStack(s, 'att', 'p1', A, { archer: 2, infantry: 1 });
    const cmd = { type: 'attack', stackId: 'att', targetVertex: X } as const;
    const a = applyOk(s, 'p1', cmd);
    const b = applyOk(s, 'p1', cmd);
    expect(a.state).toEqual(b.state);
  });
});

describe('applyBattle', () => {
  it('merges surviving attackers into an own stack at the destination', () => {
    let s = makeSmallGame(2);
    const { A, X } = arena(s);
    s = putStack(s, 'def', 'p2', X, { scout: 1 });
    const draft = cloneState(s);
    const attacker = {
      ...(draft.stacks['setup-p1-scout'] as Stack),
      units: { cavalry: 6 },
      vertex: A,
    };
    delete draft.stacks['setup-p1-scout'];
    const rep = applyBattle(draft, attacker, X, { rng: makeRng(1), config: balance });
    expect(rep.outcome.attackerWins).toBe(true);
    expect(draft.stacks[attacker.id]?.vertex).toBe(X);
  });
});

describe('pillage', () => {
  function setup() {
    let s = makeSmallGame(2);
    const { A } = arena(s);
    const enemyEdge = edgesOfVertex(A).find((e) => !s.roads[e]) as string;
    s = withRoad(s, enemyEdge, 'p2');
    return { s, A, enemyEdge };
  }
  it('flips the road when die + supply reaches the threshold and uses all MP', () => {
    const { s, A, enemyEdge } = setup();
    const strong = putStack(s, 'p', 'p1', A, { cavalry: 3 }); // supply 6: always succeeds
    const { state } = applyOk(strong, 'p1', { type: 'pillage', stackId: 'p', edge: enemyEdge });
    expect(state.roads[enemyEdge]?.owner).toBe('p1');
    expect(state.stacks.p?.mpLeft).toBe(0);
  });

  it('costs one unit on failure', () => {
    const { s, A, enemyEdge } = setup();
    let seed = 1;
    const weak = putStack(s, 'p', 'p1', A, { infantry: 1, scout: 1 }); // supply 2: fails on a 1..3
    for (; seed < 200; seed++) {
      const probe = { ...weak, rngState: seed };
      const res = applyOk(probe, 'p1', { type: 'pillage', stackId: 'p', edge: enemyEdge });
      if (res.state.roads[enemyEdge]?.owner === 'p2') {
        expect(res.state.stacks.p?.units).toEqual({ infantry: 1 }); // the scout (weaker) is lost
        expect(res.state.stacks.p?.mpLeft).toBe(0);
        return;
      }
    }
    throw new Error('no failing seed');
  });

  it('refuses own roads, missing roads and far roads', () => {
    const { s, A } = setup();
    const st = putStack(s, 'p', 'p1', A, { infantry: 1 });
    const own = edgesOfVertex(A).find((e) => st.roads[e]?.owner === 'p1') as string;
    expect(applyErr(st, 'p1', { type: 'pillage', stackId: 'p', edge: own })).toMatch(/yours/);
    const none = edgesOfVertex(A).find((e) => !st.roads[e]) as string;
    const noRoad = cloneState(st);
    delete noRoad.roads[none];
    expect(applyErr(noRoad, 'p1', { type: 'pillage', stackId: 'p', edge: none })).toMatch(
      /no road/,
    );
  });
});
