// The coach layer on top of the real Game screen: a speech-bubble card with the lesson text,
// a spotlight ring around the real UI element the step is about, progress, Back / Skip / Exit,
// keyboard shortcuts and a live region so screen readers hear every new step.
import { useEffect, useRef, useState } from 'react';
import { Dialog } from '../ui/Dialog';
import { useGame } from '../store/game';
import { useTutorial } from './store';
import { stepNumber } from './engine';
import { tt } from './text';
import './tutorial.css';

interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Position of the first visible element matching one of the selectors (polled: layout moves). */
function useAnchorBox(selectors: string[], key: string): Box | null {
  const [box, setBox] = useState<Box | null>(null);
  useEffect(() => {
    const measure = () => {
      for (const selector of selectors) {
        const el = document.querySelector<HTMLElement>(selector);
        const r = el?.getBoundingClientRect();
        if (r && r.width > 0 && r.height > 0) {
          const next = { left: r.left, top: r.top, width: r.width, height: r.height };
          setBox((old) =>
            old &&
            old.left === next.left &&
            old.top === next.top &&
            old.width === next.width &&
            old.height === next.height
              ? old
              : next,
          );
          return;
        }
      }
      setBox(null);
    };
    measure();
    const id = setInterval(measure, 250);
    window.addEventListener('resize', measure);
    return () => {
      clearInterval(id);
      window.removeEventListener('resize', measure);
    };
    // `key` changes with the step; the selector list is new on every render but equal in content
  }, [key, selectors.join('|')]); // eslint-disable-line react-hooks/exhaustive-deps
  return box;
}

const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.tagName === 'INPUT' ||
    target.tagName === 'TEXTAREA' ||
    target.tagName === 'SELECT' ||
    target.isContentEditable);

export function Coach() {
  const t = useTutorial();
  const { stepId, kind, index, stepCount, params, anchor, botBusy, confirmExit, complete } = t;
  // the step the player hid the card on; a new step shows the card again by itself
  const [hiddenOn, setHiddenOn] = useState<string | null>(null);
  const hidden = hiddenOn === stepId;
  const nextRef = useRef<HTMLButtonElement>(null);
  const box = useAnchorBox(anchor, stepId);

  // a new step: show the card again and, for read-only steps, put focus on Next
  useEffect(() => {
    if (kind === 'explain' && !complete && !document.querySelector('.modal-backdrop')) {
      nextRef.current?.focus({ preventScroll: true });
    }
  }, [stepId, kind, complete]);

  // keyboard: arrows move through the steps, Esc asks before leaving
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || isTyping(e.target)) return;
      const state = useTutorial.getState();
      if (document.querySelector('.modal-backdrop') || state.confirmExit || state.complete) return;
      if (e.key === 'ArrowRight' && state.kind === 'explain') {
        e.preventDefault();
        state.next();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        state.back();
      } else if (e.key === 'Escape') {
        const g = useGame.getState();
        const busy = g.selection || g.pending || g.drawer || g.mode || g.target;
        if (!busy) {
          e.preventDefault();
          state.askExit(true);
        }
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  if (complete) return null;
  const title = tt(`tut.${stepId}.title`, params);
  const body = tt(`tut.${stepId}.body`, params);

  return (
    <>
      {box && !hidden && (
        <div
          className="coach-spot"
          aria-hidden
          style={{
            left: box.left - 6,
            top: box.top - 6,
            width: box.width + 12,
            height: box.height + 12,
          }}
        />
      )}
      {hidden ? (
        <button className="coach-peek primary" onClick={() => setHiddenOn(null)}>
          {tt('tut.ui.show')}
        </button>
      ) : (
        <section className="coach" role="region" aria-label={tt('tut.ui.coach')}>
          <div className="coach-top">
            <span className="coach-progress">
              {tt('tut.ui.progress', {
                n: stepNumber({ index, progress: 0 }, stepCount),
                total: stepCount,
              })}
            </span>
            <div
              className="coach-bar"
              role="progressbar"
              aria-valuemin={1}
              aria-valuemax={stepCount}
              aria-valuenow={index + 1}
            >
              <span style={{ width: `${((index + 1) / stepCount) * 100}%` }} />
            </div>
            <button className="link" onClick={() => setHiddenOn(stepId)}>
              {tt('tut.ui.hide')}
            </button>
          </div>
          <div className="coach-live" aria-live="polite" aria-atomic="true">
            <h2>{title}</h2>
            <p>{body}</p>
          </div>
          {kind === 'do' && (
            <p className="coach-try" role="status">
              {botBusy ? tt('tut.ui.wait') : tt('tut.ui.try')}
            </p>
          )}
          <div className="coach-buttons">
            <button onClick={t.back} disabled={index === 0}>
              {tt('tut.ui.back')}
            </button>
            {kind === 'explain' ? (
              <button ref={nextRef} className="primary" onClick={t.next}>
                {tt('tut.ui.next')}
              </button>
            ) : (
              <button onClick={t.skip}>{tt('tut.ui.skip')}</button>
            )}
            <button className="link" onClick={() => t.askExit(true)}>
              {tt('tut.ui.exit')}
            </button>
          </div>
          {index === 0 && <p className="coach-keys small muted">{tt('tut.ui.keys')}</p>}
        </section>
      )}
      {confirmExit && (
        <Dialog titleId="tut-exit-title" onClose={() => t.askExit(false)}>
          <h2 id="tut-exit-title">{tt('tut.ui.exitTitle')}</h2>
          <p>{tt('tut.ui.exitBody')}</p>
          <div className="row">
            <button className="primary" onClick={() => t.askExit(false)}>
              {tt('tut.ui.exitCancel')}
            </button>
            <button onClick={t.exit}>{tt('tut.ui.exitConfirm')}</button>
          </div>
        </Dialog>
      )}
    </>
  );
}
