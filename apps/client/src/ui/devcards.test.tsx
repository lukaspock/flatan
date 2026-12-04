// @vitest-environment jsdom
import { balance } from '@catan/shared';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { getLang, useLang } from '../i18n';
import { translateServerText } from '../i18n.serverText';
import { useGame } from '../store/game';
import { mockView, setup } from '../test/helpers';
import { DevCards } from './DevCards';
import { DEV_TABLES } from './devText';

const withCards = (cards: Array<{ kind: never; playable: boolean; reason?: string }>) => ({
  ...mockView('main'),
  devCards: cards,
  devDeckCount: 20,
  hiddenVp: 0,
});

describe('DevCards panel', () => {
  it('buys a card when I can afford it', () => {
    const view = { ...withCards([]), hand: { ...balance.devCards.cost } };
    const sent: unknown[] = [];
    setup(view);
    useGame.setState({
      send: async (c) => {
        sent.push(c);
        return { ok: true };
      },
    });
    render(<DevCards />);
    fireEvent.click(screen.getByTestId('buy-card'));
    expect(sent).toEqual([{ type: 'card:buy' }]);
  });

  it('greys out Buy when a resource is missing', () => {
    setup({ ...withCards([]), hand: {} });
    render(<DevCards />);
    expect((screen.getByTestId('buy-card') as HTMLButtonElement).disabled).toBe(true);
  });

  it('plays a Monopoly after picking a resource, and lists victory points without a Play button', () => {
    const view = withCards([
      { kind: 'monopoly' as never, playable: true },
      { kind: 'victoryPoint' as never, playable: false },
    ]);
    const sent: unknown[] = [];
    setup({ ...view, hiddenVp: 1 });
    useGame.setState({
      send: async (c) => {
        sent.push(c);
        return { ok: true };
      },
    });
    render(<DevCards />);
    expect(screen.queryByTestId('play-victoryPoint')).toBeNull();
    expect(screen.getByText(/1 secret victory points/)).toBeTruthy();
    fireEvent.click(screen.getByTestId('play-monopoly'));
    fireEvent.click(screen.getByText(/ore/i));
    expect(sent).toEqual([{ type: 'card:play', card: 'monopoly', resource: 'ore' }]);
  });

  it('shows the reason a card cannot be played yet', () => {
    setup(
      withCards([
        {
          kind: 'knight' as never,
          playable: false,
          reason: 'You already played a card this turn.',
        },
      ]),
    );
    render(<DevCards />);
    const btn = screen.getByTestId('play-knight') as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    expect(btn.title).toMatch(/already played/);
  });
});

describe('development card texts', () => {
  it('German table covers every English key', () => {
    expect(Object.keys(DEV_TABLES.de).sort()).toEqual(Object.keys(DEV_TABLES.en).sort());
  });

  it('translates card lines from the server', () => {
    useLang.getState().setLang('de');
    try {
      expect(getLang()).toBe('de');
      expect(translateServerText('Ann bought a development card.')).toBe(
        'Ann hat eine Entwicklungskarte gekauft.',
      );
      expect(translateServerText('You drew a Knight card.')).toBe(
        'Du hast eine Ritter-Karte gezogen.',
      );
      expect(translateServerText('Ann played a Sea Chart card.')).toBe(
        'Ann hat die Karte „Seekarte“ ausgespielt.',
      );
      expect(translateServerText('Ann called a monopoly on ore and took 3 cards.')).toContain(
        'Erz',
      );
      expect(translateServerText('You cannot play a card in the turn you bought it.')).toMatch(
        /nicht/,
      );
    } finally {
      useLang.getState().setLang('en');
    }
  });
});
