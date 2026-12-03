import { describe, expect, it } from 'vitest';
import { TutorialSession } from './session';

const sync = (fn: () => void) => {
  fn();
  return () => {};
};

describe('skipping', () => {
  it('skipping every step reaches the end', () => {
    const s = new TutorialSession({
      names: { me: 'You', bot: 'Bot' },
      schedule: sync,
      botDelay: 0,
    });
    const seen: string[] = [];
    for (let i = 0; i < 80 && !s.complete; i++) {
      const id = s.step?.id as string;
      seen.push(id);
      s.step?.hints?.(s.context); // every step's hints work in its own world
      s.step?.focus?.(s.context);
      const before = s.cursor.index;
      s.flushBot();
      s.skip();
      if (s.cursor.index === before) throw new Error(`stuck on ${id} (${seen.length})`);
    }
    expect(s.complete).toBe(true);
  });
});
