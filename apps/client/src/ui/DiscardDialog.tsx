// Shown to everybody when a 7 is rolled. Discards are random and done by the server (Plan 8.3),
// so there is nothing to choose: the dialog explains what happened and how many cards you hold.
import { balance } from '@catan/shared';
import { useGame } from '../store/game';
import { useSession } from '../store/session';
import { handSize } from './derive';
import { t } from './text';

export function DiscardDialog() {
  const view = useSession((s) => s.view);
  const dismissedAt = useGame((s) => s.sevenDismissedAt);
  const dismiss = useGame((s) => s.dismissSeven);
  if (!view || view.winner) return null;
  const sevenPending = view.turn.phase === 'robber' && view.turn.lastRoll?.total === 7;
  if (!sevenPending || dismissedAt === view.turn.n) return null;

  return (
    <div className="modal-backdrop">
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="discard-title">
        <h2 id="discard-title">{t('discard.title')}</h2>
        <p>{t('discard.body', { limit: balance.discardThreshold })}</p>
        <p>{t('discard.mine', { n: handSize(view) })}</p>
        <button className="primary" onClick={() => dismiss(view.turn.n)} autoFocus>
          {t('discard.ok')}
        </button>
      </div>
    </div>
  );
}
