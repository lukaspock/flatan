// Fade-out for things that simply unmount: when the element is removed, a harmless copy stays in
// its parent for a moment and plays the ".is-leaving" animation (see game.css), then disappears.
// This way every pop-up can leave smoothly without each parent having to delay its own unmount.
import { useEffect, type RefObject } from 'react';

export const LEAVE_MS = 240;

export function useLeaveGhost(ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const node = ref.current;
    const parent = node?.parentElement;
    if (!node || !parent) return;
    return () => {
      // A StrictMode test-unmount leaves the node in the page: only a real removal gets a ghost.
      if (node.isConnected || !parent.isConnected) return;
      if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
      const ghost = node.cloneNode(true) as HTMLElement;
      ghost.removeAttribute('id');
      for (const el of ghost.querySelectorAll('[id]')) el.removeAttribute('id');
      ghost.classList.add('is-leaving');
      ghost.setAttribute('aria-hidden', 'true');
      ghost.setAttribute('inert', '');
      parent.appendChild(ghost);
      window.setTimeout(() => ghost.remove(), LEAVE_MS);
    };
  }, [ref]);
}

/**
 * Ref callback version for elements that a component shows and hides itself
 * (`<div ref={leaveGhostRef}>`): works without a wrapper component. Stable on purpose.
 */
export function leaveGhostRef(node: HTMLElement | null) {
  const parent = node?.parentElement;
  if (!node || !parent) return;
  return () => {
    // wait until React has finished: a StrictMode test-unmount leaves the node in the page
    queueMicrotask(() => {
      if (node.isConnected || !parent.isConnected) return;
      if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
      const ghost = node.cloneNode(true) as HTMLElement;
      ghost.removeAttribute('id');
      for (const el of ghost.querySelectorAll('[id]')) el.removeAttribute('id');
      ghost.classList.add('is-leaving');
      ghost.setAttribute('aria-hidden', 'true');
      ghost.setAttribute('inert', '');
      parent.appendChild(ghost);
      window.setTimeout(() => ghost.remove(), LEAVE_MS);
    });
  };
}
