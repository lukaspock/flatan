// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { mockView, setup } from '../test/helpers';
import { useSession } from './session';

describe('view ordering', () => {
  it('accepts newer views and ignores older ones', () => {
    setup(null);
    useSession.getState().setView(mockView('main', { rev: 5 }));
    useSession.getState().setView(mockView('main', { rev: 3 }));
    expect(useSession.getState().view?.rev).toBe(5);
    useSession.getState().setView(mockView('main', { rev: 6 }));
    expect(useSession.getState().view?.rev).toBe(6);
  });

  it('accepts a low rev when it belongs to a different game', () => {
    setup(null);
    useSession.getState().setView(mockView('main', { rev: 9 }));
    useSession.getState().setView(mockView('main', { rev: 1, gameId: 'other' }));
    expect(useSession.getState().view?.gameId).toBe('other');
  });
});
