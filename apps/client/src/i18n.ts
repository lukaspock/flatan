// i18n: every visible string goes through t(). Two tables (English, German); the German table is
// typed as Record<StringKey, string>, so a key missing in German is a compile error.
// The language comes from localStorage ("catan.lang"), else from navigator.language, else English.
// Text that the SERVER sends (errors, log lines) is translated in i18n.serverText.ts.
import { create } from 'zustand';

export type Lang = 'en' | 'de';
export const LANGS: readonly Lang[] = ['en', 'de'];
const LANG_KEY = 'catan.lang';

/** Saved choice first, then the browser language, else English. */
export function detectLang(): Lang {
  try {
    const saved = localStorage.getItem(LANG_KEY);
    if (saved === 'en' || saved === 'de') return saved;
  } catch {
    /* storage blocked: fall through */
  }
  const nav = typeof navigator === 'undefined' ? 'en' : (navigator.language ?? 'en');
  return nav.toLowerCase().startsWith('de') ? 'de' : 'en';
}

interface LangState {
  lang: Lang;
  setLang: (lang: Lang) => void;
}

/** Components that show text should subscribe (useLang) so they re-render on a switch. */
export const useLang = create<LangState>((set) => ({
  lang: detectLang(),
  setLang: (lang) => {
    try {
      localStorage.setItem(LANG_KEY, lang);
    } catch {
      /* ignore */
    }
    if (typeof document !== 'undefined') document.documentElement.lang = lang;
    set({ lang });
  },
}));

export const getLang = (): Lang => useLang.getState().lang;

export function fill(text: string, params: Record<string, string | number>): string {
  return text.replace(/\{(\w+)\}/g, (_, name: string) => String(params[name] ?? `{${name}}`));
}

const en = {
  'app.title': 'Flatan: Seas & Conquest',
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
  'net.waking': 'The game server is waking up',
  'net.wakingHint':
    'The free server sleeps when nobody plays. The first start takes up to a minute. Waited {s} s so far.',
  'net.unreachable': 'Cannot reach the server at {origin}. Is it running?',
  'net.timeout': 'The server did not answer in time. Please try again.',
  'net.rejoinFailed': 'Your previous room is gone, so you are back at the start.',
  'game.title': 'Game',
  'game.placeholder': 'The board will appear here.',
  'lobby.room': 'Room',
  'lang.label': 'Language',
  'lang.en': 'English',
  'lang.de': 'Deutsch',
  'toast.dismiss': 'Click to dismiss',
  'board.focus': 'Focus on my capital',
  'board.zoomIn': 'Zoom in',
  'board.zoomOut': 'Zoom out',
  'board.fit': 'Show everything explored',
  'board.error': 'The board could not start (WebGL unavailable?).',
  'board.label': 'Game board',
  'minimap.label': 'Minimap',
} as const;

export type StringKey = keyof typeof en;

const de: Record<StringKey, string> = {
  'app.title': 'Flatan: Meere & Eroberung',
  'lobby.name': 'Dein Name',
  'lobby.namePlaceholder': 'z. B. Kapitän Kim',
  'lobby.create': 'Raum erstellen',
  'lobby.join': 'Raum beitreten',
  'lobby.code': 'Raum-Code',
  'lobby.codePlaceholder': 'ABC234',
  'lobby.maxPlayers': 'Max. Spieler',
  'lobby.players': 'Spieler',
  'lobby.host': 'Gastgeber',
  'lobby.you': 'du',
  'lobby.offline': 'offline',
  'lobby.invite': 'Einladungslink',
  'lobby.copy': 'Link kopieren',
  'lobby.copied': 'Einladungslink kopiert.',
  'lobby.copyFailed': 'Kopieren hat nicht geklappt. Markiere den Link und kopiere ihn von Hand.',
  'lobby.start': 'Spiel starten',
  'lobby.leave': 'Raum verlassen',
  'lobby.waitHost': 'Warte, bis der Gastgeber das Spiel startet.',
  'lobby.needName': 'Bitte gib zuerst einen Namen ein.',
  'lobby.needCode': 'Bitte gib den 6-stelligen Raum-Code ein.',
  'net.connecting': 'Verbinde mit dem Server ...',
  'net.lost': 'Verbindung verloren. Ich versuche es erneut ...',
  'net.waking': 'Der Spielserver wacht gerade auf',
  'net.wakingHint':
    'Der kostenlose Server schläft, wenn niemand spielt. Der erste Start dauert bis zu einer Minute. Schon {s} s gewartet.',
  'net.unreachable': 'Der Server unter {origin} ist nicht erreichbar. Läuft er?',
  'net.timeout': 'Der Server hat nicht rechtzeitig geantwortet. Bitte versuche es noch einmal.',
  'net.rejoinFailed': 'Dein letzter Raum existiert nicht mehr, du bist wieder am Anfang.',
  'game.title': 'Spiel',
  'game.placeholder': 'Hier erscheint das Spielfeld.',
  'lobby.room': 'Raum',
  'lang.label': 'Sprache',
  'lang.en': 'English',
  'lang.de': 'Deutsch',
  'toast.dismiss': 'Zum Schließen klicken',
  'board.focus': 'Zu meiner Hauptstadt',
  'board.zoomIn': 'Vergrößern',
  'board.zoomOut': 'Verkleinern',
  'board.fit': 'Alles Entdeckte anzeigen',
  'board.error': 'Das Spielfeld konnte nicht starten (WebGL nicht verfügbar?).',
  'board.label': 'Spielfeld',
  'minimap.label': 'Übersichtskarte',
};

export function t(key: StringKey, params: Record<string, string | number> = {}): string {
  const table: Record<StringKey, string> = getLang() === 'de' ? de : en;
  return fill(table[key], params);
}

/** Both tables, for the coverage test. */
export const BASE_TABLES: Record<Lang, Record<StringKey, string>> = { en, de };
