// Mandatory no-leak tests (Plan 7.5): random states, every player, the serialised view is compared
// with the omniscient state. The oracle below recomputes vision with plain hex distances, so it
// does not share code with fog/vision.ts.
import { describe, expect, it } from 'vitest';
import { buildView, updateKnowledge } from '../fog';
import { balance } from '../config';
import { hexDistance, hexesOfVertex, parseHexId } from '../coords';
import type { GameState, HexId, PlayerId, UnitType } from '../types';
import { randomState } from './stateBuilder';

function oracleVisible(s: GameState, pid: PlayerId): Set<HexId> {
  const sources: Array<[string, number]> = [];
  for (const [v, st] of Object.entries(s.structures)) {
    if (st.owner !== pid) continue;
    const base = balance.structures[st.kind].vision;
    sources.push([
      v,
      base +
        (st.archetype === 'fortress' ? balance.archetypes.fortress.visionBonus : 0) +
        (st.archetype === 'port' ? balance.archetypes.port.visionBonus : 0),
    ]);
  }
  for (const stack of Object.values(s.stacks)) {
    if (stack.owner !== pid) continue;
    const r = Math.max(
      ...(Object.keys(stack.units) as UnitType[]).map((u) =>
        stack.units[u] ? balance.units[u].vision : 0,
      ),
    );
    sources.push([stack.vertex, r]);
  }
  const out = new Set<HexId>();
  for (const id of Object.keys(s.hexes)) {
    const h = parseHexId(id);
    if (
      sources.some(([v, r]) => hexesOfVertex(v).some((x) => hexDistance(h, parseHexId(x)) <= r - 1))
    )
      out.add(id);
  }
  return out;
}

function inVision(id: string, vis: Set<HexId>): boolean {
  return id.split('|').some((h) => vis.has(h));
}

const SEEDS = Array.from({ length: 60 }, (_, i) => 1000 + i * 7919);

describe('no leaks (fuzz)', () => {
  for (const seed of SEEDS) {
    it(`random state ${seed}`, () => {
      const state = updateKnowledge(randomState(seed));
      for (const p of state.players) {
        const view = buildView(state, p.id);
        const json = JSON.stringify(view);
        const vis = oracleVisible(state, p.id);

        // secrets
        expect(json).not.toMatch(/rngState|rngSeed|"seed"/);
        expect(json).not.toContain(String(state.seed));
        expect(json).not.toContain(String(state.rngState));

        // terrain and numbers only for explored hexes, and exactly those
        const known = new Set(Object.keys(view.explored));
        for (const id of vis) expect(known.has(id)).toBe(true);
        expect(json.match(/"terrain"/g)?.length ?? 0).toBe(known.size);
        const withNumber = Object.values(view.explored).filter(
          (h) => h.number !== undefined,
        ).length;
        expect(json.match(/"number"/g)?.length ?? 0).toBe(withNumber);
        for (const id of known) expect(view.explored[id]?.visible).toBe(vis.has(id));
        const home = state.players.find((q) => q.id === p.id)!.homeIsland;
        for (const [id, hex] of Object.entries(state.hexes)) {
          const isHome = hex.island === home && hex.terrain !== 'sea';
          const nearHome = Object.values(state.hexes).some(
            (o) => o.island === home && o.terrain !== 'sea' && hexDistance(hex, o) <= 1,
          );
          if (!vis.has(id) && !isHome && !nearHome && !isBeaconHex(state, id)) {
            expect(known.has(id)).toBe(false);
          }
        }

        // units: unseen stacks never appear (ids are unique tokens)
        for (const [id, stack] of Object.entries(state.stacks)) {
          if (stack.owner !== p.id && !inVision(stack.vertex, vis)) expect(json).not.toContain(id);
        }
        for (const stack of Object.values(view.stacks)) {
          if (stack.owner !== p.id) expect(stack).not.toHaveProperty('mpLeft');
        }

        // structures and roads
        for (const [v, st] of Object.entries(state.structures)) {
          const shown =
            v in view.structures || v in view.ghosts || Object.values(view.beacons).includes(v);
          if (st.owner === p.id) expect(view.structures[v]).toBeDefined();
          else if (!inVision(v, vis) && !shown) expect(json).not.toContain(`"${v}"`);
        }
        for (const e of Object.keys(state.roads)) {
          if (!inVision(e, vis) && !(e in view.ghosts)) expect(json).not.toContain(`"${e}"`);
        }

        // hands: only the own hand, others as counts
        expect(view.hand).toEqual(p.hand);
        expect(json.match(/"hand"/g)?.length).toBe(1);
        for (const pub of view.players) {
          expect(Object.keys(pub).sort()).toEqual([
            'cardCount',
            'colour',
            'connected',
            'devCardCount',
            'homeIsland',
            'id',
            'idle',
            'name',
            'vp',
          ]);
        }

        // development cards: my own list only (no turn numbers), others as a count
        expect(view.devCards.map((c) => c.kind)).toEqual((p.devCards ?? []).map((c) => c.kind));
        expect(json).not.toContain('boughtTurn');
        for (const q of view.players) {
          const real = state.players.find((x) => x.id === q.id)!;
          expect(q.devCardCount).toBe((real.devCards ?? []).length);
        }
        if (state.players.length > 1) {
          for (const other of state.players.filter((o) => o.id !== p.id)) {
            for (const c of other.devCards ?? []) {
              if (!(p.devCards ?? []).some((m) => m.kind === c.kind)) {
                expect(json).not.toContain(`"${c.kind}"`);
              }
            }
          }
        }

        // log: only public, own or seen-at-the-time entries
        for (const e of state.log) {
          const allowed =
            e.public ||
            e.actor === p.id ||
            (e.at !== undefined && e.at.some((a) => inVision(a, vis)));
          const present = json.includes(e.text);
          if (!allowed) expect(present).toBe(false);
        }
      }
    });
  }

  it('fog:false still hides hands, seed and rng state', () => {
    const state = updateKnowledge(randomState(42, false));
    for (const p of state.players) {
      const json = JSON.stringify(buildView(state, p.id));
      expect(json).not.toMatch(/rngState|"seed"/);
      expect(json.match(/"hand"/g)?.length).toBe(1);
    }
  });

  it('views built without updateKnowledge are no more revealing than with it', () => {
    for (const seed of SEEDS.slice(0, 15)) {
      const raw = randomState(seed);
      for (const p of raw.players) {
        const json = JSON.stringify(buildView(raw, p.id));
        expect(json).not.toMatch(/rngState|"seed"/);
        for (const stack of Object.values(raw.stacks)) {
          if (stack.owner !== p.id && !inVision(stack.vertex, oracleVisible(raw, p.id))) {
            expect(json).not.toContain(stack.id);
          }
        }
      }
    }
  });
});

function isBeaconHex(s: GameState, hex: string): boolean {
  return Object.values(s.beacons).some((v) => hexesOfVertex(v).includes(hex));
}
