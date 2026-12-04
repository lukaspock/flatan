// Game screen: the board in the middle, overlays around it (Plan 12.1).
//   top bar | scoreboard | board + action bar + log | hand
import { useShortcuts } from '../ui/hooks';
import { ActionBar } from '../ui/ActionBar';
import { BoardSlot } from '../ui/BoardSlot';
import { DiceStage } from '../ui/DiceStage';
import { CombatToasts } from '../ui/CombatToasts';
import { DiscardDialog } from '../ui/DiscardDialog';
import { GameOver } from '../ui/GameOver';
import { CheatSheet, HelpMenu } from '../ui/Help';
import { HandBar } from '../ui/HandBar';
import { LogDock } from '../ui/LogDock';
import { Scoreboard } from '../ui/Scoreboard';
import { OfferBanner, TradeDrawer } from '../ui/TradeDrawer';
import { RobberBanner } from '../ui/RobberBanner';
import { StructureTip } from '../ui/StructureTip';
import { TopBar } from '../ui/TopBar';
import { t } from '../ui/text';
import '../ui/game.css';

export function Game() {
  useShortcuts();
  return (
    <main className="game-root" id="main">
      <a
        className="skip-link"
        href="#board"
        onClick={(e) => {
          e.preventDefault();
          document.getElementById('board')?.focus();
        }}
      >
        {t('a11y.skipToBoard')}
      </a>
      <TopBar />
      <div className="game-main">
        <aside className="game-left">
          <Scoreboard />
          <LogDock />
        </aside>
        <div className="game-board" id="board" tabIndex={-1} aria-label={t('board.label')}>
          <BoardSlot />
          <DiceStage />
          <CombatToasts />
          <OfferBanner />
          <RobberBanner />
          <StructureTip />
        </div>
        <aside className="game-right">
          <ActionBar />
        </aside>
      </div>
      <HandBar />
      <TradeDrawer />
      <DiscardDialog />
      <GameOver />
      <HelpMenu />
      <CheatSheet />
    </main>
  );
}
