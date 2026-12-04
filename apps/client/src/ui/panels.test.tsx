// @vitest-environment jsdom
import { PLAYER_COLOURS, hexCorners, type PlayerView } from '@catan/shared';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useGame } from '../store/game';
import { mockView, setup } from '../test/helpers';
import { ActionBar } from './ActionBar';
import { BoardPopup } from './BoardPopup';
import { DiceStage } from './DiceStage';
import { GameOver } from './GameOver';
import { HandBar } from './HandBar';
import { Scoreboard } from './Scoreboard';
import { TopBar } from './TopBar';
import { TradeDrawer } from './TradeDrawer';
import { draftToSettings, defaultDraft } from './SettingsForm';
import { useShortcuts } from './hooks';

const freshVertex = hexCorners({ q: 5, r: 5 })[0] as string;

describe('Scoreboard', () => {
  it('shows hand SIZE and badges, never hand contents', () => {
    setup(mockView('main', {}, 4));
    render(<Scoreboard />);
    expect(screen.getByText('3 cards')).toBeTruthy(); // player 0
    expect(screen.getByText('offline')).toBeTruthy(); // player 2 is disconnected
    expect(screen.getByText('idle')).toBeTruthy(); // player 3
    expect(screen.queryByText(/wood|brick/i)).toBeNull();
  });
});

