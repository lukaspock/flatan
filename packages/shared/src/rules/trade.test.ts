import { describe, expect, it } from 'vitest';
import { bagTotal } from '../bag';
import { buildView } from '../fog';
import {
  applyErr,
  applyOk,
  makeSmallGame,
  smallGameLayout,
  withHand,
  withStructure,
  withTurn,
} from '../testing/fixtures';
import { bankRatio } from './trade';
import type { GameState } from '../types';

const [A] = smallGameLayout(2);

describe('trade:bank', () => {
  it('trades 4:1 without a port', () => {
    const g = withHand(makeSmallGame(2), 'p1', { wood: 5 });
    expect(bankRatio(g, 'p1')).toBe(4);
    const { state } = applyOk(g, 'p1', { type: 'trade:bank', give: { wood: 4 }, get: { ore: 1 } });
    expect(state.players[0]?.hand).toEqual({ wood: 1, ore: 1 });
  });

  it('refuses 3 cards for 1 without a port', () => {
    const g = withHand(makeSmallGame(2), 'p1', { wood: 5 });
    expect(applyErr(g, 'p1', { type: 'trade:bank', give: { wood: 3 }, get: { ore: 1 } })).toMatch(
      /4:1/,
    );
  });

  it('trades 3:1 once the player owns a port, for any resource', () => {
    let g = withHand(makeSmallGame(2), 'p1', { wood: 3, ore: 3 });
    g = withStructure(g, A?.settlementA as string, 'p1', 'settlement', { port: true });
    expect(bankRatio(g, 'p1')).toBe(3);
    const { state } = applyOk(g, 'p1', {
      type: 'trade:bank',
      give: { wood: 3 },
      get: { grain: 1 },
    });
    expect(state.players[0]?.hand).toEqual({ ore: 3, grain: 1 });
    // other players keep the 4:1 rate
    expect(bankRatio(g, 'p2')).toBe(4);
  });

  it('allows several trades at once and mixed gives that are multiples of the ratio', () => {
    const g = withHand(makeSmallGame(2), 'p1', { wood: 4, brick: 4 });
    const { state } = applyOk(g, 'p1', {
      type: 'trade:bank',
      give: { wood: 4, brick: 4 },
      get: { ore: 1, grain: 1 },
    });
    expect(bagTotal(state.players[0]?.hand ?? {})).toBe(2);
    expect(
      applyErr(g, 'p1', { type: 'trade:bank', give: { wood: 4, brick: 4 }, get: { ore: 1 } }),
    ).toMatch(/exactly 2 cards/);
    expect(
      applyErr(g, 'p1', { type: 'trade:bank', give: { wood: 2, brick: 2 }, get: { ore: 1 } }),
    ).toMatch(/multiples of 4/);
  });

  it('refuses without the cards, empty trades, same resource and off-turn trades', () => {
    const g = withHand(makeSmallGame(2), 'p1', { wood: 2 });
    expect(applyErr(g, 'p1', { type: 'trade:bank', give: { wood: 4 }, get: { ore: 1 } })).toBe(
      'You need 2 more wood.',
    );
    expect(applyErr(g, 'p1', { type: 'trade:bank', give: {}, get: { ore: 1 } })).toMatch(/Choose/);
    expect(applyErr(g, 'p1', { type: 'trade:bank', give: { wood: 4 }, get: { wood: 1 } })).toMatch(
      /same resource/,
    );
    expect(
      applyErr(withHand(g, 'p2', { wood: 4 }), 'p2', {
        type: 'trade:bank',
        give: { wood: 4 },
        get: { ore: 1 },
      }),
    ).toMatch(/Ann/);
    expect(
      applyErr(makeSmallGame(2, { phase: 'roll' }), 'p1', {
        type: 'trade:bank',
        give: { wood: 4 },
        get: { ore: 1 },
      }),
    ).toMatch(/Roll/);
  });
});

