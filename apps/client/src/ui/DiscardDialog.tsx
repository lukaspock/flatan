// Shown to everybody when a 7 is rolled. A player over the card limit chooses which cards go
// (robber:discard); everybody else gets a short note and sees who still has to choose.
import { RESOURCES, balance, bagTotal, type Bag, type Res } from '@catan/shared';
import { useState } from 'react';
import { useGame } from '../store/game';
import { useSession } from '../store/session';
import { handSize, resName } from './derive';
import { RES_EMOJI } from './emoji';
import { t } from './text';

function DiscardPicker({ owed }: { owed: number }) {
  const view = useSession((s) => s.view);
  const send = useGame((s) => s.send);
  const [picked, setPicked] = useState<Bag>({});
  if (!view) return null;
  const chosen = bagTotal(picked);
  const change = (r: Res, delta: number) => {
    const next = (picked[r] ?? 0) + delta;
    if (next < 0 || next > (view.hand[r] ?? 0)) return;
    if (delta > 0 && chosen >= owed) return;
    setPicked({ ...picked, [r]: next });
  };

  return (
    <div className="modal-backdrop">
      <div
        className="modal discard-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="discard-title"
      >
        <h2 id="discard-title">{t('discard.pickTitle', { n: owed })}</h2>
        <p>{t('discard.pickBody', { limit: balance.discardThreshold, n: owed })}</p>
        <ul className="discard-cards">
          {RESOURCES.map((r) => {
            const held = view.hand[r] ?? 0;
            const out = picked[r] ?? 0;
            return (
              <li key={r} className={`res res-${r} ${held === 0 ? 'zero' : ''} pick`}>
                <span className="res-count">{held - out}</span>
                <span className="res-emoji" aria-hidden>
                  {RES_EMOJI[r]}
                </span>
                <span className="res-name">{resName(r)}</span>
                <span className="pick-controls">
                  <button
                    type="button"
                    aria-label={`${resName(r)} -`}
                    disabled={out === 0}
                    onClick={() => change(r, -1)}
                  >
                    −
                  </button>
                  <output aria-label={resName(r)}>{out}</output>
                  <button
                    type="button"
                    aria-label={`${resName(r)} +`}
                    disabled={out >= held || chosen >= owed}
                    onClick={() => change(r, 1)}
                  >
                    +
                  </button>
                </span>
              </li>
            );
          })}
        </ul>
        <p className="muted">{t('discard.selected', { k: chosen, n: owed })}</p>
        <button
          className="primary"
          disabled={chosen !== owed}
          onClick={() => void send({ type: 'robber:discard', cards: picked })}
        >
          {t('discard.confirm')}
        </button>
      </div>
    </div>
  );
}

export function DiscardDialog() {
  const view = useSession((s) => s.view);
  const dismissedAt = useGame((s) => s.sevenDismissedAt);
  const dismiss = useGame((s) => s.dismissSeven);
  if (!view || view.winner) return null;
  const owed = view.pendingDiscards?.[view.me];
  if (owed) return <DiscardPicker owed={owed} />;

  const sevenPending = view.turn.phase === 'robber' && view.turn.lastRoll?.total === 7;
  if (!sevenPending || dismissedAt === view.turn.n) return null;
  const waiting = Object.keys(view.pendingDiscards ?? {})
    .map((id) => view.players.find((p) => p.id === id)?.name ?? '?')
    .join(', ');

  return (
    <div className="modal-backdrop">
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="discard-title">
        <h2 id="discard-title">{t('discard.title')}</h2>
        <p>{t('discard.body', { limit: balance.discardThreshold })}</p>
        <p>{t('discard.mine', { n: handSize(view) })}</p>
        {waiting && <p className="warn">{t('discard.waiting', { names: waiting })}</p>}
        <button className="primary" onClick={() => dismiss(view.turn.n)} autoFocus>
          {t('discard.ok')}
        </button>
      </div>
    </div>
  );
}