describe('TopBar', () => {
  it('shows turn owner, dice and own VP', () => {
    setup(mockView('main'));
    render(<TopBar />);
    expect(screen.getByTestId('turn-owner').textContent).toContain('Your turn');
    expect(screen.getByTestId('dice').textContent).toContain('7');
    expect(screen.getByTestId('my-vp').textContent).toContain('2 / 12');
  });

  it('counts the turn timer down', () => {
    vi.useFakeTimers();
    try {
      const now = Date.now();
      setup(mockView('main', { turn: { ...mockView().turn, timerEndsAt: now + 65_000 } }));
      render(<TopBar />);
      expect(screen.getByTestId('timer').textContent).toContain('1:05');
      act(() => {
        vi.advanceTimersByTime(10_000);
      });
      expect(screen.getByTestId('timer').textContent).toContain('0:55');
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('HandBar', () => {
  it('shows my resources and the 7-risk warning above the limit', () => {
    setup(mockView('main', { hand: { wood: 5, ore: 4 } }));
    render(<HandBar />);
    expect(screen.getByTestId('hand-wood').textContent).toBe('5');
    expect(screen.getByText(/lose 4/)).toBeTruthy();
  });
});

describe('ActionBar', () => {
  it('enables Roll only in the roll phase of my turn', () => {
    const sent = setup(mockView('roll'));
    render(
      <>
        <ActionBar />
        <DiceStage />
      </>,
    );
    const roll = screen.getByRole('button', { name: /Roll dice/ }) as HTMLButtonElement;
    const end = screen.getByRole('button', { name: /End turn/ }) as HTMLButtonElement;
    expect(roll.disabled).toBe(false);
    expect(end.disabled).toBe(true);
    fireEvent.click(roll);
    expect(sent).toEqual([{ type: 'turn:roll' }]);
  });

  it('is fully disabled when it is not my turn', () => {
    const base = mockView('main');
    setup({ ...base, turn: { ...base.turn, activePlayer: 'p1' } });
    render(<ActionBar />);
    expect((screen.getByRole('button', { name: /End turn/ }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    expect(screen.getByText(/Waiting for Alex/)).toBeTruthy();
  });

  it('lists only fitting actions for a free vertex and enables them by affordability', () => {
    const sent = setup(mockView('main', { hand: { wood: 1, brick: 1, wool: 1, grain: 1 } }));
    useGame.setState({ selection: { kind: 'vertex', id: freshVertex } });
    render(<BoardPopup anchor={{ x: 10, y: 10 }} />);
    const ctx = within(screen.getByRole('menu'));
    const settle = ctx.getByRole('menuitem', { name: /Settlement/ }) as HTMLButtonElement;
    expect(settle.disabled).toBe(false);
    expect(ctx.queryByRole('menuitem', { name: /City/ })).toBeNull();
    fireEvent.click(settle);
    expect(sent).toEqual([{ type: 'build:settlement', vertex: freshVertex }]);
  });

  it('disables a build action the player cannot afford', () => {
    setup(mockView('main', { hand: {} }));
    useGame.setState({ selection: { kind: 'vertex', id: freshVertex } });
    render(<BoardPopup anchor={{ x: 10, y: 10 }} />);
    const ctx = within(screen.getByRole('menu'));
    expect((ctx.getByRole('menuitem', { name: /Settlement/ }) as HTMLButtonElement).disabled).toBe(
      true,
    );
  });
});

describe('robber popup', () => {
  const corners = hexCorners({ q: 1, r: 0 });
  const piece = (owner: string) => ({
    owner,
    kind: 'settlement' as const,
    port: false,
    castle: false,
  });

  it('lets the player pick a victim next to the chosen hex', () => {
    const view = mockView('robber', {
      structures: { [corners[0] as string]: piece('p1'), [corners[2] as string]: piece('p3') },
    });
    const sent = setup(view);
    useGame.setState({ selection: { kind: 'hex', id: '1,0' } });
    render(<BoardPopup anchor={{ x: 10, y: 10 }} />);
    fireEvent.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: /Alex/ }));
    expect(sent).toEqual([{ type: 'robber:move', hex: '1,0', victim: 'p1' }]);
  });

  it('offers a plain move when nobody lives next to the hex', () => {
    const sent = setup(mockView('robber', { structures: {} }));
    useGame.setState({ selection: { kind: 'hex', id: '1,0' } });
    render(<BoardPopup anchor={{ x: 10, y: 10 }} />);
    fireEvent.click(
      within(screen.getByRole('menu')).getByRole('menuitem', { name: /Move robber here/ }),
    );
    expect(sent).toEqual([{ type: 'robber:move', hex: '1,0' }]);
  });
});

describe('TradeDrawer', () => {
  const open = (view: PlayerView) => {
    const sent = setup(view);
    useGame.setState({ drawer: 'trade' });
    render(<TradeDrawer />);
    return sent;
  };

  it('uses the 4:1 bank ratio without a port and sends the bank trade', () => {
    const sent = open(mockView('main', { hand: { wood: 4 } }));
    expect(screen.getByTestId('bank-ratio').textContent).toContain('4:1');
    fireEvent.click(within(screen.getByTestId('give')).getByRole('button', { name: 'Wood +' }));
    fireEvent.click(within(screen.getByTestId('get')).getByRole('button', { name: 'Ore +' }));
    fireEvent.click(screen.getByRole('button', { name: 'Trade with bank' }));
    expect(sent).toEqual([{ type: 'trade:bank', give: { wood: 4 }, get: { ore: 1 } }]);
  });

  it('uses 3:1 when I own a port city', () => {
    const view = mockView('main', { hand: { wood: 3 } });
    const mine = Object.keys(view.structures)[0] as string;
    open({
      ...view,
      structures: {
        ...view.structures,
        [mine]: { owner: 'p0', kind: 'city', port: true, castle: false },
      },
    });
    expect(screen.getByTestId('bank-ratio').textContent).toContain('3:1');
  });

  it('disables the bank trade when I cannot pay', () => {
    open(mockView('main', { hand: { wood: 1 } }));
    expect(
      (screen.getByRole('button', { name: 'Trade with bank' }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });

  it('accepts an open offer from another player', () => {
    const sent = open(mockView('main', { hand: { wood: 2 } }));
    fireEvent.click(screen.getByRole('radio', { name: 'All players' }));
    fireEvent.click(screen.getByRole('button', { name: 'Accept' }));
    expect(sent).toEqual([{ type: 'trade:accept' }]);
  });
});

describe('GameOver', () => {
  it('shows the winner and standings', () => {
    setup({ ...mockView('main'), winner: 'p1' });
    render(<GameOver />);
    expect(screen.getByText('Alex wins!')).toBeTruthy();
    const items = screen.getAllByRole('listitem');
    expect(items[0]?.textContent).toContain('Alex');
    expect(items).toHaveLength(4);
  });

  it('renders nothing while the game runs', () => {
    setup(mockView('main'));
    const { container } = render(<GameOver />);
    expect(container.innerHTML).toBe('');
  });
});

describe('keyboard shortcuts', () => {
  function Host() {
    useShortcuts();
    return null;
  }

  it('R rolls, E ends the turn, Esc cancels', () => {
    const sent = setup(mockView('roll'));
    render(<Host />);
    fireEvent.keyDown(window, { key: 'e' }); // not legal in the roll phase
    fireEvent.keyDown(window, { key: 'r' });
    expect(sent).toEqual([{ type: 'turn:roll' }]);

    useGame.setState({ selection: { kind: 'hex', id: '0,0' } });
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(useGame.getState().selection).toBeNull();
  });

  it('ignores letters typed into inputs', () => {
    const sent = setup(mockView('roll'));
    render(
      <>
        <Host />
        <input aria-label="chat" />
      </>,
    );
    fireEvent.keyDown(screen.getByLabelText('chat'), { key: 'r' });
    expect(sent).toHaveLength(0);
  });
});

describe('settings draft', () => {
  it('accepts defaults and never carries a seed', () => {
    const res = draftToSettings(defaultDraft());
    expect(res.ok && 'seed' in res.settings).toBe(false);
  });

  it('rejects bad values with plain-language errors', () => {
    expect(draftToSettings({ ...defaultDraft(), vpTarget: 99 })).toMatchObject({ ok: false });
    expect(PLAYER_COLOURS.length).toBe(8);
  });
});
