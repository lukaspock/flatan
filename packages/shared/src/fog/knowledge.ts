// Persistent per-player knowledge: explored hexes, ghosts and readable log entries (Plan 7).
//
// CONTRACT: `updateKnowledge(state)` is a pure function (returns a new state, `rev` unchanged).
// The server (or applyCommand) MUST call it after every successful command and after creating
// the game: `state = updateKnowledge(result.state)`. It is what remembers things a player saw
// and then lost sight of (explored hexes, ghosts, log lines). `buildView` is still correct if
// the call was forgotten, because it recomputes the same knowledge from current visibility on
// the fly, but anything that was visible only between two calls is then lost.
// A command that moves a unit over several vertices should also call `revealFrom` for the
// vertices passed through, otherwise terrain seen only on the way is not remembered.
import { hexNeighbours, isVertexId, parseHexId } from '../coords';
import type { Ghost, GameState, HexId, Knowledge, PlayerId, Stack, VertexId } from '../types';
import { structureLevel } from '../structures';
import { computeVisible, hexesSeenFrom, isLocationVisible, isVertexVisible } from './vision';

/** Hexes of the player's home island plus the ring around it (so the coast and sea are known). */
export function homeHexes(state: GameState, playerId: PlayerId): HexId[] {
  const me = state.players.find((p) => p.id === playerId);
  if (!me) return [];
  const out = new Set<HexId>();
  for (const [id, hex] of Object.entries(state.hexes)) {
    if (hex.island !== me.homeIsland || hex.terrain === 'sea') continue;
    out.add(id);
    for (const n of hexNeighbours(parseHexId(id))) {
      const nid = `${n.q},${n.r}`;
      if (state.hexes[nid]) out.add(nid);
    }
  }
  return [...out];
}

/** Hexes touching any player's beacon: explored for everybody, permanently (Plan 7.3). */
export function beaconHexes(state: GameState): HexId[] {
  const out = new Set<HexId>();
  for (const vertex of Object.values(state.beacons)) {
    for (const h of hexesSeenFrom(state.hexes, vertex, 1)) out.add(h);
  }
  return [...out];
}

function stackGhost(stack: Stack, rev: number): Ghost {
  const count = Object.values(stack.units).reduce((a, n) => a + (n ?? 0), 0);
  return { owner: stack.owner, kind: 'stack', level: count, seenAtRev: rev };
}

/**
 * The knowledge this player has NOW: stored knowledge plus everything visible at this moment.
 * Pure; does not touch `state`. `visible` may be passed in to avoid recomputing it.
 */
export function refreshKnowledge(
  state: GameState,
  playerId: PlayerId,
  visible: ReadonlySet<HexId> = computeVisible(state, playerId),
  /**
   * Show the home island while the starting settlements are placed (the player has to see where
   * to build). Never stored: once the game is running the rest of the island must be scouted.
   */
  withHome: boolean = state.turn.phase === 'setup',
): Knowledge {
  const prev = state.knowledge[playerId];
  const fog = state.settings.fog;

  const explored = new Set<HexId>(prev?.explored ?? []);
  for (const h of visible) explored.add(h);
  if (withHome) for (const h of homeHexes(state, playerId)) explored.add(h);
  for (const h of beaconHexes(state)) explored.add(h);
  if (!fog) for (const h of Object.keys(state.hexes)) explored.add(h);

  const ghosts: Record<string, Ghost> = { ...(prev?.ghosts ?? {}) };
  const rev = state.rev;
  if (fog) {
    // Anything we can see right now is live: its old ghost is obsolete (also when it is gone).
    for (const key of Object.keys(ghosts)) {
      const live = isVertexId(key)
        ? isVertexVisible(key, visible)
        : key.split('|').some((h) => visible.has(h));
      if (live) delete ghosts[key];
    }
    for (const [vertex, s] of Object.entries(state.structures)) {
      if (s.owner === playerId || !isVertexVisible(vertex, visible)) continue;
      ghosts[vertex] = {
        owner: s.owner,
        kind: s.kind,
        level: structureLevel(s.kind),
        seenAtRev: rev,
        port: s.port,
        castle: s.castle,
        ...(s.archetype ? { archetype: s.archetype } : {}),
      };
    }
    for (const stack of Object.values(state.stacks)) {
      if (stack.owner === playerId || state.structures[stack.vertex]) continue;
      if (isVertexVisible(stack.vertex, visible)) ghosts[stack.vertex] = stackGhost(stack, rev);
    }
    for (const [edge, road] of Object.entries(state.roads)) {
      if (road.owner === playerId || !isLocationVisible(edge, visible)) continue;
      ghosts[edge] = { owner: road.owner, kind: 'road', level: 0, seenAtRev: rev };
    }
    // Beacons are known to everybody: show a last-seen settlement when not currently in sight.
    for (const [owner, vertex] of Object.entries(state.beacons)) {
      if (owner === playerId || ghosts[vertex] || isVertexVisible(vertex, visible)) continue;
      if (state.structures[vertex]) {
        ghosts[vertex] = { owner, kind: 'settlement', level: 1, seenAtRev: rev };
      }
    }
  }

  // Log lines: judged once, when first seen by this updater, against what is visible then.
  const seenLog = [...(prev?.seenLog ?? [])];
  let logCursor = prev?.logCursor ?? 0;
  for (const entry of state.log) {
    if (entry.id <= logCursor) continue;
    if (entry.at?.some((id) => isLocationVisible(id, visible))) seenLog.push(entry.id);
    logCursor = Math.max(logCursor, entry.id);
  }

  return { explored: [...explored].sort(), ghosts, seenLog, logCursor };
}

/** Refresh the knowledge of every player. See the contract at the top of this file. */
export function updateKnowledge(state: GameState): GameState {
  const knowledge: GameState['knowledge'] = {};
  for (const p of state.players)
    knowledge[p.id] = refreshKnowledge(state, p.id, computeVisible(state, p.id), false);
  return { ...state, knowledge };
}

/**
 * Mark the hexes seen from `vertices` at `radius` as explored for a player (for movement along a
 * path: every vertex passed through reveals terrain even if the unit ends elsewhere).
 */
export function revealFrom(
  state: GameState,
  playerId: PlayerId,
  vertices: VertexId[],
  radius: number,
): GameState {
  const prev = state.knowledge[playerId] ?? { explored: [], ghosts: {} };
  const explored = new Set(prev.explored);
  for (const v of vertices) for (const h of hexesSeenFrom(state.hexes, v, radius)) explored.add(h);
  return {
    ...state,
    knowledge: { ...state.knowledge, [playerId]: { ...prev, explored: [...explored].sort() } },
  };
}
