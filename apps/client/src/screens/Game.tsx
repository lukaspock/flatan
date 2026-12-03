// Game screen: composes the board (board/) and the overlays (ui/). Placeholder for now.
import { BoardCanvas } from '../board/BoardCanvas';
import { t } from '../i18n';
import { Hud } from '../ui/Hud';

export function Game() {
  return (
    <main className="screen game">
      <h1>{t('game.title')}</h1>
      <p className="muted">{t('game.placeholder')}</p>
      <BoardCanvas />
      <Hud />
    </main>
  );
}
