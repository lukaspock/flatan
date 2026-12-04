// @vitest-environment jsdom
import type { LogEntry, PlayerView } from '@catan/shared';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useGame } from '../store/game';
import { buildMockView } from '../store/harness';
import { setup } from '../test/helpers';
import { BoardPopup } from './BoardPopup';
import { ActionBar } from './ActionBar';
import { combatOutcome, isCombatEntry } from './combat';
import { CombatToasts } from './CombatToasts';
import { acceptCommand } from './derive';
import { useShortcuts } from './hooks';
import { planStack } from './moves';
import { fleetMeter, recruitRows, supplyMeter, upgradeRows } from './structures';
import { OfferCard } from './TradeDrawer';
import { useSession } from '../store/session';

const warView = (patch: Partial<PlayerView> = {}): PlayerView => ({
  ...buildMockView({ players: 3, phase: 'main', over: false, units: true }),
  ...patch,
});

const resetUi = () =>
  useGame.setState({ mode: null, target: null, moveUnits: null, hover: null, selection: null });

function Host() {
  useShortcuts();
  return null;
}

describe('selecting and moving stacks through the store', () => {
  it('sends a move when a highlighted vertex is clicked', () => {
    const view = warView();
    const sent = setup(view);
    resetUi();
    const dest = [...(planStack(view, 's-cav')?.moves.keys() ?? [])][0] as string;
    useGame.getState().select({ kind: 'stack', id: 's-cav' });
    useGame.getState().select({ kind: 'vertex', id: dest });
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ type: 'move', stackId: 's-cav' });
    expect(useGame.getState().selection).toEqual({ kind: 'stack', id: 's-cav' });
  });

  it('needs two clicks to attack and the second one sends the command', () => {
    const view = warView();
    const sent = setup(view);
    resetUi();
    useGame.getState().select({ kind: 'stack', id: 's-cav' });
    useGame.getState().select({ kind: 'stack', id: 'e-raiders' });
    expect(sent).toHaveLength(0);
    expect(useGame.getState().target).toBe(view.stacks['e-raiders']?.vertex);
    useGame.getState().select({ kind: 'stack', id: 'e-raiders' });
    expect(sent).toEqual([
      { type: 'attack', stackId: 's-cav', targetVertex: view.stacks['e-raiders']?.vertex },
    ]);
  });

  it('Esc steps back: target first, then the selection', () => {
    setup(warView());
    resetUi();
    useGame.getState().select({ kind: 'stack', id: 's-cav' });
    useGame.getState().select({ kind: 'stack', id: 'e-raiders' });
    useGame.getState().cancel();
    expect(useGame.getState().target).toBeNull();
    expect(useGame.getState().selection).not.toBeNull();
    useGame.getState().cancel();
    expect(useGame.getState().selection).toBeNull();
  });
});

describe('keyboard shortcuts for armies', () => {
  it('M toggles move mode and A picks then confirms the attack', () => {
    const sent = setup(warView());
    resetUi();
    render(<Host />);
    useGame.setState({ selection: { kind: 'stack', id: 's-cav' } });
    fireEvent.keyDown(window, { key: 'm' });
    expect(useGame.getState().mode).toBe('move');
    fireEvent.keyDown(window, { key: 'm' });
    expect(useGame.getState().mode).toBeNull();

    fireEvent.keyDown(window, { key: 'a' });
    expect(useGame.getState().target).not.toBeNull();
    expect(sent).toHaveLength(0);
    fireEvent.keyDown(window, { key: 'a' });
    expect(sent[0]).toMatchObject({ type: 'attack', stackId: 's-cav' });
  });

  it('ignores M and A without a stack selected', () => {
    const sent = setup(warView());
    resetUi();
    render(<Host />);
    fireEvent.keyDown(window, { key: 'm' });
    fireEvent.keyDown(window, { key: 'a' });
    expect(useGame.getState().mode).toBeNull();
    expect(sent).toHaveLength(0);
  });
});

