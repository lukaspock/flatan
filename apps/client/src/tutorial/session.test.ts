// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { START, isComplete } from './engine';
import { TutorialSession } from './session';
import { STEPS, commandsOf } from './steps';

const syncSession = () =>
  new TutorialSession({
    names: { me: 'You', bot: 'Bot' },
    schedule: (fn) => {
      fn();
      return () => undefined;
    },
    botDelay: 0,
  });

describe('offline tutorial session', () => {
  it('starts in the setup phase with fog on', () => {
    const s = syncSession();
    expect(s.view.setup?.activePlayer).toBe('p1');
    expect(s.state.settings.fog).toBe(true);
    expect(s.cursor).toEqual(START);
  });

  it('is played to the end by sending exactly the scripted commands', () => {
    const s = syncSession();
    const seen: string[] = [];
    for (let guard = 0; guard < 200 && !s.complete; guard++) {
      const step = s.step!;
      seen.push(step.id);
      if (step.kind === 'explain') {
        s.next();
        continue;
      }
      const planned = commandsOf(step, s.context);
      if (planned.length === 0) {
        s.reportUi({ target: s.context.layout.outpost, selection: null });
        continue;
      }
      for (const command of planned) {
        const ack = s.send(command);
        expect(ack, `${step.id}: ${JSON.stringify(command)}`).toEqual({ ok: true });
      }
    }
    expect(seen).toEqual(STEPS.map((x) => x.id));
    expect(isComplete(s.cursor, STEPS.length)).toBe(true);
  });
});
