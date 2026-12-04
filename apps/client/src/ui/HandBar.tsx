// Bottom bar: my resources.
import { RESOURCES } from '@catan/shared';
import { useSession } from '../store/session';
import { cardsLostOnSeven, handSize, resName } from './derive';
import { RES_EMOJI } from './emoji';
import { t } from './text';

export function HandBar() {
  const view = useSession((s) => s.view);
  if (!view) return null;
  const total = handSize(view);
  const risk = cardsLostOnSeven(total);
  return (
    <footer className="handbar" aria-label={t('hand.title')}>
      <ul className="hand">
        {RESOURCES.map((r) => (
          <li
            key={r}
            className={`res res-${r} ${(view.hand[r] ?? 0) === 0 ? 'zero' : ''} stack-${Math.min(
              3,
              Math.max(0, (view.hand[r] ?? 0) - 1),
            )}`}
          >
            <span className="res-count" data-testid={`hand-${r}`}>
              {view.hand[r] ?? 0}
            </span>
            <span className="res-emoji" aria-hidden>
              {RES_EMOJI[r]}
            </span>
            <span className="res-name">{resName(r)}</span>
          </li>
        ))}
      </ul>
      <div className="hand-total">
        <strong>{t('hand.total', { n: total })}</strong>
        {risk > 0 && <span className="warn small">{t('hand.risk', { n: risk })}</span>}
      </div>
    </footer>
  );
}
