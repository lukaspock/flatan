// The recap shown when the last step is done: sets the flag (in the store) and leads back out.
import { useSession } from '../store/session';
import { Dialog } from '../ui/Dialog';
import { useTutorial } from './store';
import { tt } from './text';

const RECAP = ['r1', 'r2', 'r3', 'r4', 'r5', 'r6'] as const;

export function TutorialComplete() {
  const complete = useTutorial((s) => s.complete);
  const exit = useTutorial((s) => s.exit);
  const hasGame = useSession((s) => s.parked !== null);
  if (!complete) return null;
  return (
    <Dialog titleId="tut-done-title" onClose={exit}>
      <h2 id="tut-done-title">{tt('tut.done.title')}</h2>
      <p>{tt('tut.done.intro')}</p>
      <ul className="tut-recap">
        {RECAP.map((r) => (
          <li key={r}>{tt(`tut.done.${r}`)}</li>
        ))}
      </ul>
      <div className="row">
        {hasGame ? (
          <button className="primary" onClick={exit}>
            {tt('tut.done.game')}
          </button>
        ) : (
          <>
            <button
              className="primary"
              onClick={() => {
                exit();
                setTimeout(() => document.getElementById('lobby-name')?.focus(), 50);
              }}
            >
              {tt('tut.done.lobby')}
            </button>
            <button onClick={exit}>{tt('tut.done.menu')}</button>
          </>
        )}
      </div>
    </Dialog>
  );
}
