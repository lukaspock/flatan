// The ONE place where the Game screen gets its board: connects the PixiJS <Board/> to the stores.
// Legal targets are highlighted from `legalActions` (any vertex/edge/hex a legal command points at).
import { useMemo } from 'react';
import { legalActions } from '@catan/shared';
import { Board } from '../board';
import type { BoardHints } from '../board';
import { useGame } from '../store/game';
import { useSession } from '../store/session';

export function BoardSlot() {
  const view = useSession((s) => s.view);
  const { select, selection } = useGame();

  const hints = useMemo<BoardHints>(() => {
    if (!view) return {};
    const vertices = new Set<string>();
    const edges = new Set<string>();
    const hexes = new Set<string>();
    for (const a of legalActions(view, selection ?? null)) {
      if (!a.enabled) continue;
      const c = a.command as Record<string, unknown>;
      if (typeof c.vertex === 'string') vertices.add(c.vertex);
      if (typeof c.edge === 'string') edges.add(c.edge);
      if (typeof c.hex === 'string') hexes.add(c.hex);
      if (Array.isArray(c.path) && typeof c.path.at(-1) === 'string') vertices.add(c.path.at(-1));
    }
    return { vertices: [...vertices], edges: [...edges], hexes: [...hexes] };
  }, [view, selection]);

  if (!view) return null;
  return (
    <div className="board-slot">
      <Board view={view} selection={selection} onSelect={(s) => select(s)} hints={hints} />
    </div>
  );
}
