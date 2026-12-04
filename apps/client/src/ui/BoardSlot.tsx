// The ONE place where the Game screen gets its board: connects the PixiJS <Board/> to the stores.
// With one of my stacks selected the board highlights where it can go (green), what it can attack
// (red) and previews the path under the mouse; otherwise legal targets come from `legalActions`
// (any vertex/edge/hex a legal command points at).
import { useEffect, useMemo, useRef, useState } from 'react';
import { legalActions } from '@catan/shared';
import { Board } from '../board';
import type { BoardHandleWithDebug, BoardHints } from '../board';
import { useGame } from '../store/game';
import { useSession } from '../store/session';
import { useTutorial } from '../tutorial/store';
import { BoardPopup, type Anchor } from './BoardPopup';
import { hintsForStack, planStack } from './moves';

export function BoardSlot() {
  const view = useSession((s) => s.view);
  const { select, selection, mode, target, moveUnits, setHover, recruitMode } = useGame();
  // hovering only matters while a stack is selected (path preview)
  const hover = useGame((s) => (selection?.kind === 'stack' ? s.hover : null));

  const handle = useRef<BoardHandleWithDebug | null>(null);
  // where the pointer went down last, and where the popup was opened from
  const lastDown = useRef<Anchor | null>(null);
  const [anchor, setAnchor] = useState<Anchor | null>(null);

  // Tutorial coach: the exact targets to click, and where the camera should look.
  const lesson = useTutorial((s) => s.hints);
  const lessonFocus = useTutorial((s) => s.focus);
  useEffect(() => {
    if (!lessonFocus) return;
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    // keep the target clear of the coach card that sits at the bottom of the board
    const card = document.querySelector('.coach')?.getBoundingClientRect().height ?? 0;
    // vertices and edges are small: come closer so the glowing target is easy to hit
    const zoom = lessonFocus.id.includes('|') ? 1.5 : 1;
    handle.current?.focusOn(lessonFocus.id, { animate: !reduced, offsetY: card / 2, zoom });
  }, [lessonFocus]);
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
    if (lesson) {
      // lesson steps light up only the spot to click (plus the selected stack's own reach)
      const own = plan ? hintsForStack(view, plan, { mode, target, moveUnits }, hover) : {};
      return {
        ...own,
        vertices: [...(own.vertices ?? []), ...(lesson.vertices ?? [])],
        edges: [...(own.edges ?? []), ...(lesson.edges ?? [])],
        hexes: [...(own.hexes ?? []), ...(lesson.hexes ?? [])],
        stacks: [...(own.stacks ?? []), ...(lesson.stacks ?? [])],
        attackVertices: [...(own.attackVertices ?? []), ...(lesson.attackVertices ?? [])],
        pillageEdges: [...(own.pillageEdges ?? []), ...(lesson.pillageEdges ?? [])],
        focusVertex: lesson.focusVertex ?? own.focusVertex,
      };
    }
    if (plan) return hintsForStack(view, plan, { mode, target, moveUnits }, hover);
    if (recruitMode) {
      // recruiting: light up every building of mine
      return {
        vertices: Object.entries(view.structures)
          .filter(([, st]) => st.owner === view.me)
          .map(([v]) => v),
      };
    }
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
  }, [view, selection, plan, mode, target, moveUnits, hover, lesson, recruitMode]);

  if (!view) return null;
  return (
    <div className="board-slot">
      <Board
        ref={handle}
        view={view}
        selection={selection}
        onSelect={(s) => {
          setAnchor(lastDown.current);
          select(s);
        }}
        onHover={setHover}
        onPointerDownAt={(p) => {
          lastDown.current = p;
        }}
        hints={hints}
      >
        <BoardPopup anchor={anchor} />
      </Board>
    </div>
  );
}
