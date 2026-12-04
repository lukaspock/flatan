import { describe, expect, it } from 'vitest';
import { buildView, updateKnowledge } from '../fog';
import { edgesOfVertex, hexCorners, neighbourVertices, edgeBetween } from '../coords';
import { discHexes, emptyState, vertexAt } from '../fog/stateBuilder';
import { legalActions, registerLegalProvider } from './legal';
import type { GameState } from '../types';

function game(): GameState {
  const s = emptyState(['a', 'b'], discHexes(8));
  s.players[0]!.hand = { wood: 1, brick: 1, wool: 1, grain: 1 };
  return s;
}
const H = vertexAt(0, 0);
const types = (s: GameState, sel: Parameters<typeof legalActions>[1], pid = 'a') =>
  legalActions(buildView(updateKnowledge(s), pid), sel);

describe('legalActions', () => {
  it('offers roll only to the active player in the roll phase', () => {
    const s = game();
    s.turn.phase = 'roll';
    expect(types(s, null).map((a) => [a.command.type, a.enabled])).toEqual([['turn:roll', true]]);
    expect(types(s, null, 'b')[0]).toMatchObject({
      enabled: false,
      reason: 'It is not your turn.',
    });
  });

  it('upgrade to city: enabled only when affordable, with a reason otherwise', () => {
    const s = game();
    s.structures[H] = {
      owner: 'a',
      kind: 'village',
      archetype: 'trade',
      port: false,
      castle: false,
    };
    const poor = types(s, { kind: 'vertex', id: H }).find((a) => a.command.type === 'upgrade:city');
    expect(poor).toMatchObject({ enabled: false, reason: 'You need 1 more grain and 3 more ore.' });
    s.players[0]!.hand = { grain: 2, ore: 3 };
    const rich = types(s, { kind: 'vertex', id: H }).find((a) => a.command.type === 'upgrade:city');
    expect(rich?.enabled).toBe(true);
  });

  it('settlements need an own road, the distance rule and are never offered on enemy pieces', () => {
    const s = game();
    const next = neighbourVertices(H)[0]!;
    const far = neighbourVertices(next).find((v) => v !== H)!;
    s.structures[H] = { owner: 'a', kind: 'settlement', port: false, castle: false };
    s.roads[edgeBetween(H, next)!] = { owner: 'a' };
    s.roads[edgeBetween(next, far)!] = { owner: 'a' };
    const sel = (id: string) => ({ kind: 'vertex' as const, id });
    expect(types(s, sel(next)).some((a) => a.command.type === 'build:settlement')).toBe(false); // too close
    expect(types(s, sel(far)).some((a) => a.command.type === 'build:settlement')).toBe(true);
  });

  it('roads connect to own network', () => {
    const s = game();
    s.structures[H] = { owner: 'a', kind: 'settlement', port: false, castle: false };
    const [e1, e2] = edgesOfVertex(H);
    s.roads[e1!] = { owner: 'a' };
    expect(types(s, { kind: 'edge', id: e2! })[0]).toMatchObject({
      command: { type: 'build:road' },
      enabled: true,
    });
    const lonely = edgesOfVertex(vertexAt(5, 0))[0]!;
    expect(types(s, { kind: 'edge', id: lonely })).toEqual([]);
  });

  it('recruit options follow structure level and affordability', () => {
    const s = game();
    s.structures[H] = { owner: 'a', kind: 'settlement', port: false, castle: false };
    s.players[0]!.hand = { grain: 1, wool: 1 }; // infantry yes, archer (needs wood) no
    const opts = types(s, { kind: 'vertex', id: H }).filter((a) => a.command.type === 'recruit');
    expect(opts.map((a) => (a.command as { unit: string }).unit)).toEqual([
      'scout',
      'infantry',
      'archer',
    ]);
    expect(opts.find((a) => a.label === 'Recruit infantry')?.enabled).toBe(true);
    expect(opts.find((a) => a.label === 'Recruit archer')?.enabled).toBe(false);
    s.structures[H] = { owner: 'a', kind: 'city', port: true, castle: false };
    const all = types(s, { kind: 'vertex', id: H }).filter((a) => a.command.type === 'recruit');
    expect(all).toHaveLength(10);
  });

  it('stack moves respect movement points and attack targets are adjacent enemies', () => {
    const s = game();
    s.stacks.x = {
      id: 'x',
      owner: 'a',
      vertex: H,
      units: { infantry: 1 },
      mpLeft: 2,
      lastActedTurn: 0,
    };
    const enemy = neighbourVertices(H)[0]!;
    s.stacks.e = {
      id: 'e',
      owner: 'b',
      vertex: enemy,
      units: { archer: 1 },
      mpLeft: 0,
      lastActedTurn: 0,
    };
    const acts = types(s, { kind: 'stack', id: 'x' });
    const moves = acts.filter((a) => a.command.type === 'move');
    expect(moves.length).toBeGreaterThan(3);
    for (const m of moves) {
      const path = (m.command as { path: string[] }).path;
      expect(path.length).toBeLessThanOrEqual(2);
      expect(path).not.toContain(enemy);
    }
    expect(acts.find((a) => a.command.type === 'attack')?.command).toMatchObject({
      targetVertex: enemy,
    });
    expect(types(s, { kind: 'stack', id: 'e' })).toEqual([]); // not mine
    s.stacks.x!.mpLeft = 0;
    expect(types(s, { kind: 'stack', id: 'x' }).filter((a) => a.command.type === 'move')).toEqual(
      [],
    );
  });

  it('ships stay on sea edges; land stacks stay off pure sea', () => {
    const hexes = discHexes(6, 'sea');
    hexes['0,0'] = { q: 0, r: 0, terrain: 'wood', number: 4, island: 0 };
    const s = emptyState(['a'], hexes);
    s.players[0]!.homeIsland = 0;
    const coast = hexCorners({ q: 0, r: 0 })[0]!;
    s.stacks.ship = {
      id: 'ship',
      owner: 'a',
      vertex: coast,
      units: { scoutShip: 1 },
      mpLeft: 8,
      lastActedTurn: 0,
    };
    s.stacks.walker = {
      id: 'walker',
      owner: 'a',
      vertex: coast,
      units: { infantry: 1 },
      mpLeft: 2,
      lastActedTurn: 0,
    };
    const view = buildView(updateKnowledge(s), 'a');
    const shipMoves = legalActions(view, { kind: 'stack', id: 'ship' }).length;
    const landMoves = legalActions(view, { kind: 'stack', id: 'walker' }).length;
    expect(shipMoves).toBeGreaterThan(landMoves);
    expect(landMoves).toBeGreaterThan(0);
  });

  it('setup: place settlements on known land, then the road next to the last settlement', () => {
    const s = game();
    s.turn.phase = 'setup';
    s.setup = { order: ['a', 'b', 'b', 'a'], step: 0, sub: 'settlement' };
    s.players[0]!.homeIsland = 0;
    s.players[1]!.homeIsland = 0;
    const acts = types(s, { kind: 'vertex', id: H });
    expect(acts[0]).toMatchObject({ command: { type: 'setup:place', vertex: H }, enabled: true });
    expect(types(s, { kind: 'vertex', id: H }, 'b')[0]?.enabled).toBe(false);
  });

  it('provider registry accepts extra features', () => {
    registerLegalProvider('test-extra', ({ selection }) =>
      selection?.kind === 'hex'
        ? [{ command: { type: 'chat', text: 'hi' }, label: 'extra', enabled: true }]
        : [],
    );
    const view = buildView(updateKnowledge(game()), 'a');
    expect(legalActions(view, { kind: 'hex', id: '0,0' }).map((a) => a.label)).toContain('extra');
  });
});
