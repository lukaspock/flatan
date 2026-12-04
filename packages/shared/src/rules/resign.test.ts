import { describe, expect, it } from 'vitest';
import { applyErr, applyOk, makeSetupGame, makeSmallGame, withTurn } from '../testing/fixtures';

describe('game:resign', () => {
  it('is refused during setup and for a solo game', () => {
    expect(applyErr(makeSetupGame(), 'p1', { type: 'game:resign' })).toMatch(/setup/);
    expect(applyErr(makeSmallGame(1), 'p1', { type: 'game:resign' })).toMatch(/only player/);
  });

  it('removes everything the player owns and marks them eliminated', () => {
    const { state, events } = applyOk(makeSmallGame(3), 'p2', { type: 'game:resign' });
    expect(state.players[1]?.eliminated).toBe(true);
    expect(Object.values(state.structures).some((s) => s.owner === 'p2')).toBe(false);
    expect(Object.values(state.roads).some((r) => r.owner === 'p2')).toBe(false);
    expect(Object.values(state.stacks).some((s) => s.owner === 'p2')).toBe(false);
    expect(state.beacons['p2']).toBeUndefined();
    expect(state.winner).toBeUndefined();
    expect(events[0]).toMatchObject({ kind: 'eliminated', public: true });
    // the others are untouched and it is still p1's turn
    expect(state.turn.index).toBe(0);
    expect(Object.values(state.structures).some((s) => s.owner === 'p1')).toBe(true);
  });

  it('passes the turn on when the active player leaves, skipping nobody else', () => {
    const { state } = applyOk(makeSmallGame(3), 'p1', { type: 'game:resign' });
    expect(state.turn).toMatchObject({ index: 1, phase: 'roll', n: 1 });
  });

  it('skips players who already left when the turn moves on', () => {
    let { state } = applyOk(makeSmallGame(3), 'p2', { type: 'game:resign' });
    ({ state } = applyOk(state, 'p1', { type: 'turn:end' }));
    expect(state.turn.index).toBe(2); // p2 is out, so p3 is next
  });

  it('crowns the last player standing', () => {
    const { state, events } = applyOk(makeSmallGame(2), 'p2', { type: 'game:resign' });
    expect(state.winner).toBe('p1');
    expect(state.turn.phase).toBe('ended');
    expect(events.some((e) => e.kind === 'victory')).toBe(true);
  });

  it('cannot be used twice and drops an open trade offer of the leaver', () => {
    let g = withTurn(makeSmallGame(3), 'p1', 'main');
    g = { ...g, tradeOffer: { from: 'p2', give: { wood: 1 }, get: { ore: 1 } } };
    const { state } = applyOk(g, 'p2', { type: 'game:resign' });
    expect(state.tradeOffer).toBeUndefined();
    expect(applyErr(state, 'p2', { type: 'game:resign' })).toMatch(/already left/);
  });
});
