import { describe, expect, it } from 'vitest';
import { buildView, computeVisible, updateKnowledge } from '../fog';
import { hexesOfVertex } from '../coords';
import { createInitialState } from '../state';
import { DEFAULT_SETTINGS } from '../protocol';
import { balance } from '../config';
import type { GameState, MapResult } from '../types';
import { discHexes, emptyState, vertexAt } from './stateBuilder';

const V = vertexAt(0, 0); // touches 0,0 1,0 0,1
const FAR = vertexAt(8, 0);

function base(): GameState {
  return emptyState(['a', 'b'], discHexes(14));
}

function visibleCount(s: GameState, pid = 'a'): number {
  return computeVisible(s, pid).size;
}

describe('vision radii', () => {
  it('settlement 2, city 3, castle 4, port +1', () => {
    const s = base();
    s.structures[V] = { owner: 'a', kind: 'settlement', port: false, castle: false };
    expect(visibleCount(s)).toBe(12);
    s.structures[V] = { owner: 'a', kind: 'city', port: false, castle: false };
    expect(visibleCount(s)).toBe(27);
    s.structures[V] = { owner: 'a', kind: 'city', port: false, castle: true };
    expect(visibleCount(s)).toBe(48);
    s.structures[V] = { owner: 'a', kind: 'settlement', port: true, castle: false };
    expect(visibleCount(s)).toBe(27);
  });
  it('units: scout 3, scout ship 4, others 2; best unit of a stack counts', () => {
    const s = base();
    const stack = (units: GameState['stacks'][string]['units']) => {
      s.stacks.x = { id: 'x', owner: 'a', vertex: V, units, mpLeft: 1, lastActedTurn: 0 };
      return visibleCount(s);
    };
    expect(stack({ scout: 1 })).toBe(27);
    expect(stack({ scoutShip: 1 })).toBe(48);
    expect(stack({ infantry: 1 })).toBe(12);
    expect(stack({ frigate: 1 })).toBe(12);
    expect(stack({ infantry: 2, scout: 1 })).toBe(27);
    expect(balance.units.scout.vision).toBe(3);
  });
  it('roads give no vision, enemies do not give vision to me, radius 1 is three hexes', () => {
    const s = base();
    s.roads[hexesOfVertex(V).slice(0, 2).join('|')] = { owner: 'a' };
    s.structures[FAR] = { owner: 'b', kind: 'city', port: false, castle: false };
    expect(visibleCount(s)).toBe(0);
  });
  it('fog:false shows the whole map', () => {
    const s = emptyState(['a', 'b'], discHexes(3), false);
    const v = buildView(s, 'a');
    expect(Object.keys(v.explored)).toHaveLength(Object.keys(s.hexes).length);
    expect(Object.values(v.explored).every((h) => h.visible)).toBe(true);
  });
});

