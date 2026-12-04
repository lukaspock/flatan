// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { mockView, setup } from '../test/helpers';
import { setTransport, useGame } from './game';
import { useToasts } from './toasts';

describe('send()', () => {
  it('returns the ack and shows no toast on success', async () => {
    const sent = setup(mockView());
    const ack = await useGame.getState().send({ type: 'turn:end' });
    expect(ack.ok).toBe(true);
    expect(sent).toEqual([{ type: 'turn:end' }]);
    expect(useToasts.getState().toasts).toHaveLength(0);
  });

  it('turns a failed ack into an error toast with the server message', async () => {
    setup(mockView(), { ok: false, error: 'You need 1 more brick.' });
    const ack = await useGame.getState().send({ type: 'build:road', edge: 'a|b' });
    expect(ack).toEqual({ ok: false, error: 'You need 1 more brick.' });
    const [toast] = useToasts.getState().toasts;
    expect(toast?.kind).toBe('error');
    expect(toast?.text).toBe('You need 1 more brick.');
  });

  it('shows a toast even when the transport throws', async () => {
    setup(mockView());
    setTransport(async () => {
      throw new Error('boom');
    });
    const ack = await useGame.getState().send({ type: 'turn:roll' });
    expect(ack.ok).toBe(false);
    expect(useToasts.getState().toasts).toHaveLength(1);
  });
});

describe('placing mode', () => {
  it('sends the build command when the matching spot is selected', async () => {
    const sent = setup(mockView());
    useGame.getState().setPending({ kind: 'road' });
    useGame.getState().select({ kind: 'edge', id: 'x|y' });
    await Promise.resolve();
    expect(sent).toEqual([{ type: 'build:road', edge: 'x|y' }]);
    expect(useGame.getState().pending).toBeNull();
  });

  it('keeps waiting when the wrong kind of spot is selected', () => {
    const sent = setup(mockView());
    useGame.getState().setPending({ kind: 'road' });
    useGame.getState().select({ kind: 'vertex', id: 'a|b|c' });
    expect(sent).toHaveLength(0);
    expect(useGame.getState().pending).toEqual({ kind: 'road' });
  });

  it('cancel() clears selection, pending build and drawer', () => {
    setup(mockView());
    useGame.setState({
      selection: { kind: 'hex', id: '0,0' },
      pending: { kind: 'settlement' },
      drawer: 'trade',
    });
    useGame.getState().cancel();
    const s = useGame.getState();
    expect([s.selection, s.pending, s.drawer]).toEqual([null, null, null]);
  });
});
