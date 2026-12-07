import { initAudio } from './audio';
import { useLang } from './i18n';
import { Game } from './screens/Game';
import { useSession } from './store/session';
import { ConnectionBanner } from './ui/ConnectionBanner';
import { Lobby } from './ui/Lobby';
import { TutorialGame } from './tutorial/TutorialGame';
import { Toasts } from './ui/Toasts';
import { AudioControls } from './ui/AudioControls';
import { useSoundEvents } from './useSoundEvents';

initAudio();

export function App() {
  useSoundEvents();
  const started = useSession((s) => s.room?.started ?? false);
  const offline = useSession((s) => s.offline);
  const lang = useLang((s) => s.lang);
  // keyed by language: switching remounts the tree so every t() call is evaluated again
  return (
    <div key={lang} className="app-root" lang={lang}>
      <ConnectionBanner />
      {offline ? <TutorialGame /> : started ? <Game /> : <Lobby />}
      <Toasts />
      <AudioControls />
    </div>
  );
}
