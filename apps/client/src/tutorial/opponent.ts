// The scripted opponent ("Bot"): it never decides anything. It places its start, rolls a dice
// total that pays nobody, ends its turn and accepts the player's trade offer, so the player is
// never blocked and the lesson stays predictable.
import { bagAdd, bagGet, type Bag, type Command, type GameState } from '@catan/shared';
import { seedForRoll } from '@catan/shared/testing';
import { BOT, tutorialLayout } from './world';

/** Dice totals the Bot rolls: no hex carries a 2 or a 12, so nothing is produced for anybody. */
const BOT_ROLLS = [12, 2];

export interface BotMove {
  command: Command;
  /** A different rng state to use for this command (rigged dice). */
  rng?: number;
}

/** The next thing the Bot does, or undefined when it is not the Bot's move. */
export function nextBotMove(state: GameState): BotMove | undefined {
  if (state.winner) return undefined;
  const layout = tutorialLayout();
  if (state.turn.phase === 'setup' && state.setup) {
    if (state.setup.order[state.setup.step] !== BOT) return undefined;
    const first = !Object.values(state.structures).some((s) => s.owner === BOT);
    if (state.setup.sub === 'settlement') {
      return {
        command: { type: 'setup:place', vertex: first ? layout.botBeacon : layout.botSecond },
      };
    }
    return {
      command: {
        type: 'setup:place',
        edge:
          state.setup.lastVertex === layout.botBeacon ? layout.botBeaconRoad : layout.botSecondRoad,
      },
    };
  }
  if (state.players[state.turn.index]?.id !== BOT) return undefined;
  if (state.turn.phase === 'roll') {
    const total = BOT_ROLLS[state.turn.n % BOT_ROLLS.length] as number;
    return { command: { type: 'turn:roll' }, rng: seedForRoll(total) };
  }
  if (state.turn.phase === 'main') return { command: { type: 'turn:end' } };
  return undefined;
}

/** The Bot takes any offer: it first gets the cards it needs, then accepts. */
export function botAnswerOffer(
  state: GameState,
): { state: GameState; command: Command } | undefined {
  const offer = state.tradeOffer;
  if (!offer || offer.from === BOT) return undefined;
  const bot = state.players.find((p) => p.id === BOT);
  if (!bot) return undefined;
  const missing: Bag = {};
  for (const res of Object.keys(offer.get) as Array<keyof Bag>) {
    const lack = bagGet(offer.get, res) - bagGet(bot.hand, res);
    if (lack > 0) missing[res] = lack;
  }
  const stocked = {
    ...state,
    players: state.players.map((p) => (p.id === BOT ? { ...p, hand: bagAdd(p.hand, missing) } : p)),
  };
  return {
    state: stocked,
    command: { type: 'trade:accept', offerId: (offer as { id?: number }).id },
  };
}
