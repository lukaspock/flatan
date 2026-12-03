// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FirstRunOffer } from './FirstRunOffer';
import { LATER_MS, TUTORIAL_FLAG_KEY, readFlag, shouldOffer } from './flag';
import { tt } from './text';

beforeEach(() => localStorage.clear());
afterEach(cleanup);

describe('first-run offer', () => {
  it('appears on the first visit and "Maybe later" silences it for a while', () => {
    const first = render(<FirstRunOffer />);
    expect(screen.getByText(tt('tut.first.title'))).toBeTruthy();
    fireEvent.click(screen.getByText(tt('tut.first.later')));
    expect(screen.queryByText(tt('tut.first.title'))).toBeNull();
    first.unmount();
    render(<FirstRunOffer />);
    expect(screen.queryByText(tt('tut.first.title'))).toBeNull();
  });

  it('"Don\'t ask again" stores never and the offer stays away', () => {
    const first = render(<FirstRunOffer />);
    fireEvent.click(screen.getByText(tt('tut.first.never')));
    expect(localStorage.getItem(TUTORIAL_FLAG_KEY)).toBe('never');
    first.unmount();
    render(<FirstRunOffer />);
    expect(screen.queryByText(tt('tut.first.title'))).toBeNull();
  });

  it('comes back a few days after "Maybe later", never after done', () => {
    const now = 1_000_000;
    expect(shouldOffer(now, `later:${now}`)).toBe(false);
    expect(shouldOffer(now + LATER_MS + 1, `later:${now}`)).toBe(true);
    expect(shouldOffer(now, 'done')).toBe(false);
    expect(readFlag()).toBeNull();
  });
});
