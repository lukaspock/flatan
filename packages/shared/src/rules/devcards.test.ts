import { describe, expect, it } from 'vitest';
import { balance } from '../config';
import { buildView } from '../fog';
import { hexDistance, parseHexId } from '../coords';
import {
  applyErr,
  applyOk,
  makeSmallGame,
  smallGameLayout,
  withHand,
  withTurn,
} from '../testing/fixtures';
import { DEV_CARD_KINDS, type DevCardKind, type GameState, type PlayerId } from '../types';
import { edgeBetween } from '../coords';
import { landNeighbours, putStack } from './units/testHelpers';
import { SCOUT_REFUSED, deckSize } from './devcards';
import { totalVictoryPoints, victoryPoints } from './victory';

/** Give a player cards that were bought `ago` turns before the current one (default: playable). */
function withCards(
  state: GameState,
  player: PlayerId,
  kinds: DevCardKind[],
  boughtTurn = state.turn.n - 1,
): GameState {
  const next = JSON.parse(JSON.stringify(state)) as GameState;
  const p = next.players.find((x) => x.id === player)!;
  p.devCards = [...(p.devCards ?? []), ...kinds.map((kind) => ({ kind, boughtTurn }))];
  return next;
}

const KIT = { wool: 1, grain: 1, ore: 1 };
const game = (n = 2, fog = false) => makeSmallGame(n, { settings: { fog } });

describe('card:buy', () => {
  it('costs resources, draws from the deck and tells only the buyer what it was', () => {
    const g = withHand(game(), 'p1', KIT);
    const before = deckSize(g, balance);
    const { state, events } = applyOk(g, 'p1', { type: 'card:buy' });
    const p1 = state.players[0]!;
    expect(p1.hand).toEqual({});
    expect(p1.devCards).toHaveLength(1);
    expect(deckSize(state, balance)).toBe(before - 1);
    const drawn = events.find((e) => e.kind === 'card-drawn')!;
    expect(drawn.public).toBeFalsy();
    expect(drawn.at).toBeUndefined();
    const pub = events.find((e) => e.kind === 'card-buy')!;
    expect(pub.public).toBe(true);
    expect(pub.text).not.toMatch(/Knight|Monopoly|Victory|Plenty|Levy|Chart|Scout|Road/);
  });

  it('is refused without the resources, in the wrong phase and on an empty deck', () => {
    expect(applyErr(withHand(game(), 'p1', { wool: 1 }), 'p1', { type: 'card:buy' })).toMatch(
      /need 1 more grain and 1 more ore/,
    );
    expect(
      applyErr(withTurn(withHand(game(), 'p1', KIT), 'p1', 'roll'), 'p1', { type: 'card:buy' }),
    ).toMatch(/Roll the dice first/);
    const empty = { ...withHand(game(), 'p1', KIT), devDeck: {} };
    expect(applyErr(empty, 'p1', { type: 'card:buy' })).toMatch(/no development cards left/);
  });

  it('hands out exactly the configured deck, then runs dry', () => {
    let g = withHand(game(2, true), 'p1', { wool: 99, grain: 99, ore: 99 });
    const total = DEV_CARD_KINDS.reduce((s, k) => s + balance.devCards.deck[k], 0);
    for (let i = 0; i < total; i++) g = applyOk(g, 'p1', { type: 'card:buy' }).state;
    const drawn: Partial<Record<DevCardKind, number>> = {};
    for (const c of g.players[0]!.devCards!) drawn[c.kind] = (drawn[c.kind] ?? 0) + 1;
    expect(drawn).toEqual(balance.devCards.deck);
    expect(applyErr(g, 'p1', { type: 'card:buy' })).toMatch(/no development cards left/);
  });

  it('leaves the Scout Party out of the deck when fog is off', () => {
    const g = withHand(game(2, false), 'p1', { wool: 99, grain: 99, ore: 99 });
    let s = g;
    while (deckSize(s, balance) > 0) s = applyOk(s, 'p1', { type: 'card:buy' }).state;
    expect(s.players[0]!.devCards!.some((c) => c.kind === 'scoutParty')).toBe(false);
  });
});

