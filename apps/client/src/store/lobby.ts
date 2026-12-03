// Lobby requests that need more than net/socket.ts offers: changing room settings (host) and
// creating a room with a password. Same rule as everywhere: every failure becomes a toast.
import type { Ack, JoinedInfo, RoomInfo, Settings } from '@catan/shared';
import { t } from '../i18n';
import { socket } from '../net/socket';
import { useSession } from './session';
import { toastError } from './toasts';

const TIMEOUT_MS = 8000;

function emit<T extends object = object>(event: string, payload: unknown): Promise<Ack<T>> {
  return new Promise((resolve) => {
    const fail = (error: string) => {
      toastError(error);
      resolve({ ok: false, error });
    };
    if (!socket.connected) return fail(t('net.unreachable', { origin: window.location.origin }));
    const emitter = socket.timeout(TIMEOUT_MS) as unknown as {
      emit: (event: string, ...args: unknown[]) => void;
    };
    emitter.emit(event, payload, (err: Error | null, res: Ack<T>) => {
      if (err) return fail(t('net.timeout'));
      if (!res.ok) return fail(res.error);
      resolve(res);
    });
  });
}

/** Host only: change the room settings (room:settings). */
export const updateRoomSettings = (settings: Partial<Settings>) =>
  emit('room:settings', { settings });

/** room:create with the optional password (net/socket.ts createRoom has no password argument). */
export async function createRoomWithPassword(
  name: string,
  settings: Partial<Settings>,
  password?: string,
) {
  const res = await emit<JoinedInfo & { room: RoomInfo }>('room:create', {
    name,
    settings,
    password: password || undefined,
  });
  if (res.ok) {
    const { code, playerId, token, room } = res;
    useSession.getState().setIdentity({ code, playerId, token });
    useSession.getState().setRoom(room);
  }
  return res;
}
