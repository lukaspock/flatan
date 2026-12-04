import { describe, expect, it } from 'vitest';
import { bagTotal } from '../bag';
import { verticesOfHex } from '../coords';
import {
  applyErr,
  applyOk,
  giveCards,
  makeSetupGame,
  makeSmallGame,
  seedForRoll,
  smallGameLayout,
  withHand,
  withStructure,
  withTurn,
} from '../testing/fixtures';
import { productionFor } from './production';
import { robberVictims } from './robber';
import type { GameState } from '../types';

const [A, B] = smallGameLayout(2) as [
  ReturnType<typeof smallGameLayout>[number],
  ReturnType<typeof smallGameLayout>[number],
];
const WOOD6 = A.ring[0] as string; // "1,0": wood, number 6, touches p1's first settlement

function rolling(total: number, state: GameState = makeSmallGame(2, { phase: 'roll' })): GameState {
  return { ...state, rngState: seedForRoll(total) };
}

describe('turn:roll', () => {
  it('must be the active player in the roll phase', () => {
    expect(applyErr(makeSmallGame(2, { phase: 'roll' }), 'p2', { type: 'turn:roll' })).toMatch(
      /Ann/,
    );
    expect(applyErr(makeSmallGame(2), 'p1', { type: 'turn:roll' })).toMatch(/already rolled/);
    expect(applyErr(makeSetupGame(), 'p1', { type: 'turn:roll' })).toMatch(/setup/);
  });

  it('rolls two dice with the seeded rng and moves on to the main phase', () => {
    const { state, events } = applyOk(rolling(6), 'p1', { type: 'turn:roll' });
    expect(state.lastRoll?.total).toBe(6);
    expect(state.lastRoll?.dice[0]).toBeGreaterThanOrEqual(1);
    expect(state.turn.phase).toBe('main');
    expect(events[0]).toMatchObject({ kind: 'roll', public: true });
    // deterministic: same seed, same roll
    expect(applyOk(rolling(6), 'p1', { type: 'turn:roll' }).state.lastRoll).toEqual(state.lastRoll);
  });

  it('advances the rng state so the next roll differs from a repeat of the seed', () => {
    const { state } = applyOk(rolling(6), 'p1', { type: 'turn:roll' });
    expect(state.rngState).not.toBe(seedForRoll(6));
  });
});

describe('production', () => {
  it('pays 1 per settlement on a hex with the rolled number', () => {
    const { state, events } = applyOk(rolling(6), 'p1', { type: 'turn:roll' });
    expect(state.players[0]?.hand).toEqual({ wood: 2, brick: 1, wool: 1, grain: 1 });
    expect(state.players[1]?.hand).toEqual({ wood: 2, brick: 1, wool: 1, grain: 1 }); // identical islands
    expect(events.some((e) => e.kind === 'produce' && e.actor === 'p1')).toBe(true);
  });

  it('pays 2 per city and keeps production for port and castle upgrades', () => {
    let g = withStructure(rolling(6), A.settlementA, 'p1', 'city');
    expect(applyOk(g, 'p1', { type: 'turn:roll' }).state.players[0]?.hand.wood).toBe(3);
    g = withStructure(g, A.settlementA, 'p1', 'city', { port: true, castle: true });
    expect(applyOk(g, 'p1', { type: 'turn:roll' }).state.players[0]?.hand.wood).toBe(3);
    g = withStructure(g, A.settlementA, 'p1', 'settlement', { port: true });
    expect(applyOk(g, 'p1', { type: 'turn:roll' }).state.players[0]?.hand.wood).toBe(2);
  });

  it('pays every adjacent owner, and a player with two buildings on the hex gets both', () => {
    let g = rolling(6, makeSmallGame(3, { phase: 'roll' }));
    g = withStructure(g, A.innerA, 'p3'); // interior vertex also touching the wood hex
    const gains = productionFor(g, 6);
    expect(gains.p1).toEqual({ wood: 1 });
    expect(gains.p2).toEqual({ wood: 1 });
    expect(gains.p3).toEqual({ wood: 2 }); // own island hex + the building on p1's island
    // two buildings of one player on the same hex pay twice
    expect(productionFor(withStructure(g, A.innerA, 'p1'), 6).p1).toEqual({ wood: 2 });
  });

  it('pays nothing from the hex where the robber stands', () => {
    const g = { ...rolling(6), robber: WOOD6 };
    const { state } = applyOk(g, 'p1', { type: 'turn:roll' });
    expect(state.players[0]?.hand).toEqual({ wood: 1, brick: 1, wool: 1, grain: 1 });
    expect(state.players[1]?.hand.wood).toBe(2); // the other island is not blocked
    const lone = applyOk({ ...g, players: g.players.slice(0, 1) }, 'p1', { type: 'turn:roll' });
    expect(lone.events.some((e) => e.text === 'Nobody received any resources.')).toBe(true);
  });

  it('produces nothing for numbers that no hex carries', () => {
    expect(productionFor(makeSmallGame(2), 7)).toEqual({});
  });
});