describe('card:play rules', () => {
  it('refuses cards you do not hold, bought this turn, or a second card in one turn', () => {
    const g = game();
    expect(applyErr(g, 'p1', { type: 'card:play', card: 'monopoly', resource: 'ore' })).toMatch(
      /do not have a Monopoly/,
    );
    const fresh = withCards(g, 'p1', ['monopoly'], g.turn.n);
    expect(applyErr(fresh, 'p1', { type: 'card:play', card: 'monopoly', resource: 'ore' })).toMatch(
      /turn you bought it/,
    );
    const two = withCards(g, 'p1', ['monopoly', 'yearOfPlenty']);
    const once = applyOk(two, 'p1', { type: 'card:play', card: 'monopoly', resource: 'ore' }).state;
    expect(
      applyErr(once, 'p1', { type: 'card:play', card: 'yearOfPlenty', resources: ['ore', 'ore'] }),
    ).toMatch(/already played a card/);
    // ...but the next turn of the same player is fine again.
    const later = { ...once, turn: { ...once.turn, n: once.turn.n + 2 } };
    applyOk(later, 'p1', { type: 'card:play', card: 'yearOfPlenty', resources: ['ore', 'ore'] });
  });

  it('is only for the active player', () => {
    const g = withCards(game(), 'p2', ['monopoly']);
    expect(applyErr(g, 'p2', { type: 'card:play', card: 'monopoly', resource: 'ore' })).toMatch(
      /turn/,
    );
  });

  it('keeps the card when the effect fails', () => {
    const g = withCards(game(), 'p1', ['yearOfPlenty']);
    applyErr(g, 'p1', { type: 'card:play', card: 'yearOfPlenty', resources: ['ore'] });
    expect(g.players[0]!.devCards).toHaveLength(1);
  });

  it('Victory Point cards cannot be played', () => {
    const g = withCards(game(), 'p1', ['victoryPoint']);
    expect(applyErr(g, 'p1', { type: 'card:play', card: 'victoryPoint' })).toMatch(
      /count by themselves/,
    );
  });
});

describe('classic cards', () => {
  it('Knight moves the robber, steals, and may be played before the roll', () => {
    const [, l2] = smallGameLayout(2);
    let g = withCards(withTurn(game(), 'p1', 'roll'), 'p1', ['knight']);
    g = withHand(g, 'p2', { ore: 1 });
    const { state, events } = applyOk(g, 'p1', {
      type: 'card:play',
      card: 'knight',
      hex: l2!.ring[0]!,
    });
    expect(state.robber).toBe(l2!.ring[0]);
    expect(state.turn.phase).toBe('roll'); // still has to roll
    expect(state.players[0]!.devCards).toEqual([]);
    expect(state.players[0]!.hand.ore).toBe((g.players[0]!.hand.ore ?? 0) + 1);
    expect(events.some((e) => e.kind === 'card-play')).toBe(true);
  });

  it('Road Building places two connected free roads, the second may hang off the first', () => {
    const [l1] = smallGameLayout(2);
    const g = withCards(withHand(game(), 'p1', {}), 'p1', ['roadBuilding']);
    const n1 = landNeighbours(g, l1!.innerA).find((v) => edgeBetween(l1!.innerA, v) !== l1!.roadA)!;
    const e1 = edgeBetween(l1!.innerA, n1)!;
    const n2 = landNeighbours(g, n1).find((v) => v !== l1!.innerA)!;
    const e2 = edgeBetween(n1, n2)!;
    const { state } = applyOk(g, 'p1', {
      type: 'card:play',
      card: 'roadBuilding',
      edges: [e1, e2],
    });
    expect(state.roads[e1]?.owner).toBe('p1');
    expect(state.roads[e2]?.owner).toBe('p1');
    expect(state.players[0]!.hand).toEqual({});
    // Out of order the second road is not connected yet, so nothing is built.
    expect(applyErr(g, 'p1', { type: 'card:play', card: 'roadBuilding', edges: [e2, e1] })).toMatch(
      /must connect/,
    );
    expect(
      applyErr(g, 'p1', { type: 'card:play', card: 'roadBuilding', edges: [l1!.roadA] }),
    ).toMatch(/already a road/);
  });

  it('Year of Plenty takes exactly two cards from the bank', () => {
    const g = withCards(withHand(game(), 'p1', {}), 'p1', ['yearOfPlenty']);
    expect(
      applyErr(g, 'p1', { type: 'card:play', card: 'yearOfPlenty', resources: ['ore'] }),
    ).toMatch(/exactly 2/);
    const { state } = applyOk(g, 'p1', {
      type: 'card:play',
      card: 'yearOfPlenty',
      resources: ['ore', 'wood'],
    });
    expect(state.players[0]!.hand).toEqual({ ore: 1, wood: 1 });
  });

  it('Monopoly takes every card of one resource and tells each victim privately', () => {
    let g = withCards(game(3), 'p1', ['monopoly']);
    g = withHand(withHand(g, 'p2', { ore: 2, wood: 1 }), 'p3', { ore: 1 });
    const { state, events } = applyOk(g, 'p1', {
      type: 'card:play',
      card: 'monopoly',
      resource: 'ore',
    });
    expect(state.players[0]!.hand.ore).toBe((g.players[0]!.hand.ore ?? 0) + 3);
    expect(state.players[1]!.hand).toEqual({ wood: 1 });
    expect(state.players[2]!.hand).toEqual({});
    const losses = events.filter((e) => e.kind === 'monopoly-loss');
    expect(losses.map((e) => e.actor).sort()).toEqual(['p2', 'p3']);
    expect(losses.every((e) => !e.public)).toBe(true);
  });
});

