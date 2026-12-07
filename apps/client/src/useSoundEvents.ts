// Plays sound effects for what happens in the game, driven by the (fog-filtered) log of the
// latest PlayerView: every log entry is seen exactly once, keyed by its id.
import type { PlayerView } from '@catan/shared';
import { useEffect, useRef } from 'react';
import { play, type SfxName } from './audio';
import { useSession } from './store/session';

const SOUND_FOR_KIND: Record<string, SfxName> = {
  roll: 'dice',
  'build-road': 'road',
  'setup-road': 'road',
  recruit: 'road',
  'build-settlement': 'settlement',
  'setup-settlement': 'settlement',
  settlement: 'settlement',
  village: 'settlement',
  colonize: 'settlement',
  'upgrade-village': 'settlement',
  city: 'city',
  'upgrade-city': 'city',
  'upgrade-capital': 'city',
  robber: 'robber',
  eliminated: 'robber',
  'trade-offer': 'offer',
  'trade-done': 'coin',
  'trade-bank': 'coin',
  assault: 'combat',
  pillage: 'combat',
  capture: 'combat',
  destroyed: 'combat',
  move: 'move',
  embark: 'move',
  disembark: 'move',
  'card-buy': 'card',
  'card-drawn': 'card',
  'card-play': 'card',
  victory: 'win',
};

const handSize = (v: PlayerView) => Object.values(v.hand).reduce((a, b) => a + (b ?? 0), 0);

export function useSoundEvents() {
  const view = useSession((s) => s.view);
  const prev = useRef<PlayerView | null>(null);

  useEffect(() => {
    const before = prev.current;
    prev.current = view;
    if (!view || !before || before.gameId !== view.gameId) return; // first sight: stay quiet

    const lastId = before.log.at(-1)?.id ?? -1;
    const fresh = view.log.filter((e) => e.id > lastId);
    const names = new Set<SfxName>();
    for (const e of fresh) {
      const name = SOUND_FOR_KIND[e.kind];
      if (name) names.add(name);
    }
    // resources arrived (production, plunder, monopoly...)
    if (handSize(view) > handSize(before) && !names.has('coin') && !names.has('card')) {
      names.add('collect');
    }
    if (view.turn.activePlayer === view.me && before.turn.activePlayer !== view.me) {
      names.add('turn');
    }
    if (view.winner && !before.winner) names.add('win');
    if (view.tradeOffer && !before.tradeOffer && view.tradeOffer.from !== view.me) {
      names.add('offer');
    }
    // the biggest event wins when several arrive in one update; the rest is staggered
    const order: SfxName[] = [
      'win',
      'combat',
      'robber',
      'dice',
      'city',
      'settlement',
      'road',
      'coin',
      'offer',
      'card',
      'move',
      'collect',
      'turn',
    ];
    order
      .filter((n) => names.has(n))
      .slice(0, 3)
      .forEach((n, i) => {
        setTimeout(() => play(n), i * (n === 'collect' ? 650 : 220));
      });
  }, [view]);
}
