// The build menu next to the cursor: click a spot on the board and its actions pop up right there
// (to the right of where you clicked), so you never have to travel to the action bar on the right.
// It shows the same legal actions as the action bar; Esc or a click on empty ground closes it.
import { useLayoutEffect, useRef, useState } from 'react';
import type { Selection } from '@catan/shared';
import { useGame } from '../store/game';
import { useSession } from '../store/session';
import { ActionButton } from './ActionBar';
import { actionsFor, isRobberPhase } from './derive';

export interface Anchor {
  x: number;
  y: number;
}

const GAP = 18; // distance from the click to the popup
const MARGIN = 8; // keep this far from the board edge

export function BoardPopup({ anchor }: { anchor: Anchor | null }) {
  const view = useSession((s) => s.view);
  const selection = useGame((s) => s.selection);
  const pending = useGame((s) => s.pending);
  const inFlight = useGame((s) => s.inFlight);
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

  const shown = popupActions(view, selection, pending !== null);

  // place it right of the click; flip to the left / slide up when it would leave the board
  useLayoutEffect(() => {
    const el = ref.current;
    const box = el?.offsetParent;
    if (!el || !anchor || !(box instanceof HTMLElement)) return;
    let left = anchor.x + GAP;
    if (left + el.offsetWidth > box.clientWidth - MARGIN) left = anchor.x - GAP - el.offsetWidth;
    left = Math.max(MARGIN, left);
    const top = Math.min(
      Math.max(MARGIN, anchor.y - 18),
      Math.max(MARGIN, box.clientHeight - el.offsetHeight - MARGIN),
    );
    setPos((p) => (p && p.left === left && p.top === top ? p : { left, top }));
  }, [anchor, shown.length, selection]);

  if (!view || !anchor || shown.length === 0) return null;
  return (
    <div
      ref={ref}
      className="board-popup"
      role="menu"
      style={{
        left: pos?.left ?? anchor.x + GAP,
        top: pos?.top ?? anchor.y - 18,
        visibility: pos ? 'visible' : 'hidden',
      }}
      onPointerDown={(e) => e.stopPropagation()}
    >
      {shown.map((a, i) => (
        <ActionButton
          key={`${a.command.type}-${i}`}
          action={a}
          busy={inFlight > 0}
          onDone={() => useGame.getState().select(null)}
        />
      ))}
    </div>
  );
}

/** The actions worth a popup: the ones for a clicked vertex or edge (units and stacks keep their panel). */
function popupActions(
  view: ReturnType<typeof useSession.getState>['view'],
  selection: Selection,
  placing: boolean,
) {
  if (!view || !selection || placing || view.winner) return [];
  if (selection.kind !== 'vertex' && selection.kind !== 'edge') return [];
  if (isRobberPhase(view)) return [];
  // recruiting has its own panel with unit stats: keep it out of the little popup
  return actionsFor(view, selection).filter((a) => a.command.type !== 'recruit');
}
