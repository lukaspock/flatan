// The Game screen with the coach on top, shown while the offline tutorial runs.
import { Game } from '../screens/Game';
import { Coach } from './Coach';
import { TutorialComplete } from './TutorialComplete';

export function TutorialGame() {
  return (
    <>
      <Game />
      <Coach />
      <TutorialComplete />
    </>
  );
}