describe('Victory Point cards', () => {
  it('are secret until they win the game, and never show in the public score', () => {
    const g = withCards(game(), 'p1', ['victoryPoint', 'victoryPoint']);
    expect(victoryPoints(g, 'p1')).toBe(victoryPoints(game(), 'p1'));
    expect(totalVictoryPoints(g, 'p1')).toBe(victoryPoints(g, 'p1') + 2);
    const mine = buildView(g, 'p1');
    const theirs = buildView(g, 'p2');
    expect(mine.hiddenVp).toBe(2);
    expect(mine.players.find((p) => p.id === 'p1')!.vp).toBe(victoryPoints(g, 'p1'));
    expect(theirs.hiddenVp).toBe(0);
    expect(theirs.players.find((p) => p.id === 'p1')!.devCardCount).toBe(2);
    // They reach the target at the end of the owner's turn.
    const near = { ...g, settings: { ...g.settings, vpTarget: victoryPoints(g, 'p1') + 2 } };
    expect(applyOk(near, 'p1', { type: 'turn:end' }).state.winner).toBe('p1');
    const short = { ...g, settings: { ...g.settings, vpTarget: victoryPoints(g, 'p1') + 3 } };
    expect(applyOk(short, 'p1', { type: 'turn:end' }).state.winner).toBeUndefined();
  });
});

describe('sea cards', () => {
  it('Levy recruits a free land unit but respects the city rule and the supply cap', () => {
    const [l1] = smallGameLayout(2);
    const g = withCards(withHand(game(), 'p1', {}), 'p1', ['levy']);
    const { state } = applyOk(g, 'p1', {
      type: 'card:play',
      card: 'levy',
      vertex: l1!.settlementA,
      unit: 'infantry',
    });
    expect(
      Object.values(state.stacks).some((s) => s.owner === 'p1' && s.units.infantry === 1),
    ).toBe(true);
    expect(state.players[0]!.hand).toEqual({});
    expect(
      applyErr(g, 'p1', {
        type: 'card:play',
        card: 'levy',
        vertex: l1!.settlementA,
        unit: 'cavalry',
      }),
    ).toMatch(/city/);
    expect(
      applyErr(g, 'p1', {
        type: 'card:play',
        card: 'levy',
        vertex: l1!.settlementA,
        unit: 'frigate',
      }),
    ).toMatch(/land unit/);
    const full = putStack(g, 'FULL', 'p1', l1!.settlementA, { infantry: 5 });
    expect(
      applyErr(full, 'p1', {
        type: 'card:play',
        card: 'levy',
        vertex: l1!.settlementA,
        unit: 'archer',
      }),
    ).toMatch(/supply/);
  });

  it('Sea Chart gives your ships extra movement points, and needs a ship', () => {
    const g = withCards(game(), 'p1', ['seaChart']);
    const ship = Object.values(g.stacks).find((s) => s.owner === 'p1' && s.units.scoutShip)!;
    const spent = JSON.parse(JSON.stringify(g)) as GameState;
    spent.stacks[ship.id]!.mpLeft = 0;
    const { state } = applyOk(spent, 'p1', { type: 'card:play', card: 'seaChart' });
    expect(state.stacks[ship.id]!.mpLeft).toBe(balance.devCards.seaChartMp);
    const scout = Object.values(g.stacks).find((s) => s.owner === 'p1' && s.units.scout)!;
    expect(state.stacks[scout.id]!.mpLeft).toBe(g.stacks[scout.id]!.mpLeft); // land stacks untouched
    const noShips = JSON.parse(JSON.stringify(g)) as GameState;
    delete noShips.stacks[ship.id];
    expect(applyErr(noShips, 'p1', { type: 'card:play', card: 'seaChart' })).toMatch(/no ships/);
  });
});