describe('rolling a 7', () => {
  const rich = (g: GameState, n: number): GameState => withHand(g, 'p2', { wood: n });

  it('makes players with more than 7 cards owe half, rounded down, and waits for their choice', () => {
    let g = rolling(7);
    g = withHand(g, 'p1', { wood: 3, brick: 3, ore: 3 }); // 9 cards -> owes 4
    g = rich(g, 7); // exactly 7: keeps everything
    const { state, events } = applyOk(g, 'p1', { type: 'turn:roll' });
    expect(state.pendingDiscards).toEqual({ p1: 4 });
    expect(bagTotal(state.players[0]?.hand ?? {})).toBe(9); // nothing taken yet
    expect(bagTotal(state.players[1]?.hand ?? {})).toBe(7);
    expect(state.turn.phase).toBe('robber');
    expect(events.find((e) => e.kind === 'discard-owed')).toMatchObject({
      public: true,
      actor: 'p1',
    });
  });

  it('lets the player choose which cards go, then frees the robber', () => {
    const g = withHand(rolling(7), 'p1', { wood: 3, brick: 3, ore: 3 });
    const rolled = applyOk(g, 'p1', { type: 'turn:roll' }).state;
    expect(applyErr(rolled, 'p1', { type: 'robber:move', hex: A.ring[2] as string })).toMatch(
      /Waiting for Ann to discard/,
    );
    expect(applyErr(rolled, 'p1', { type: 'robber:discard', cards: { wood: 3 } })).toMatch(
      /exactly 4/,
    );
    expect(applyErr(rolled, 'p1', { type: 'robber:discard', cards: { grain: 4 } })).toMatch(
      /do not have/,
    );
    expect(applyErr(rolled, 'p2', { type: 'robber:discard', cards: { wood: 1 } })).toMatch(
      /do not have to/,
    );
    const { state, events } = applyOk(rolled, 'p1', {
      type: 'robber:discard',
      cards: { wood: 3, ore: 1 },
    });
    expect(state.players[0]?.hand).toEqual({ brick: 3, ore: 2 });
    expect(state.pendingDiscards).toBeUndefined();
    expect(events.find((e) => e.kind === 'discard')).toMatchObject({ public: true, actor: 'p1' });
    expect(events.find((e) => e.kind === 'discard-detail')?.public).toBeFalsy();
    const moved = applyOk(state, 'p1', { type: 'robber:move', hex: A.ring[2] as string }).state;
    expect(moved.turn.phase).toBe('main');
  });

  it('takes random cards at once from players who are offline', () => {
    let g = withHand(rolling(7), 'p1', { wood: 4, brick: 4, ore: 4 });
    g = { ...g, players: g.players.map((p) => (p.id === 'p1' ? { ...p, connected: false } : p)) };
    const { state } = applyOk(g, 'p1', { type: 'turn:roll' });
    expect(bagTotal(state.players[0]?.hand ?? {})).toBe(6);
    expect(state.pendingDiscards).toBeUndefined();
  });

  it('does not produce resources on a 7', () => {
    const { state } = applyOk(rolling(7), 'p1', { type: 'turn:roll' });
    expect(state.players[0]?.hand).toEqual({ wood: 1, brick: 1, wool: 1, grain: 1 });
  });

  it('blocks everything except the robber until it has moved', () => {
    const { state } = applyOk(rolling(7), 'p1', { type: 'turn:roll' });
    expect(applyErr(state, 'p1', { type: 'turn:end' })).toMatch(/robber/);
    expect(applyErr(state, 'p1', { type: 'build:road', edge: A.roadA })).toMatch(/robber/);
  });
});

