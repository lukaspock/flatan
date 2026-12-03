import { Game } from './screens/Game';
import { useSession } from './store/session';
import { ConnectionBanner } from './ui/ConnectionBanner';
import { Lobby } from './ui/Lobby';
import { Toasts } from './ui/Toasts';

export function App() {
  const started = useSession((s) => s.room?.started ?? false);
  return (
    <>
      <ConnectionBanner />
      {started ? <Game /> : <Lobby />}
      <Toasts />
    </>
  );
}
