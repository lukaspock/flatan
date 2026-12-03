// i18n-ready strings (Plan 12.3). All UI text goes through t(); English only in v1.
// To add German later: add a `de` table and pick the table from the browser language.
const en = {
  'app.title': 'Catan: Seas & Conquest',
  'lobby.name': 'Your name',
  'lobby.namePlaceholder': 'e.g. Captain Kim',
  'lobby.create': 'Create room',
  'lobby.join': 'Join room',
  'lobby.code': 'Room code',
  'lobby.codePlaceholder': 'ABC234',
  'lobby.maxPlayers': 'Max players',
  'lobby.players': 'Players',
  'lobby.host': 'host',
  'lobby.you': 'you',
  'lobby.offline': 'offline',
  'lobby.invite': 'Invite link',
  'lobby.copy': 'Copy link',
  'lobby.copied': 'Invite link copied.',
  'lobby.copyFailed': 'Could not copy automatically. Select the link and copy it by hand.',
  'lobby.start': 'Start game',
  'lobby.leave': 'Leave room',
  'lobby.waitHost': 'Waiting for the host to start the game.',
  'lobby.needName': 'Please type a name first.',
  'lobby.needCode': 'Please type the 6-character room code.',
  'net.connecting': 'Connecting to the server...',
  'net.lost': 'Connection lost. Trying to reconnect...',
  'net.unreachable': 'Cannot reach the server at {origin}. Is it running?',
  'net.timeout': 'The server did not answer in time. Please try again.',
  'net.rejoinFailed': 'Your previous room is gone, so you are back at the start.',
  'game.title': 'Game',
  'game.placeholder': 'The board will appear here.',
} as const;

export type StringKey = keyof typeof en;

export function t(key: StringKey, params: Record<string, string | number> = {}): string {
  return en[key].replace(/\{(\w+)\}/g, (_, name: string) => String(params[name] ?? `{${name}}`));
}