describe('robber:move', () => {
  const afterSeven = (): GameState => applyOk(rolling(7), 'p1', { type: 'turn:roll' }).state;

  it('moves the robber to a land hex and returns to the main phase', () => {
    const { state, events } = applyOk(afterSeven(), 'p1', {
      type: 'robber:move',
      hex: A.ring[2] as string,
    });
    expect(state.robber).toBe(A.ring[2]);
    expect(state.turn.phase).toBe('main');
    expect(events[0]).toMatchObject({ kind: 'robber', public: true });
  });

  it('rejects the sea, off-map hexes, the same hex and the wrong player or phase', () => {
    const s = afterSeven();
    expect(applyErr(s, 'p1', { type: 'robber:move', hex: '3,0' })).toMatch(/land/);
    expect(applyErr(s, 'p1', { type: 'robber:move', hex: '99,99' })).toMatch(/land/);
    expect(applyErr(s, 'p1', { type: 'robber:move', hex: s.robber })).toMatch(/different/);
    expect(applyErr(s, 'p2', { type: 'robber:move', hex: A.ring[2] as string })).toMatch(/Ann/);
    expect(
      applyErr(makeSmallGame(2), 'p1', { type: 'robber:move', hex: A.ring[2] as string }),
    ).toMatch(/already moved/);
  });

  it('steals one random card from the only victim', () => {
    const s = withHand(afterSeven(), 'p2', { ore: 1 });
    const hex = B.ring[0] as string; // touches p2's first settlement
    const { state, events } = applyOk(s, 'p1', { type: 'robber:move', hex });
    expect(state.players[1]?.hand).toEqual({});
    expect(state.players[0]?.hand.ore).toBe(1);
    expect(events.filter((e) => e.kind === 'stolen')[0]?.actor).toBe('p2');
    expect(events.find((e) => e.kind === 'steal')?.public).toBe(true);
    expect(events.find((e) => e.kind === 'steal-detail')?.public).toBeFalsy();
  });

  it('steals nothing when the hex has no victims', () => {
    const s = afterSeven();
    const before = bagTotal(s.players[0]?.hand ?? {});
    // p1's own buildings only
    const { state, events } = applyOk(s, 'p1', { type: 'robber:move', hex: A.ring[3] as string });
    expect(bagTotal(state.players[0]?.hand ?? {})).toBe(before);
    expect(events).toHaveLength(1);
    // an empty hex
    const empty = applyOk(s, 'p1', { type: 'robber:move', hex: A.ring[2] as string });
    expect(empty.events).toHaveLength(1);
  });

  it('reports a victim with no cards without error', () => {
    const s = withHand(afterSeven(), 'p2', {});
    const hex = B.ring[0] as string;
    const named = applyOk(s, 'p1', { type: 'robber:move', hex, victim: 'p2' });
    expect(named.state.turn.phase).toBe('main');
    expect(named.events.some((e) => /no cards/.test(e.text))).toBe(true);
    expect(applyOk(s, 'p1', { type: 'robber:move', hex }).events).toHaveLength(1);
  });

  it('asks which player to rob when several have cards, and honours the choice', () => {
    let s = applyOk({ ...makeSmallGame(3, { phase: 'roll' }), rngState: seedForRoll(7) }, 'p1', {
      type: 'turn:roll',
    }).state;
    const hex = A.ring[2] as string;
    const [v1, , v3] = verticesOfHex(hex) as [string, string, string];
    s = withStructure(withStructure(s, v1, 'p2'), v3, 'p3');
    expect(robberVictims(s, hex, 'p1')).toEqual(['p2', 'p3']);
    expect(applyErr(s, 'p1', { type: 'robber:move', hex })).toMatch(/Choose which player/);
    expect(applyErr(s, 'p1', { type: 'robber:move', hex, victim: 'p1' })).toMatch(/no building/);
    const before = bagTotal(s.players[2]?.hand ?? {});
    const { state } = applyOk(s, 'p1', { type: 'robber:move', hex, victim: 'p3' });
    expect(bagTotal(state.players[2]?.hand ?? {})).toBe(before - 1);
    expect(bagTotal(state.players[1]?.hand ?? {})).toBe(4);
  });
});

