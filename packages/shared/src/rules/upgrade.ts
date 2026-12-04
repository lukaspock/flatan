// Rules module: upgrade
// Upgrading structures: settlement -> village (pick an archetype) -> city -> capital (one per
// player). Owns commands: upgrade:village, upgrade:city, upgrade:capital
//
// Port archetype: needs a coast and a free berth next to the village (a water vertex a ship can
// dock at). Fleet caps and ships live elsewhere.
import { bagHas, bagSub } from '../bag';
import type { CostKey } from '../config';
import type { GameState, PlayerId, Structure, VertexId } from '../types';
import { freeBerths, isCoastalVertex, isValidVertex } from './boardQueries';
import { getPlayer, missingText, playerName, requireMainPhase, cloneState } from './guards';
import { defineHandler, fail, ok, type HandlerMap, type Result, type RuleContext } from './types';

/** Shared flow: check turn and ownership, run `check`, charge the cost and apply the change. */
function upgrade(
  state: GameState,
  playerId: PlayerId,
  vertex: VertexId,
  ctx: RuleContext,
  options: {
    cost: CostKey;
    check: (s: Structure) => string | undefined;
    apply: (s: Structure) => void;
    kind: string;
    text: string;
  },
): Result {
  const err = requireMainPhase(state, playerId);
  if (err) return fail(err);
  if (!isValidVertex(vertex)) return fail('That is not a valid spot.');
  const structure = state.structures[vertex];
  if (!structure || structure.owner !== playerId) return fail('You do not have a building there.');
  const problem = options.check(structure);
  if (problem) return fail(problem);
  const cost = ctx.config.costs[options.cost];
  const me = getPlayer(state, playerId);
  if (!bagHas(me.hand, cost)) return fail(missingText(me.hand, cost));

  const next = cloneState(state);
  const mine = getPlayer(next, playerId);
  mine.hand = bagSub(mine.hand, cost);
  options.apply(next.structures[vertex] as Structure);
  return ok(next, [
    {
      kind: options.kind,
      text: `${playerName(next, playerId)} ${options.text}`,
      actor: playerId,
      at: [vertex],
      public: options.kind === 'upgrade-capital',
    },
  ]);
}

export const handlers: HandlerMap = {
  // Settlement -> village: the player picks the archetype, which stays for good.
  'upgrade:village': defineHandler<'upgrade:village'>((state, playerId, cmd, ctx) =>
    upgrade(state, playerId, cmd.vertex, ctx, {
      cost: 'village',
      kind: 'upgrade-village',
      text: `upgraded a settlement to a ${cmd.archetype} village.`,
      check: (s) => {
        if (s.kind !== 'settlement') return 'Only a settlement can become a village.';
        if (cmd.archetype === 'port') {
          if (!isCoastalVertex(state, cmd.vertex)) return 'Ports can only be built on the coast.';
          if (freeBerths(state, cmd.vertex, playerId).length === 0) {
            return 'A port needs a free sea spot next to it for ships.';
          }
        }
        return undefined;
      },
      apply: (s) => {
        s.kind = 'village';
        s.archetype = cmd.archetype;
        s.port = cmd.archetype === 'port';
        s.castle = cmd.archetype === 'fortress';
      },
    }),
  ),

  'upgrade:city': defineHandler<'upgrade:city'>((state, playerId, cmd, ctx) =>
    upgrade(state, playerId, cmd.vertex, ctx, {
      cost: 'city',
      kind: 'upgrade-city',
      text: 'upgraded a village to a city.',
      check: (s) => (s.kind === 'village' ? undefined : 'Only a village can become a city.'),
      apply: (s) => {
        s.kind = 'city';
      },
    }),
  ),

  'upgrade:capital': defineHandler<'upgrade:capital'>((state, playerId, cmd, ctx) =>
    upgrade(state, playerId, cmd.vertex, ctx, {
      cost: 'capital',
      kind: 'upgrade-capital',
      text: 'made a city the capital.',
      check: (s) => {
        if (s.kind !== 'city') return 'Only a city can become the capital.';
        const hasCapital = Object.values(state.structures).some(
          (o) => o.owner === playerId && o.kind === 'capital',
        );
        return hasCapital ? 'You can only have one capital.' : undefined;
      },
      apply: (s) => {
        s.kind = 'capital';
      },
    }),
  ),
};