describe('explored memory and views', () => {
  it('unexplored hexes send nothing; explored ones are remembered dimmed', () => {
    let s = base();
    s.stacks.x = {
      id: 'x',
      owner: 'a',
      vertex: V,
      units: { infantry: 1 },
      mpLeft: 1,
      lastActedTurn: 0,
    };
    s = updateKnowledge(s);
    expect(Object.keys(buildView(s, 'a').explored)).toHaveLength(12);
    expect(Object.keys(buildView(s, 'b').explored)).toHaveLength(0);
    s.stacks.x!.vertex = FAR;
    s = updateKnowledge(s);
    const view = buildView(s, 'a');
    expect(Object.keys(view.explored)).toHaveLength(24);
    expect(Object.values(view.explored).filter((h) => h.visible)).toHaveLength(12);
  });
  it('buildView is correct without updateKnowledge (current visibility is unioned)', () => {
    const s = base();
    s.stacks.x = {
      id: 'x',
      owner: 'a',
      vertex: V,
      units: { infantry: 1 },
      mpLeft: 1,
      lastActedTurn: 0,
    };
    expect(Object.keys(buildView(s, 'a').explored)).toHaveLength(12);
    expect(s.knowledge.a?.explored).toHaveLength(0); // input untouched
  });
  it('the view has no seed and no rng state', () => {
    const view = buildView(base(), 'a');
    expect(view.settings).not.toHaveProperty('seed');
    expect(JSON.stringify(view)).not.toMatch(/987654321|424242424|rngState/);
  });
  it('during setup a player sees their home island and its coast; once the game runs they must scout it', () => {
    const hexes = discHexes(5, 'sea');
    hexes['0,0'] = { q: 0, r: 0, terrain: 'wood', number: 5, island: 4 };
    const s = emptyState(['a', 'b'], hexes);
    s.players[0]!.homeIsland = 4;
    s.turn.phase = 'setup';
    const a = buildView(s, 'a');
    expect(a.explored['0,0']?.terrain).toBe('wood');
    expect(a.explored['1,0']?.terrain).toBe('sea');
    expect(Object.keys(a.explored)).toHaveLength(7);
    expect(Object.keys(buildView(s, 'b').explored)).toHaveLength(0);
    // after setup the island is no longer revealed for free
    s.turn.phase = 'roll';
    expect(Object.keys(buildView(s, 'a').explored)).toHaveLength(0);
  });
});

describe('ghosts', () => {
  it('remembers a structure after vision is lost, flags it by seenAtRev, drops it when it is gone', () => {
    let s = base();
    s.structures[FAR] = { owner: 'b', kind: 'city', port: true, castle: false };
    s.stacks.scout = {
      id: 'scout',
      owner: 'a',
      vertex: FAR,
      units: { scout: 1 },
      mpLeft: 0,
      lastActedTurn: 0,
    };
    s.rev = 5;
    s = updateKnowledge(s);
    let view = buildView(s, 'a');
    expect(view.structures[FAR]?.kind).toBe('city');
    expect(view.ghosts[FAR]).toBeUndefined();

    s.stacks.scout!.vertex = V; // scout walks away
    s.rev = 6;
    s = updateKnowledge(s);
    view = buildView(s, 'a');
    expect(view.structures[FAR]).toBeUndefined();
    expect(view.ghosts[FAR]).toMatchObject({
      owner: 'b',
      kind: 'city',
      level: 3,
      seenAtRev: 5,
      port: true,
    });

    delete s.structures[FAR]; // destroyed while unseen: ghost stays (stale)
    s.rev = 7;
    s = updateKnowledge(s);
    expect(buildView(s, 'a').ghosts[FAR]).toBeDefined();

    s.stacks.scout!.vertex = FAR; // seen again: ghost invalidated
    s = updateKnowledge(s);
    expect(buildView(s, 'a').ghosts[FAR]).toBeUndefined();
  });
  it('enemy stacks become stack ghosts; their ids and mp stay hidden', () => {
    let s = base();
    s.stacks.e = {
      id: 'e',
      owner: 'b',
      vertex: FAR,
      units: { archer: 2 },
      mpLeft: 2,
      lastActedTurn: 1,
    };
    s.stacks.me = {
      id: 'me',
      owner: 'a',
      vertex: FAR,
      units: { scout: 1 },
      mpLeft: 4,
      lastActedTurn: 1,
    };
    s = updateKnowledge(s);
    const live = buildView(s, 'a');
    expect(live.stacks.e).toEqual({ id: 'e', owner: 'b', vertex: FAR, units: { archer: 2 } });
    expect(live.stacks.me?.mpLeft).toBe(4);
    s.stacks.me!.vertex = V;
    s = updateKnowledge(s);
    const view = buildView(s, 'a');
    expect(view.stacks.e).toBeUndefined();
    expect(view.ghosts[FAR]).toMatchObject({ kind: 'stack', level: 2, owner: 'b' });
    expect(JSON.stringify(view.ghosts)).not.toContain('"e"');
  });
});