describe('turn:end', () => {
  it('needs the main phase and the active player', () => {
    expect(applyErr(makeSmallGame(2, { phase: 'roll' }), 'p1', { type: 'turn:end' })).toMatch(
      /Roll the dice/,
    );
    expect(applyErr(makeSmallGame(2), 'p2', { type: 'turn:end' })).toMatch(/Ann/);
  });

  it('passes the turn, counts turns, wraps around and returns to the roll phase', () => {
    let { state } = applyOk(makeSmallGame(2), 'p1', { type: 'turn:end' });
    expect(state.turn).toMatchObject({ index: 1, phase: 'roll', n: 1 });
    state = withTurn(state, 'p2', 'main');
    ({ state } = applyOk(state, 'p2', { type: 'turn:end' }));
    expect(state.turn).toMatchObject({ index: 0, phase: 'roll', n: 2 });
  });

  it('restores movement points of the next player only, using the slowest unit', () => {
    let g = makeSmallGame(2);
    g = JSON.parse(JSON.stringify(g)) as GameState;
    for (const s of Object.values(g.stacks)) s.mpLeft = 0;
    (g.stacks['setup-p2-scout'] as { units: object }).units = { scout: 1, infantry: 1 };
    const { state } = applyOk(g, 'p1', { type: 'turn:end' });
    expect(state.stacks['setup-p2-scout']?.mpLeft).toBe(2); // infantry is slower than scout
    expect(state.stacks['setup-p2-scoutShip']?.mpLeft).toBe(8);
    expect(state.stacks['setup-p1-scout']?.mpLeft).toBe(0);
  });

  it('starts a timer when turns are timed and drops an open trade offer', () => {
    let g = makeSmallGame(2, { settings: { turnSeconds: 60 } });
    g = { ...g, tradeOffer: { from: 'p1', give: { wood: 1 }, get: { ore: 1 } } };
    const { state } = applyOk(g, 'p1', { type: 'turn:end' }, { now: 5000 });
    expect(state.turn.timerEndsAt).toBe(5000 + 60_000);
    expect(state.tradeOffer).toBeUndefined();
  });

  it('ends the game at the END of a turn in which a player reached the target', () => {
    let g = makeSmallGame(2, { settings: { vpTarget: 2 } });
    expect(g.winner).toBeUndefined();
    const { state, events } = applyOk(g, 'p1', { type: 'turn:end' });
    expect(state.winner).toBe('p1'); // both have 2 VP with 2 settlements; seat 0 wins the full tie
    expect(state.turn.phase).toBe('ended');
    expect(events.some((e) => e.kind === 'victory' && e.public)).toBe(true);
    expect(applyErr(state, 'p2', { type: 'turn:roll' })).toMatch(/over/);
    g = makeSmallGame(2, { settings: { vpTarget: 3 } });
    expect(applyOk(g, 'p1', { type: 'turn:end' }).state.winner).toBeUndefined();
  });
});

describe('chat', () => {
  it('is public, allowed out of turn and does not change the board', () => {
    const g = giveCards(makeSmallGame(2), 'p2', {});
    const { state, events } = applyOk(g, 'p2', { type: 'chat', text: '  hello  ' });
    expect(events[0]).toMatchObject({ kind: 'chat', text: 'Ben: hello', public: true });
    expect(state.turn).toEqual(g.turn);
    expect(applyErr(g, 'p2', { type: 'chat', text: '   ' })).toMatch(/message/);
  });
});
