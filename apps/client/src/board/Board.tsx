// <Board/>: React wrapper around the PixiJS renderer.
//   <Board ref={handle} view={playerView} selection={sel} onSelect={setSel} hints={hints} />
// The renderer is created once; view / selection / hints are pushed into it from effects.
import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { PlayerView } from '@catan/shared';
import { BoardRenderer } from './BoardRenderer';
import type { BenchmarkResult } from './BoardRenderer';
import { t } from '../i18n';
import { Minimap } from './Minimap';
import type { BoardHandle, BoardHints, BoardSelection } from './types';
import './board.css';

export interface BoardProps {
  view: PlayerView;
  selection?: BoardSelection | null;
  /** Called with the clicked target, or null when empty ground / fog was clicked. */
  onSelect?: (selection: BoardSelection | null) => void;
  /** Called when the mouse hovers a different target (null when nothing). */
  onHover?: (selection: BoardSelection | null) => void;
  /** Legal targets to highlight. */
  hints?: BoardHints;
  /** Pointer-down position inside the board (px from its top-left), for popups next to the cursor. */
  onPointerDownAt?: (point: { x: number; y: number }) => void;
  /** Extra overlays drawn on top of the board (positioned relative to it). */
  children?: ReactNode;
  /** Show the minimap (default true). */
  showMinimap?: boolean;
  /** Show the zoom / capital / fit buttons (default true). */
  showControls?: boolean;
  className?: string;
}

export interface BoardHandleWithDebug extends BoardHandle {
  /** Debug: pan + zoom for `ms` milliseconds and return CPU cost per frame. */
  benchmark(ms: number): Promise<BenchmarkResult>;
}

export const Board = forwardRef<BoardHandleWithDebug, BoardProps>(function Board(
  {
    view,
    selection = null,
    onSelect,
    onHover,
    hints,
    onPointerDownAt,
    children,
    showMinimap = true,
    showControls = true,
    className,
  },
  ref,
) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [renderer, setRenderer] = useState<BoardRenderer | null>(null);
  const [failed, setFailed] = useState(false);

  // latest callbacks without recreating the renderer
  const cb = useRef({ onSelect, onHover });
  cb.current = { onSelect, onHover };
  const latest = useRef({ view, selection, hints });
  latest.current = { view, selection, hints };

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const r = new BoardRenderer(host, {
      onSelect: (s) => cb.current.onSelect?.(s),
      onHover: (s) => cb.current.onHover?.(s),
    });
    let alive = true;
    r.init().then(
      () => {
        if (!alive) return;
        r.setView(latest.current.view);
        r.setHints(latest.current.hints);
        r.setSelection(latest.current.selection);
        setRenderer(r);
      },
      (err: unknown) => {
        console.error('Board failed to start', err);
        if (alive) setFailed(true);
      },
    );
    return () => {
      alive = false;
      setRenderer(null);
      r.destroy();
    };
  }, []);

  useEffect(() => renderer?.setView(view), [renderer, view]);
  useEffect(() => renderer?.setHints(hints), [renderer, hints]);
  useEffect(() => renderer?.setSelection(selection), [renderer, selection]);

  useImperativeHandle(
    ref,
    () => ({
      focusOn: (id, o) => renderer?.focusOn(id, o),
      focusCapital: (o) => renderer?.focusCapital(o),
      zoomBy: (f) => renderer?.zoomBy(f),
      fitExplored: () => renderer?.fitExplored(),
      benchmark: (ms) =>
        renderer?.benchmark(ms) ??
        Promise.resolve({
          frames: 0,
          cpuAvgMs: 0,
          cpuMaxMs: 0,
          visibleObjects: 0,
          totalObjects: 0,
        }),
    }),
    [renderer],
  );

  return (
    <div
      className={`board-root${className ? ` ${className}` : ''}`}
      onPointerDown={(e) => {
        if ((e.target as HTMLElement).closest('.board-popup, .board-controls, .board-minimap'))
          return;
        const box = e.currentTarget.getBoundingClientRect();
        onPointerDownAt?.({ x: e.clientX - box.left, y: e.clientY - box.top });
      }}
    >
      <div ref={hostRef} className="board-host" />
      {failed && <div className="board-error">{t('board.error')}</div>}
      {renderer && showControls && (
        <div className="board-controls">
          <button
            type="button"
            title={t('board.focus')}
            aria-label={t('board.focus')}
            onClick={() => renderer.focusCapital()}
          >
            ⌖
          </button>
          <button
            type="button"
            title={t('board.zoomIn')}
            aria-label={t('board.zoomIn')}
            onClick={() => renderer.zoomBy(1.4)}
          >
            +
          </button>
          <button
            type="button"
            title={t('board.zoomOut')}
            aria-label={t('board.zoomOut')}
            onClick={() => renderer.zoomBy(1 / 1.4)}
          >
            −
          </button>
          <button
            type="button"
            title={t('board.fit')}
            aria-label={t('board.fit')}
            onClick={() => renderer.fitExplored()}
          >
            ⤢
          </button>
        </div>
      )}
      {renderer && showMinimap && <Minimap view={view} renderer={renderer} />}
      {children}
    </div>
  );
});
