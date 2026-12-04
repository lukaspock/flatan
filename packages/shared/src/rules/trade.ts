// Rules module: trade
// Bank trades and player-to-player offers (Plan 8.9). Owns commands: trade:bank,trade:offer,trade:accept,trade:cancel
//
// Bank: 4:1, or 3:1 when the player owns a port. Offers: GameState holds ONE open offer; only the
// active player (main phase) may open it, but anybody may accept it out of turn, and the offerer
// may cancel. Offers lapse when the turn ends (turn.ts). Cards are re-checked when accepting, so
// a stale offer can never create resources from nothing.
import { balance, type BalanceConfig } from '../config';
import { bagAdd, bagGet, bagHas, bagSub, bagTotal } from '../bag';
import { RESOURCES, type Bag, type GameState, type PlayerId } from '../types';
import { portBankRatio } from '../structures';
import { getPlayer, missingText, playerName, requireMainPhase, cloneState } from './guards';
import type { OpenTradeOffer } from '../view';
import { isBlockaded } from './ships/shipUtils';
import { defineHandler, fail, ok, type HandlerMap } from './types';

/**
 * Cards needed per card received from the bank: portRatio with a port that is not blockaded
 * (Plan 8.8: an enemy warship on a berth disables the harbour ratio), else bankRatio.
 */
export function bankRatio(
  state: GameState,
  playerId: PlayerId,
  config: BalanceConfig = balance,
): number {
  let best = config.bankRatio;
  for (const [v, s] of Object.entries(state.structures)) {
    if (s.owner === playerId && s.port && !isBlockaded(state, v)) {
      best = Math.min(best, portBankRatio(s, config));
    }
  }
  return best;
}

function bagText(bag: Bag): string {
  return RESOURCES.filter((r) => bagGet(bag, r) > 0)
    .map((r) => `${bagGet(bag, r)} ${r}`)
    .join(', ');
}

/** Returns an error when a give/get pair is empty, or names the same resource on both sides. */
function checkOfferShape(give: Bag, get: Bag): string | undefined {
  if (bagTotal(give) === 0 || bagTotal(get) === 0) return 'Choose what to give and what to get.';
  if (RESOURCES.some((r) => bagGet(give, r) > 0 && bagGet(get, r) > 0)) {
    return 'You cannot give and get the same resource.';
  }
  return undefined;
}

export const handlers: HandlerMap = {
  'trade:bank': defineHandler<'trade:bank'>((state, playerId, cmd, ctx) => {
    const err = requireMainPhase(state, playerId);
    if (err) return fail(err);
    const shape = checkOfferShape(cmd.give, cmd.get);
    if (shape) return fail(shape);

    const ratio = bankRatio(state, playerId, ctx.config);
    const unevenly = RESOURCES.find((r) => bagGet(cmd.give, r) % ratio !== 0);
    if (unevenly)
      return fail(`The bank trades ${ratio}:1. Give ${unevenly} in multiples of ${ratio}.`);
    const allowed = bagTotal(cmd.give) / ratio;
    if (bagTotal(cmd.get) !== allowed) {
      return fail(
        `At ${ratio}:1 you can get exactly ${allowed} card${allowed === 1 ? '' : 's'} for that.`,
      );
    }
    const me = getPlayer(state, playerId);
    if (!bagHas(me.hand, cmd.give)) return fail(missingText(me.hand, cmd.give));

    const next = cloneState(state);
    const mine = getPlayer(next, playerId);
    mine.hand = bagAdd(bagSub(mine.hand, cmd.give), cmd.get);
    return ok(next, [
      {
        kind: 'trade-bank',
        text: `${mine.name} traded ${bagText(cmd.give)} to the bank for ${bagText(cmd.get)}.`,
        actor: playerId,
        public: true,
      },
    ]);
  }),

  'trade:offer': defineHandler<'trade:offer'>((state, playerId, cmd) => {
    const err = requireMainPhase(state, playerId);
    if (err) return fail(err);
    const shape = checkOfferShape(cmd.give, cmd.get);
    if (shape) return fail(shape);
    if (state.tradeOffer) {
      return fail(
        state.tradeOffer.from === playerId
          ? 'You already have an open offer. Cancel it first.'
          : 'Another trade offer is still open.',
      );
    }
    const me = getPlayer(state, playerId);
    if (!bagHas(me.hand, cmd.give)) return fail(missingText(me.hand, cmd.give));
    const to = [...new Set(cmd.to ?? [])];
    if (to.some((p) => p === playerId || !state.players.some((q) => q.id === p))) {
      return fail('Choose other players of this game.');
    }

    const next = cloneState(state);
    // state.rev + 1 is the rev this command will get in applyCommand, so it is unique per offer.
    const offer: OpenTradeOffer = {
      id: state.rev + 1,
      from: playerId,
      give: { ...cmd.give },
      get: { ...cmd.get },
      ...(to.length > 0 ? { to } : {}),
    };
    next.tradeOffer = offer;
    return ok(next, [
      {
        kind: 'trade-offer',
        text: `${me.name} offers ${bagText(cmd.give)} for ${bagText(cmd.get)}${
          to.length > 0 ? ` to ${to.map((p) => playerName(state, p)).join(', ')}` : ''
        }.`,
        actor: playerId,
        public: true,
      },
    ]);
  }),

  'trade:accept': defineHandler<'trade:accept'>((state, playerId, cmd) => {
    const offer: OpenTradeOffer | undefined = state.tradeOffer;
    if (!offer) return fail('There is no open offer to accept.');
    if (cmd.offerId !== undefined && cmd.offerId !== offer.id) {
      return fail('That offer is no longer open.');
    }
    if (offer.from === playerId) return fail('You cannot accept your own offer.');
    if (offer.to && !offer.to.includes(playerId)) return fail('That offer is not meant for you.');
    if (state.turn.phase === 'ended') return fail('The game is over.');

    const offerer = getPlayer(state, offer.from);
    const me = getPlayer(state, playerId);
    if (!bagHas(offerer.hand, offer.give)) {
      const stale = cloneState(state);
      delete stale.tradeOffer;
      return ok(stale, [
        {
          kind: 'trade-void',
          text: `${offerer.name}'s offer was withdrawn (they no longer have the cards).`,
          public: true,
        },
      ]);
    }
    if (!bagHas(me.hand, offer.get)) return fail(missingText(me.hand, offer.get));

    const next = cloneState(state);
    const a = getPlayer(next, offer.from);
    const b = getPlayer(next, playerId);
    a.hand = bagAdd(bagSub(a.hand, offer.give), offer.get);
    b.hand = bagAdd(bagSub(b.hand, offer.get), offer.give);
    delete next.tradeOffer;
    return ok(next, [
      {
        kind: 'trade-done',
        text: `${playerName(next, playerId)} accepted ${a.name}'s offer: ${bagText(offer.give)} for ${bagText(offer.get)}.`,
        actor: playerId,
        public: true,
      },
    ]);
  }),

  'trade:cancel': defineHandler<'trade:cancel'>((state, playerId) => {
    const offer = state.tradeOffer;
    if (!offer) return fail('There is no open offer.');
    if (offer.from !== playerId) return fail('Only the player who made the offer can cancel it.');
    const next = cloneState(state);
    delete next.tradeOffer;
    return ok(next, [
      {
        kind: 'trade-cancel',
        text: `${playerName(next, playerId)} cancelled their offer.`,
        actor: playerId,
        public: true,
      },
    ]);
  }),
};
