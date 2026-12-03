// Dev harness for the board: open the client with `?harness=board` (optional: `&radius=15&explore=all`).
// Add `&war=1` for raiders, an enemy road and a castle next to my units: select one of my stacks to
// see its moves (green), enemies (red) and the path preview under the mouse.
// It feeds <Board/> a deterministic mock PlayerView, so no server or lobby is needed.
import { useEffect, useMemo, useRef, useState } from 'react';
import { edgesOfVertex, hexCorners, parseHexId } from '@catan/shared';
import { Board } from '../board';
import type { BoardHandleWithDebug, BoardHints, BoardSelection } from '../board';
import { hintsForStack, planStack } from '../ui/moves';
import { makeMockView } from './mockView';

type HintMode = 'none' | 'settlements' | 'roads' | 'stacks';

const panel: React.CSSProperties = {
  position: 'absolute',
  right: 12,
  top: 12,
  width: 250,
  padding: 12,
  borderRadius: 12,
  background: 'rgba(20,17,13,0.88)',
  color: '#fdf6e3',
  font: '13px system-ui, sans-serif',
  zIndex: 5,
};

export function BoardHarness() {
  const params = new URLSearchParams(window.location.search);
  const [radius, setRadius] = useState(Number(params.get('radius')) || 8);
  const exploreAll = params.get('explore') === 'all';
  const war = params.get('war') === '1';
  const view = useMemo(() => makeMockView({ radius, exploreAll, war }), [radius, exploreAll, war]);
  const [selection, setSelection] = useState<BoardSelection | null>(null);
  const [hover, setHover] = useState<BoardSelection | null>(null);
  const [mode, setMode] = useState<HintMode>('settlements');
  const [bench, setBench] = useState('');
  const handle = useRef<BoardHandleWithDebug | null>(null);

  const hints = useMemo<BoardHints>(() => {
    const plan = selection?.kind === 'stack' ? planStack(view, selection.id) : null;
    if (plan) {
      const ctx = { mode: null, target: null, moveUnits: null };
      return hintsForStack(view, plan, ctx, hover);
    }
    if (mode === 'none') return {};
    if (mode === 'stacks') {
      return {
        stacks: Object.values(view.stacks)
          .filter((s) => s.owner === view.me)
          .map((s) => s.id),
      };
    }
    if (mode === 'settlements') {
      const out = new Set<string>();
      for (const [id, hex] of Object.entries(view.explored)) {
        if (!hex.visible || hex.terrain === 'sea') continue;
        for (const v of hexCorners(parseHexId(id))) if (!view.structures[v]) out.add(v);
      }
      return { vertices: [...out].slice(0, 60) };
    }
    const out = new Set<string>();
    for (const [v, s] of Object.entries(view.structures)) {
      if (s.owner === view.me) for (const e of edgesOfVertex(v)) if (!view.roads[e]) out.add(e);
    }
    return { edges: [...out] };
  }, [mode, view, selection, hover]);

  useEffect(() => {
    (window as unknown as { __board?: unknown }).__board = handle;
  }, []);

  return (
    <div style={{ position: 'fixed', inset: 0 }}>
      <Board
        ref={handle}
        view={view}
        selection={selection}
        onSelect={setSelection}
        onHover={setHover}
        hints={hints}
      />
      <div style={panel}>
        <strong>Board harness</strong>
        <div style={{ margin: '6px 0' }}>
          Map radius:{' '}
          {[8, 15].map((r) => (
            <button key={r} type="button" onClick={() => setRadius(r)} disabled={radius === r}>
              {r}
            </button>
          ))}
        </div>
        <div style={{ margin: '6px 0' }}>
          Hints:{' '}
          {(['none', 'settlements', 'roads', 'stacks'] as HintMode[]).map((m) => (
            <button key={m} type="button" onClick={() => setMode(m)} disabled={mode === m}>
              {m}
            </button>
          ))}
        </div>
        <div>Selected: {selection ? `${selection.kind} ${selection.id}` : '-'}</div>
        <div>Hover: {hover ? `${hover.kind} ${hover.id}` : '-'}</div>
        <div style={{ marginTop: 6 }}>
          <button
            type="button"
            onClick={() =>
              handle.current
                ?.benchmark(3000)
                .then((r) =>
                  setBench(
                    `${r.frames} frames, cpu avg ${r.cpuAvgMs.toFixed(2)} ms, max ${r.cpuMaxMs.toFixed(1)} ms, drawn ${r.visibleObjects}/${r.totalObjects}`,
                  ),
                )
            }
          >
            Benchmark 3s
          </button>
          <div id="bench-result">{bench}</div>
        </div>
      </div>
    </div>
  );
}
