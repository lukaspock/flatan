// A player over the card limit chooses which cards go after a 7 (robber:discard). Everybody else
// gets no dialog; being robbed shows up as a small toast.
import { RESOURCES, balance, bagTotal, type Bag, type Res } from '@catan/shared';
import { useEffect, useRef, useState } from 'react';
import { useGame } from '../store/game';
import { useSession } from '../store/session';
import { toastInfo } from '../store/toasts';
import { resName } from './derive';
import { RES_EMOJI } from './emoji';
import { t } from './text';
import { Backdrop } from './Backdrop';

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
    <Backdrop>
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
    </Backdrop>
  );
}

export function DiscardDialog() {
  const view = useSession((s) => s.view);
  const lastSeen = useRef<number | null>(null);

  // Being robbed is the only other thing that concerns you after a 7: announce it with a small
  // toast (the log entry "stolen" is only written for the victim).
  useEffect(() => {
    if (!view) return;
    const newest = view.log.reduce((m, e) => Math.max(m, e.id), 0);
    const seen = lastSeen.current;
    lastSeen.current = newest;
    if (seen === null) return;
    for (const e of view.log) {
      if (e.id > seen && e.kind === 'stolen' && e.actor === view.me) toastInfo(e.text);
    }
  }, [view]);

  if (!view || view.winner) return null;
  // Only a player over the card limit gets a dialog; for everybody else the 7 needs no popup.
  const owed = view.pendingDiscards?.[view.me];
  return owed ? <DiscardPicker owed={owed} /> : null;
}
