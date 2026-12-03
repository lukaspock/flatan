// Socket.IO client. Everything the UI sends goes through call(), which turns EVERY failure
// (offline, timeout, server refusal) into a visible plain-language toast.
import type {
  Ack,
  ClientToServerEvents,
  Command,
  JoinedInfo,
  RoomInfo,
  ServerToClientEvents,
  Settings,
} from '@catan/shared';
import { io, type Socket } from 'socket.io-client';
import { t } from '../i18n';
import { useNet } from '../store/net';
import { loadIdentity, useSession } from '../store/session';
import { toastError, toastInfo } from '../store/toasts';

type GameSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

// Default: same origin as the page (dev: Vite proxies /socket.io, Docker: the game server serves both).
// For a split deployment (client on GitHub Pages, server elsewhere) set VITE_SERVER_URL at build time,
// e.g. https://api.flatan.lukaspock.dev
const serverUrl = ((import.meta.env.VITE_SERVER_URL as string | undefined) ?? '').replace(
  /\/+$/,
  '',
);
// Wake a sleeping server (e.g. Render free plan) right when the page opens, before anyone clicks.
if (serverUrl) void fetch(`${serverUrl}/healthz`, { mode: 'no-cors' }).catch(() => undefined);

export const socket: GameSocket = io(`${serverUrl}/game`, {
  autoConnect: false,
  reconnection: true,
  reconnectionDelay: 500,
  reconnectionDelayMax: 5000,
});

const CALL_TIMEOUT_MS = 8000;

interface CallOptions {
  /** Do not toast when the server refuses (used for automatic rejoin). */
  quiet?: boolean;
}

/** Send one request and wait for its ack. Never rejects; failures become {ok:false} plus a toast. */
function call<T extends object = object>(
  event: keyof ClientToServerEvents,
  payload?: unknown,
  options: CallOptions = {},
): Promise<Ack<T>> {
  return new Promise((resolve) => {
    const fail = (error: string, show = true) => {
      if (show) toastError(error);
      resolve({ ok: false, error });
    };
    if (!socket.connected) return fail(t('net.unreachable', { origin: window.location.origin }));
    const args = payload === undefined ? [] : [payload];
    const emitter = socket.timeout(CALL_TIMEOUT_MS) as unknown as {
      emit: (event: string, ...args: unknown[]) => void;
    };
    emitter.emit(event, ...args, (err: Error | null, res: Ack<T>) => {
      if (err) return fail(t('net.timeout'));
      if (!res.ok) return fail(res.error, !options.quiet);
      resolve(res);
    });
  });
}

type Joined = Ack<JoinedInfo & { room: RoomInfo }>;

function remember(res: Joined): Joined {
  if (res.ok) {
    const { code, playerId, token, room } = res;
    useSession.getState().setIdentity({ code, playerId, token });
    useSession.getState().setRoom(room);
  }
  return res;
}

export const createRoom = async (name: string, settings?: Partial<Settings>) =>
  remember(await call<JoinedInfo & { room: RoomInfo }>('room:create', { name, settings }));

export const joinRoom = async (code: string, name: string, password?: string) =>
  remember(await call<JoinedInfo & { room: RoomInfo }>('room:join', { code, name, password }));

export const startGame = () => call('room:start');
export const sendCommand = (command: Command) => call('command', command);

export async function leaveRoom() {
  await call('room:leave');
  useSession.getState().reset();
}

/** After a (re)connect: take our seat back if we have a saved identity. */
async function rejoinSavedRoom() {
  const saved = loadIdentity();
  if (!saved) return;
  const res = await call<JoinedInfo & { room: RoomInfo }>(
    'room:rejoin',
    { code: saved.code, token: saved.token },
    { quiet: true },
  );
  if (res.ok) {
    useSession.getState().setRoom(res.room);
  } else {
    useSession.getState().reset();
    toastInfo(t('net.rejoinFailed'));
  }
}

let started = false;

/** Call once at start-up. */
export function initNet() {
  if (started) return;
  started = true;
  const { setStatus } = useNet.getState();
  socket.on('connect', () => {
    setStatus('connected');
    void rejoinSavedRoom();
  });
  socket.on('disconnect', () => setStatus('disconnected'));
  socket.io.on('reconnect_attempt', () => setStatus('connecting'));
  socket.on('connect_error', () => setStatus('disconnected'));
  socket.on('room', (room) => useSession.getState().setRoom(room));
  socket.on('view', ({ view }) => useSession.getState().setView(view));
  socket.on('error', ({ message }) => toastError(message));
  socket.on('notice', ({ text }) => toastInfo(text));
  socket.connect();
}
