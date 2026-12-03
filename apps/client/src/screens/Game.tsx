// Game screen: the board in the middle, overlays around it (Plan 12.1).
//   top bar | scoreboard | board + action bar + log | hand
import { useShortcuts } from '../ui/hooks';
import { ActionBar } from '../ui/ActionBar';
import { BoardSlot } from '../ui/BoardSlot';
import { CombatToasts } from '../ui/CombatToasts';
import { DiscardDialog } from '../ui/DiscardDialog';
import { GameOver } from '../ui/GameOver';
import { HandBar } from '../ui/HandBar';
import { LogDock } from '../ui/LogDock';
import { Scoreboard } from '../ui/Scoreboard';
import { OfferBanner, TradeDrawer } from '../ui/TradeDrawer';
import { TopBar } from '../ui/TopBar';
import '../ui/game.css';

export function Game() {
  useShortcuts();
  return (
    <main className="game-root">
      <TopBar />
      <div className="game-main">
        <aside className="game-left">
          <Scoreboard />
        </aside>
        <div className="game-board">
          <BoardSlot />
          <CombatToasts />
          <OfferBanner />
        </div>
        <aside className="game-right">
          <ActionBar />
          <LogDock />
        </aside>
      </div>
      <HandBar />
      <TradeDrawer />
      <DiscardDialog />
      <GameOver />
    </main>
  );
}