describe('beacons', () => {
  it('reveal the vertex, owner and touching hexes to everyone; live only inside vision', () => {
    let s = base();
    s.structures[FAR] = { owner: 'b', kind: 'settlement', port: false, castle: false };
    s.structures[vertexAt(-6, 0)] = { owner: 'b', kind: 'settlement', port: false, castle: false }; // second one
    s.beacons.b = FAR;
    s = updateKnowledge(s);
    const view = buildView(s, 'a');
    expect(view.beacons.b).toBe(FAR);
    expect(Object.keys(view.explored).sort()).toEqual(hexesOfVertex(FAR).sort());
    expect(view.explored[hexesOfVertex(FAR)[0] as string]?.visible).toBe(false);
    expect(view.structures[FAR]).toBeUndefined();
    expect(view.ghosts[FAR]).toMatchObject({ owner: 'b', kind: 'settlement' });
    expect(view.ghosts[vertexAt(-6, 0)]).toBeUndefined();
    expect(JSON.stringify(view)).not.toContain(vertexAt(-6, 0));
    // moving a stack next to it makes it live
    s.stacks.x = {
      id: 'x',
      owner: 'a',
      vertex: FAR,
      units: { infantry: 1 },
      mpLeft: 1,
      lastActedTurn: 0,
    };
    const near = buildView(s, 'a');
    expect(near.structures[FAR]?.owner).toBe('b');
    expect(near.ghosts[FAR]).toBeUndefined();
  });
});

describe('log filtering', () => {
  it('keeps public lines, own lines and lines that were seen when they happened', () => {
    let s = base();
    s.stacks.x = {
      id: 'x',
      owner: 'a',
      vertex: V,
      units: { infantry: 1 },
      mpLeft: 1,
      lastActedTurn: 0,
    };
    s.log = [
      { id: 1, rev: 1, kind: 'roll', text: 'roll', public: true },
      { id: 2, rev: 1, kind: 'build', text: 'near', actor: 'b', at: [V], public: false },
      { id: 3, rev: 1, kind: 'build', text: 'far', actor: 'b', at: [FAR], public: false },
      { id: 4, rev: 1, kind: 'secret', text: 'steal', actor: 'b', public: false },
      { id: 5, rev: 1, kind: 'mine', text: 'mine', actor: 'a', public: false },
    ];
    s = updateKnowledge(s);
    s.stacks.x!.vertex = FAR; // later the far place becomes visible: old event stays hidden
    s = updateKnowledge(s);
    expect(buildView(s, 'a').log.map((e) => e.id)).toEqual([1, 2, 5]);
    expect(buildView(s, 'b').log.map((e) => e.id)).toEqual([1, 2, 3, 4]);
  });
  it('public totals: scoreboard has vp and card counts only', () => {
    const s = base();
    s.players[1]!.hand = { ore: 3, wood: 1 };
    s.structures[FAR] = { owner: 'b', kind: 'city', port: false, castle: false };
    const view = buildView(s, 'a');
    expect(view.players[1]).toMatchObject({ id: 'b', vp: 2, cardCount: 4 });
    expect(Object.keys(view.players[1]!).sort()).toEqual(
      [
        'cardCount',
        'colour',
        'connected',
        'devCardCount',
        'homeIsland',
        'id',
        'idle',
        'name',
        'vp',
      ].sort(),
    );
  });
});

describe('createInitialState rngSeed', () => {
  const map: MapResult = {
    hexes: { '0,0': { q: 0, r: 0, terrain: 'wood', number: 6, island: 0 } },
    homeIslands: [{ island: 0, hexes: ['0,0'] }],
  };
  it('seeds rngState independently of the map seed', () => {
    const s = createInitialState({
      id: 'g',
      seed: 5,
      rngSeed: 99,
      settings: { ...DEFAULT_SETTINGS, seed: 5 },
      players: [{ id: 'a', name: 'A' }],
      map,
    });
    expect(s.seed).toBe(5);
    expect(s.rngState).toBe(99);
  });
});