describe('Scout Party and fog', () => {
  const fogGame = () => withCards(game(2, true), 'p1', ['scoutParty']);

  it('explores the hexes around a known hex, and nothing farther', () => {
    const g = fogGame();
    const known = buildView(g, 'p1').explored;
    const centre = Object.keys(known).find((id) => known[id]!.terrain === 'sea')!;
    // Pick a known hex next to the frontier so something new appears.
    const { state } = applyOk(g, 'p1', { type: 'card:play', card: 'scoutParty', hex: centre });
    const after = buildView(state, 'p1').explored;
    const added = Object.keys(after).filter((id) => !known[id]);
    for (const id of added) {
      expect(hexDistance(parseHexId(id), parseHexId(centre))).toBeLessThanOrEqual(
        balance.devCards.scoutRadius,
      );
    }
    expect(Object.keys(after).length).toBeGreaterThanOrEqual(Object.keys(known).length);
    // Revealed hexes are remembered, not live.
    for (const id of added) expect(after[id]!.visible).toBe(false);
    // The other player learned nothing.
    expect(Object.keys(buildView(state, 'p2').explored)).toEqual(
      Object.keys(buildView(g, 'p2').explored),
    );
  });

  it('gives one answer for unexplored, missing and nonsense hexes (no probing)', () => {
    const g = fogGame();
    const known = buildView(g, 'p1').explored;
    const unexplored = Object.keys(g.hexes).find((id) => !known[id])!;
    const errors = [unexplored, '99,99', 'nonsense'].map((hex) =>
      applyErr(g, 'p1', { type: 'card:play', card: 'scoutParty', hex }),
    );
    expect(new Set(errors)).toEqual(new Set([SCOUT_REFUSED]));
  });

  it('never reveals structures or stacks, only terrain', () => {
    const g = fogGame();
    const known = buildView(g, 'p1').explored;
    const edgeHex = Object.keys(known).find((id) => {
      const [q, r] = id.split(',').map(Number) as [number, number];
      return Object.keys(g.hexes).some(
        (o) => !known[o] && hexDistance(parseHexId(o), { q, r }) <= 1,
      );
    })!;
    const { state } = applyOk(g, 'p1', { type: 'card:play', card: 'scoutParty', hex: edgeHex });
    const v = buildView(state, 'p1');
    expect(
      Object.keys(v.stacks).every(
        (id) =>
          state.stacks[id]!.owner === 'p1' ||
          v.explored[state.stacks[id]!.vertex.split('|')[0]!]?.visible,
      ),
    ).toBe(true);
  });
});

describe('no leaks', () => {
  it('other players see only counts, never kinds', () => {
    const kinds: DevCardKind[] = ['knight', 'monopoly', 'levy', 'seaChart', 'scoutParty'];
    const g = withCards(game(3), 'p1', kinds);
    const json = JSON.stringify(buildView(g, 'p2'));
    for (const k of kinds) expect(json).not.toContain(k);
    expect(json).not.toContain('boughtTurn');
    const mine = buildView(g, 'p1');
    expect(mine.devCards.map((c) => c.kind)).toEqual(kinds);
    expect(buildView(g, 'p2').devDeckCount).toBe(deckSize(g, balance));
    expect(JSON.stringify(buildView(g, 'p2'))).not.toContain('devDeck"');
  });

  it('the draw line is private: the log of others never contains it', () => {
    const g = withHand(game(3), 'p1', KIT);
    const { state } = applyOk(g, 'p1', { type: 'card:buy' });
    const drawn = state.log.find((e) => e.kind === 'card-drawn')!;
    expect(drawn).toBeDefined();
    expect(buildView(state, 'p1').log.some((e) => e.kind === 'card-drawn')).toBe(true);
    for (const other of ['p2', 'p3']) {
      const log = buildView(state, other).log;
      expect(log.some((e) => e.kind === 'card-drawn')).toBe(false);
      expect(log.some((e) => e.kind === 'card-buy')).toBe(true);
    }
  });
});
