import type { Ack, Command, PlayerView, TurnPhase } from '@catan/shared';
import { setTransport, useGame } from '../store/game';
import { useSession } from '../store/session';
import { useToasts } from '../store/toasts';
import { buildMockView } from '../store/harness';

export function mockView(
  phase: TurnPhase = 'main',
  patch: Partial<PlayerView> = {},
  players = 4,
): PlayerView {
  return { ...buildMockView({ players, phase, over: false }), ...patch };
}

/** Reset every store and install a fake server that records commands and answers `reply`. */
export function setup(view: PlayerView | null, reply: Ack = { ok: true }) {
  const sent: Command[] = [];
  setTransport(async (command) => {
    sent.push(command);
    return reply;
  });
  useToasts.setState({ toasts: [] });
  useGame.setState({
    selection: null,
    pending: null,
    drawer: null,
    sevenDismissedAt: null,
    inFlight: 0,
  });
  useSession.setState({ view, room: null, identity: null });
  return sent;
}
