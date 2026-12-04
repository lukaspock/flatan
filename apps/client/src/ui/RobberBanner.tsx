// Big hint above the board while I have to move the robber (after a 7 or a Knight card).
import { useSession } from '../store/session';
import { isRobberPhase } from './derive';
import { t } from './text';

export function RobberBanner() {
  const view = useSession((s) => s.view);
  if (!view || !isRobberPhase(view)) return null;
  const waiting = Object.keys(view.pendingDiscards ?? {}).length > 0;
  return (
    <div className="robber-banner" role="status" data-testid="robber-banner">
      <strong>{t('robber.banner.title')}</strong>
      <span>{waiting ? t('robber.banner.waiting') : t('robber.banner.body')}</span>
    </div>
  );
}
