// The ONE place where the Game screen gets its board: connects the PixiJS <Board/> to the stores.
// With one of my stacks selected the board highlights where it can go (green), what it can attack
// (red) and previews the path under the mouse; otherwise legal targets come from `legalActions`
// (any vertex/edge/hex a legal command points at).
import { useEffect, useMemo, useRef } from 'react';
import { legalActions } from '@catan/shared';
import { Board } from '../board';
import type { BoardHandleWithDebug, BoardHints } from '../board';
import { useGame } from '../store/game';
import { useSession } from '../store/session';
import { hintsForStack, planStack } from './moves';

export function BoardSlot() {
  const view = useSession((s) => s.view);
  const { select, selection, mode, target, moveUnits, setHover } = useGame();
  // hovering only matters while a stack is selected (path preview)
  const hover = useGame((s) => (selection?.kind === 'stack' ? s.hover : null));

  const handle = useRef<BoardHandleWithDebug | null>(null);
  // Dev only: lets the harness / console move the camera (window.__board.current.focusOn(id)).
  useEffect(() => {
    if (import.meta.env.DEV) (window as unknown as { __board?: unknown }).__board = handle;
  }, []);

  const plan = useMemo(
    () => (view && selection?.kind === 'stack' ? planStack(view, selection.id) : null),
    [view, selection],
  );

  const hints = useMemo<BoardHints>(() => {
    if (!view) return {};
    if (plan) return hintsForStack(view, plan, { mode, target, moveUnits }, hover);
    const vertices = new Set<string>();
    const edges = new Set<string>();
    const hexes = new Set<string>();
    for (const a of legalActions(view, selection ?? null)) {
      if (!a.enabled) continue;
      const c = a.command as Record<string, unknown>;
      if (typeof c.vertex === 'string') vertices.add(c.vertex);
      if (typeof c.edge === 'string') edges.add(c.edge);
      if (typeof c.hex === 'string') hexes.add(c.hex);
    }
    return { vertices: [...vertices], edges: [...edges], hexes: [...hexes] };
  }, [view, selection, plan, mode, target, moveUnits, hover]);

  if (!view) return null;
  return (
    <div className="board-slot">
      <Board
        ref={handle}
        view={view}
        selection={selection}
        onSelect={(s) => select(s)}
        onHover={setHover}
        hints={hints}
      />
    </div>
  );
}
