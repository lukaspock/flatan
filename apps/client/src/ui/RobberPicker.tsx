// Robber step in the side panel: only the instruction. Moving the robber (and choosing whom to
// steal from) happens in the little popup on the board, next to the clicked hex.
import { t } from './text';

export function RobberPicker() {
  return (
    <div className="robber-picker" data-testid="robber-picker">
      <h3>{t('robber.banner.title')}</h3>
      <p className="hint">{t('robber.hint')}</p>
    </div>
  );
}