describe('player offers', () => {
  const game = (): GameState =>
    withHand(withHand(makeSmallGame(3), 'p1', { wood: 2 }), 'p2', { ore: 2 });
  const offer = { type: 'trade:offer', give: { wood: 1 }, get: { ore: 1 } } as const;

  it('opens an offer, and another player accepts it out of turn', () => {
    const { state: open, events } = applyOk(game(), 'p1', offer);
    expect(open.tradeOffer).toMatchObject({ from: 'p1', give: { wood: 1 }, get: { ore: 1 } });
    expect(typeof (open.tradeOffer as { id?: number }).id).toBe('number');
    expect(events[0]?.public).toBe(true);
    const { state } = applyOk(open, 'p2', { type: 'trade:accept' });
    expect(state.players[0]?.hand).toEqual({ wood: 1, ore: 1 });
    expect(state.players[1]?.hand).toEqual({ ore: 1, wood: 1 });
    expect(state.tradeOffer).toBeUndefined();
  });

  it('an offer to chosen players can only be accepted by them', () => {
    const open = applyOk(withHand(game(), 'p3', { ore: 2 }), 'p1', { ...offer, to: ['p3'] }).state;
    expect(open.tradeOffer?.to).toEqual(['p3']);
    expect(applyErr(open, 'p2', { type: 'trade:accept' })).toMatch(/not meant for you/);
    applyOk(open, 'p3', { type: 'trade:accept' });
  });

  it('refuses offers addressed to yourself or to strangers', () => {
    expect(applyErr(game(), 'p1', { ...offer, to: ['p1'] })).toMatch(/other players/);
    expect(applyErr(game(), 'p1', { ...offer, to: ['zz'] })).toMatch(/other players/);
  });

  it('trade:accept checks the offerId when given and works without it', () => {
    const open = applyOk(game(), 'p1', offer).state;
    const id = (open.tradeOffer as { id?: number }).id as number;
    expect(applyErr(open, 'p2', { type: 'trade:accept', offerId: id + 1 })).toMatch(
      /no longer open/,
    );
    expect(applyOk(open, 'p2', { type: 'trade:accept', offerId: id }).state.tradeOffer).toBe(
      undefined,
    );
    expect(applyOk(open, 'p2', { type: 'trade:accept' }).state.tradeOffer).toBe(undefined);
  });

  it('a late accept of an old offer id cannot hit a newer offer', () => {
    const first = applyOk(game(), 'p1', offer).state;
    const oldId = (first.tradeOffer as { id?: number }).id as number;
    const cancelled = applyOk(first, 'p1', { type: 'trade:cancel' }).state;
    const second = applyOk(cancelled, 'p1', offer).state;
    expect((second.tradeOffer as { id?: number }).id).not.toBe(oldId);
    expect(applyErr(second, 'p2', { type: 'trade:accept', offerId: oldId })).toMatch(
      /no longer open/,
    );
  });

  it('shows the offer id in the view', () => {
    const open = applyOk(game(), 'p1', offer).state;
    expect(buildView(open, 'p2').tradeOffer?.id).toBe((open.tradeOffer as { id?: number }).id);
  });

  it('allows only one open offer', () => {
    const open = applyOk(game(), 'p1', offer).state;
    expect(applyErr(open, 'p1', offer)).toMatch(/already have an open offer/);
    expect(applyErr(withTurn(open, 'p2'), 'p2', offer)).toMatch(/still open/);
  });

  it('only the active player in the main phase can offer, and needs the cards', () => {
    expect(applyErr(game(), 'p2', offer)).toMatch(/Ann/);
    expect(applyErr(withHand(game(), 'p1', {}), 'p1', offer)).toBe('You need 1 more wood.');
    expect(applyErr(game(), 'p1', { type: 'trade:offer', give: { wood: 1 }, get: {} })).toMatch(
      /Choose/,
    );
  });

  it('cannot be accepted by the offerer, without cards, or when nothing is open', () => {
    const open = applyOk(game(), 'p1', offer).state;
    expect(applyErr(open, 'p1', { type: 'trade:accept' })).toMatch(/own offer/);
    expect(applyErr(open, 'p3', { type: 'trade:accept' })).toBe('You need 1 more ore.');
    expect(applyErr(game(), 'p2', { type: 'trade:accept' })).toMatch(/no open offer/);
  });

  it('race: two players accept, only the first gets the deal', () => {
    let s = withHand(game(), 'p3', { ore: 1 });
    s = applyOk(s, 'p1', offer).state;
    const afterFirst = applyOk(s, 'p2', { type: 'trade:accept' }).state;
    expect(applyErr(afterFirst, 'p3', { type: 'trade:accept' })).toMatch(/no open offer/);
    expect(afterFirst.players[2]?.hand).toEqual({ ore: 1 });
  });

  it('race: accept after cancel fails; only the offerer may cancel', () => {
    const open = applyOk(game(), 'p1', offer).state;
    expect(applyErr(open, 'p2', { type: 'trade:cancel' })).toMatch(/Only the player/);
    const cancelled = applyOk(open, 'p1', { type: 'trade:cancel' }).state;
    expect(cancelled.tradeOffer).toBeUndefined();
    expect(applyErr(cancelled, 'p2', { type: 'trade:accept' })).toMatch(/no open offer/);
    expect(applyErr(cancelled, 'p1', { type: 'trade:cancel' })).toMatch(/no open offer/);
  });

  it('race: an offer whose cards were spent meanwhile is withdrawn instead of creating cards', () => {
    const open = applyOk(game(), 'p1', offer).state;
    const spent = withHand(open, 'p1', {});
    const { state, events } = applyOk(spent, 'p2', { type: 'trade:accept' });
    expect(state.tradeOffer).toBeUndefined();
    expect(state.players[0]?.hand).toEqual({});
    expect(state.players[1]?.hand).toEqual({ ore: 2 });
    expect(events[0]?.kind).toBe('trade-void');
  });
});