describe('StackPanel in the action bar', () => {
  it('shows units, movement left and cargo of my fleet', () => {
    setup(warView());
    resetUi();
    useGame.setState({ selection: { kind: 'stack', id: 's-fleet' } });
    render(<ActionBar />);
    const panel = within(screen.getByTestId('stack-panel'));
    expect(panel.getByText('Transport ship')).toBeTruthy();
    expect(panel.getByText('Frigate')).toBeTruthy();
    expect(screen.getByTestId('stack-mp').textContent).toBe('3');
    expect(panel.getByText('Cargo')).toBeTruthy();
    expect(panel.getByRole('button', { name: /Found colony/ })).toBeTruthy();
    expect(panel.getByText('Trade route')).toBeTruthy(); // the fleet has a trade ship
  });

  it('shows a forecast for the picked target and sends the attack', () => {
    const view = warView();
    const sent = setup(view);
    resetUi();
    useGame.setState({
      selection: { kind: 'stack', id: 's-cav' },
      target: view.stacks['e-raiders']?.vertex ?? null,
    });
    render(<ActionBar />);
    expect(screen.getByTestId('forecast').textContent).toMatch(/to win/);
    // the mode button and the confirm button share a name: the confirm button is the red one
    const confirm = screen
      .getAllByRole('button', { name: /^Attack A$/ })
      .find((b) => b.classList.contains('danger'));
    fireEvent.click(confirm as HTMLElement);
    expect(sent[0]).toMatchObject({ type: 'attack', stackId: 's-cav' });
  });

  it('splits a stack: the chosen units travel with the move', () => {
    const view = warView();
    const sent = setup(view);
    resetUi();
    useGame.setState({ selection: { kind: 'stack', id: 's-cav' } });
    render(<ActionBar />);
    fireEvent.click(screen.getByRole('button', { name: 'Split' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cavalry -' }));
    expect(useGame.getState().moveUnits).toEqual({ cavalry: 1, scout: 1 });
    const dest = [...(planStack(view, 's-cav')?.moves.keys() ?? [])][0] as string;
    act(() => useGame.getState().select({ kind: 'vertex', id: dest }));
    expect(sent[0]).toMatchObject({ type: 'move', split: { cavalry: 1, scout: 1 } });
  });

  it('only describes an enemy stack, with no actions', () => {
    setup(warView());
    resetUi();
    useGame.setState({ selection: { kind: 'stack', id: 'e-raiders' } });
    render(<ActionBar />);
    const panel = within(screen.getByTestId('stack-panel'));
    expect(panel.getByText(/Bo's stack/)).toBeTruthy();
    expect(panel.queryByRole('button', { name: 'Move M' })).toBeNull();
  });
});

describe('structure menus', () => {
  const myCity = (view: PlayerView) =>
    Object.entries(view.structures).find(([, s]) => s.owner === view.me && s.kind === 'city') as [
      string,
      unknown,
    ];

  it('explains why an upgrade is not possible', () => {
    const view = warView({ hand: {} });
    const [vertex] = myCity(view);
    const rows = upgradeRows(view, vertex);
    const capital = rows.find((r) => r.id === 'capital');
    expect(capital?.enabled).toBe(false);
    expect(capital?.reason ?? '').toMatch(/need|one capital/i);
  });

  it('a settlement offers the four archetypes; a port needs a coast', () => {
    const view = warView();
    const [vertex] = Object.entries(view.structures).find(
      ([, s]) => s.owner === view.me && s.kind === 'settlement',
    ) as [string, unknown];
    const rows = upgradeRows(view, vertex);
    expect(rows.map((r) => r.id)).toEqual([
      'villagePort',
      'villageFortress',
      'villageTrade',
      'villageGathering',
    ]);
    expect(rows.every((r) => r.command.type === 'upgrade:village')).toBe(true);
  });

  it('recruit rows check city, port, supply and fleet cap', () => {
    const view = warView();
    const settlement = Object.entries(view.structures).find(
      ([, s]) => s.owner === view.me && s.kind === 'settlement' && !s.port,
    )?.[0] as string;
    const rows = Object.fromEntries(recruitRows(view, settlement).map((r) => [r.unit, r]));
    expect(rows.cavalry?.reason).toMatch(/city/i);
    expect(rows.frigate?.reason).toMatch(/port/i);
    expect(rows.infantry?.enabled).toBe(true);
    expect(supplyMeter(view).used).toBeGreaterThan(0);
    expect(fleetMeter(view).used).toBeGreaterThan(fleetMeter(view).cap - 1);

    const port = Object.entries(view.structures).find(
      ([, s]) => s.owner === view.me && s.port,
    )?.[0] as string;
    const atPort = Object.fromEntries(recruitRows(view, port).map((r) => [r.unit, r]));
    expect(atPort.transport?.reason).toMatch(/fleet is full/i);
  });

  it('asking for several units multiplies the cost check', () => {
    const view = warView({ hand: { grain: 1, wool: 1 } });
    const settlement = Object.entries(view.structures).find(
      ([, s]) => s.owner === view.me && s.kind === 'settlement',
    )?.[0] as string;
    const one = recruitRows(view, settlement, 1).find((r) => r.unit === 'infantry');
    const two = recruitRows(view, settlement, 2).find((r) => r.unit === 'infantry');
    expect(one?.enabled).toBe(true);
    expect(two?.enabled).toBe(false);
  });

  it('the board popup of a building sends recruit with the chosen count', () => {
    const view = warView();
    const sent = setup(view);
    resetUi();
    const [vertex] = myCity(view);
    useGame.setState({ selection: { kind: 'vertex', id: vertex }, recruitMode: false });
    render(<BoardPopup anchor={{ x: 10, y: 10 }} />);
    fireEvent.click(screen.getByRole('menuitem', { name: /Recruit units/ }));
    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    fireEvent.click(screen.getByRole('menuitem', { name: /Infantry/ }));
    expect(sent).toEqual([{ type: 'recruit', vertex, unit: 'infantry', count: 2 }]);
  });

  it('a settlement only lists what a settlement can train', () => {
    const view = warView();
    setup(view);
    resetUi();
    const settlement = Object.entries(view.structures).find(
      ([, st]) => st.owner === view.me && st.kind === 'settlement' && !st.port,
    )?.[0] as string;
    useGame.setState({ selection: { kind: 'vertex', id: settlement }, recruitMode: true });
    render(<BoardPopup anchor={{ x: 10, y: 10 }} />);
    expect(screen.getByRole('menuitem', { name: /Infantry/ })).toBeTruthy();
    expect(screen.queryByRole('menuitem', { name: /Cavalry/ })).toBeNull();
    expect(screen.queryByRole('menuitem', { name: /Frigate/ })).toBeNull();
  });
});

describe('combat log', () => {
  const view = warView();
  const entry = (kind: string, text: string, actor?: string): LogEntry => ({
    id: 99,
    rev: 8,
    kind,
    text,
    public: true,
    ...(actor ? { actor } : {}),
  });

  it('recognises fights and who won from my point of view', () => {
    const me = view.me;
    const mine = entry(
      'battle',
      "Ada attacked Bo's 2 Infantry: the attackers win (9 against 6).",
      me,
    );
    expect(isCombatEntry(mine)).toBe(true);
    expect(combatOutcome(mine, view)).toBe('won');
    const lost = entry(
      'battle',
      "Bo attacked Ada's 1 Archer: the attackers win (9 against 6).",
      'p2',
    );
    expect(combatOutcome(lost, view)).toBe('lost');
    const held = entry(
      'battle',
      "Bo attacked Ada's 1 Archer: the defenders hold (5 against 8).",
      'p2',
    );
    expect(combatOutcome(held, view)).toBe('won');
    const watching = entry(
      'battle',
      "Bo attacked Cy's 1 Archer: the attackers win (9 against 6).",
      'p2',
    );
    expect(combatOutcome(watching, view)).toBe('neutral');
    expect(isCombatEntry(entry('chat', 'hello'))).toBe(false);
  });

  it('announces only NEW fights with a toast', () => {
    const base = warView();
    setup(base);
    render(<CombatToasts />);
    expect(screen.queryByText('Defeat')).toBeNull(); // old log entries are not replayed
    const next: PlayerView = {
      ...base,
      rev: base.rev + 1,
      log: [
        ...base.log,
        entry('battle', "Bo attacked Ada's 2 Infantry: the attackers win (9 against 6).", 'p2'),
      ],
    };
    act(() => useSession.setState({ view: next }));
    expect(screen.getByText('Defeat')).toBeTruthy();
  });
});

describe('trade accept', () => {
  it('passes the offer id when the view has one', () => {
    const view = warView();
    expect(acceptCommand(view)).toEqual({ type: 'trade:accept', offerId: 1 });
    expect(acceptCommand({ ...view, tradeOffer: { from: 'p2', give: {}, get: {} } })).toEqual({
      type: 'trade:accept',
    });
  });

  it('the Accept button sends it', () => {
    const view = warView({ hand: { wood: 3 } });
    const sent = setup(view);
    render(<OfferCard offer={view.tradeOffer as NonNullable<PlayerView['tradeOffer']>} />);
    fireEvent.click(screen.getByRole('button', { name: 'Accept' }));
    expect(sent).toEqual([{ type: 'trade:accept', offerId: 1 }]);
  });
});
