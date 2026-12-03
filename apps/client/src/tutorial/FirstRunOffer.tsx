// The friendly "New here?" modal on the landing screen. It shows on the very first visit (and again
// a few days after "Maybe later"); "Don't ask again" silences it for good. The tutorial itself
// stays reachable from the Tutorial button.
import { useState } from 'react';
import { Dialog } from '../ui/Dialog';
import { markLater, shouldOffer, writeFlag } from './flag';
import { useTutorial } from './store';
import { tt } from './text';

export function FirstRunOffer() {
  const [open, setOpen] = useState(() => shouldOffer());
  const start = useTutorial((s) => s.start);
  if (!open) return null;
  const later = () => {
    markLater();
    setOpen(false);
  };
  return (
    <Dialog titleId="tut-offer-title" onClose={later}>
      <h2 id="tut-offer-title">{tt('tut.first.title')}</h2>
      <p>{tt('tut.first.body')}</p>
      <div className="row tut-offer-buttons">
        <button
          className="primary"
          onClick={() => {
            markLater(); // do not ask again right after they tried it
            setOpen(false);
            start();
          }}
        >
          {tt('tut.first.start')}
        </button>
        <button onClick={later}>{tt('tut.first.later')}</button>
        <button
          className="link"
          onClick={() => {
            writeFlag('never');
            setOpen(false);
          }}
        >
          {tt('tut.first.never')}
        </button>
      </div>
    </Dialog>
  );
}
