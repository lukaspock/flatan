// Server and rules text arrives in English (error acks, event-log lines, notices, action labels).
// translateServerText() maps the KNOWN sentences to German and returns everything else unchanged,
// so an unknown or new server message still shows up (in English) instead of being lost.
//
// Coverage: every sentence in packages/shared/src/rules/**, apps/server/src/{rooms,lobby,game}.ts.
// The test i18n.test.ts checks a sample of them; add a row here when the server learns a new one.
import { getLang } from './i18n';

const WORDS: Array<[RegExp, string]> = [
  [/\bsiege engines?\b/g, 'Belagerungsmaschine'],
  [/\bscout ships?\b/g, 'Späherschiff'],
  [/\btrade ships?\b/g, 'Handelsschiff'],
  [/\btransports?\b/g, 'Transportschiff'],
  [/\bfrigates?\b/g, 'Fregatte'],
  [/\bgalleons?\b/g, 'Galeone'],
  [/\bscouts?\b/g, 'Späher'],
  [/\binfantry\b/g, 'Infanterie'],
  [/\barchers?\b/g, 'Bogenschütze'],
  [/\bcavalry\b/g, 'Kavallerie'],
  [/\bwood\b/g, 'Holz'],
  [/\bbrick\b/g, 'Lehm'],
  [/\bwool\b/g, 'Wolle'],
  [/\bgrain\b/g, 'Getreide'],
  [/\bore\b/g, 'Erz'],
  [/\bnothing\b/g, 'nichts'],
  [/\band\b/g, 'und'],
];

/** Resource, unit and "and" words inside a captured fragment such as "2 wood, 1 ore". */
const CARD_DE: Record<string, string> = {
  Knight: 'Ritter',
  'Victory Point': 'Siegpunkt',
  'Road Building': 'Straßenbau',
  'Year of Plenty': 'Erfindung',
  Monopoly: 'Monopol',
  'Scout Party': 'Spähtrupp',
  Levy: 'Rekrutierung',
  'Sea Chart': 'Seekarte',
};
const card = (name: string): string => CARD_DE[name] ?? name;

const nouns = (s: string): string => WORDS.reduce((acc, [re, de]) => acc.replace(re, de), s);

type Rule = [RegExp, (m: RegExpMatchArray) => string];

/** Whole sentences without parameters. */
const EXACT: Record<string, string> = {
  'There are no development cards left.': 'Der Kartenstapel ist leer.',
  'Wait until everybody has discarded.': 'Warte, bis alle abgeworfen haben.',
  'Pick a hex for the robber.': 'Wähle ein Feld für den Räuber.',
  'Pick where the free roads go.': 'Wähle, wo die Gratis-Straßen hinkommen.',
  'Pick two different spots.': 'Wähle zwei verschiedene Plätze.',
  'Pick a resource.': 'Wähle einen Rohstoff.',
  'Pick one of your buildings.': 'Wähle eines deiner Gebäude.',
  'Pick a land unit to recruit.': 'Wähle eine Landeinheit zum Anwerben.',
  'You have no ships to speed up.': 'Du hast keine Schiffe, die schneller fahren könnten.',
  'Victory Point cards count by themselves.': 'Siegpunktkarten zählen von selbst.',
  'You cannot play a card in the turn you bought it.':
    'Eine Karte darfst du nicht in dem Zug ausspielen, in dem du sie gekauft hast.',
  'You already played a card this turn.': 'Du hast in diesem Zug schon eine Karte ausgespielt.',
  'You can only scout around a place you already know.':
    'Du kannst nur um einen Ort herum auskundschaften, den du schon kennst.',
  'Roads can only be built on land.': 'Straßen können nur an Land gebaut werden.',
  'There is already a road there.': 'Dort liegt schon eine Straße.',
  'A road must connect to your own roads or buildings.':
    'Eine Straße muss an eigene Straßen oder Gebäude anschließen.',
  'Settlements can only be built on land.': 'Siedlungen können nur an Land gebaut werden.',
  'There is already a building there.': 'Dort steht schon ein Gebäude.',
  'A settlement must be connected to one of your roads or reached by one of your ships.':
    'Eine Siedlung muss an eine deiner Straßen grenzen oder von einem deiner Schiffe erreicht sein.',
  'Too close to another building.': 'Zu nah an einem anderen Gebäude.',
  'You do not have that stack.': 'Diesen Trupp hast du nicht.',
  'You do not have that ship.': 'Dieses Schiff hast du nicht.',
  'That is not a valid spot.': 'Das ist kein gültiger Platz.',
  'That is not a valid road spot.': 'Das ist kein gültiger Straßenplatz.',
  'You can only attack the spot right next to your stack.':
    'Du kannst nur den Platz direkt neben deinem Trupp angreifen.',
  'You can only attack the spot right next to your ships.':
    'Du kannst nur den Platz direkt neben deinen Schiffen angreifen.',
  'Land units cannot cross open water.': 'Landeinheiten können kein offenes Wasser überqueren.',
  'That stack has no movement points left.': 'Dieser Trupp hat keine Bewegungspunkte mehr.',
  'Those units have no movement points left.': 'Diese Einheiten haben keine Bewegungspunkte mehr.',
  'Those ships have no movement points left.': 'Diese Schiffe haben keine Bewegungspunkte mehr.',
  'These units cannot attack.': 'Diese Einheiten können nicht angreifen.',
  'These ships cannot attack.': 'Diese Schiffe können nicht angreifen.',
  'Ships cannot pillage roads.': 'Schiffe können keine Straßen plündern.',
  'You can only pillage a road that starts at your stack.':
    'Du kannst nur eine Straße plündern, die an deinem Trupp beginnt.',
  'There is no road there.': 'Dort gibt es keine Straße.',
  'That road is yours.': 'Diese Straße gehört dir.',
  'You are not in this game.': 'Du bist nicht in diesem Spiel.',
  'The game is over.': 'Das Spiel ist vorbei.',
  'Not implemented yet': 'Noch nicht eingebaut.',
  'Nobody received any resources.': 'Niemand hat Rohstoffe bekommen.',
  'Pick where the stack should go.': 'Wähle, wohin der Trupp soll.',
  'Pick where the ships should go.': 'Wähle, wohin die Schiffe sollen.',
  'Ships cannot be split off a land stack.':
    'Von einem Landtrupp lassen sich keine Schiffe abspalten.',
  'The stack does not have that many units.': 'So viele Einheiten hat der Trupp nicht.',
  'The path must go from spot to neighbouring spot.':
    'Der Weg muss von Platz zu Nachbarplatz führen.',
  'Enemy ships are in the way.': 'Feindliche Schiffe versperren den Weg.',
  'Pick at least one unit.': 'Wähle mindestens eine Einheit.',
  'Pick at least one ship.': 'Wähle mindestens ein Schiff.',
  'You can only recruit at your own buildings.': 'Du kannst nur in eigenen Gebäuden anwerben.',
  'Only a trade ship can work a trade route.':
    'Nur ein Handelsschiff kann eine Handelsroute fahren.',
  'A route needs two different ports.': 'Eine Route braucht zwei verschiedene Häfen.',
  'Both ends of a trade route must be your own ports.':
    'Beide Enden einer Handelsroute müssen eigene Häfen sein.',
  'Enemy warships blockade one of these ports.':
    'Feindliche Kriegsschiffe blockieren einen dieser Häfen.',
  'Move the trade ship to the water spot next to one of the two ports first.':
    'Fahre das Handelsschiff zuerst zum Wasserplatz neben einem der beiden Häfen.',
  'There is no open sea between those two ports.':
    'Zwischen diesen Häfen gibt es kein freies Meer.',
  'The robber can only stand on land.': 'Der Räuber kann nur an Land stehen.',
  'The robber must move to a different hex.': 'Der Räuber muss auf ein anderes Feld ziehen.',
  'That player has no building next to this hex.':
    'Dieser Spieler hat kein Gebäude neben diesem Feld.',
  'Choose which player to steal from.': 'Wähle, wen du bestehlen willst.',
  'The game is not in the setup phase.': 'Das Spiel ist nicht in der Aufbauphase.',
  'Choose a spot for your settlement.': 'Wähle einen Platz für deine Siedlung.',
  'That is not a valid spot on land.': 'Das ist kein gültiger Platz an Land.',
  'Your starting settlements must be on your home island.':
    'Deine Startsiedlungen müssen auf deiner Heimatinsel liegen.',
  'Your first settlement must be on the coast, next to the sea.':
    'Deine erste Siedlung muss an der Küste liegen, direkt am Meer.',
  'Choose a road next to the settlement you just placed.':
    'Wähle eine Straße neben der Siedlung, die du gerade gesetzt hast.',
  'Your road must touch the settlement you just placed.':
    'Deine Straße muss die gerade gesetzte Siedlung berühren.',
  'You received your starting kit: resources, a scout and a scout ship.':
    'Du hast dein Startpaket bekommen: Rohstoffe, einen Späher und ein Späherschiff.',
  'Write a message first.': 'Schreibe zuerst eine Nachricht.',
  'There is no open offer to accept.': 'Es gibt kein offenes Angebot zum Annehmen.',
  'That offer is no longer open.': 'Dieses Angebot ist nicht mehr offen.',
  'You cannot accept your own offer.': 'Du kannst dein eigenes Angebot nicht annehmen.',
  'There is no open offer.': 'Es gibt kein offenes Angebot.',
  'Only the player who made the offer can cancel it.':
    'Nur wer das Angebot gemacht hat, kann es zurückziehen.',
  'You do not have a building there.': 'Dort hast du kein Gebäude.',
  'Only a settlement can become a village.': 'Nur eine Siedlung kann zum Dorf werden.',
  'Only a village can become a city.': 'Nur ein Dorf kann zur Stadt werden.',
  'Only a city can become the capital.': 'Nur eine Stadt kann zur Hauptstadt werden.',
  'You can only have one capital.': 'Du kannst nur eine Hauptstadt haben.',
  'Ports can only be built on the coast.': 'Häfen kann man nur an der Küste bauen.',
  'A port needs a free sea spot next to it for ships.':
    'Ein Hafen braucht daneben einen freien Wasserplatz für Schiffe.',
  'You can only build ships at your own port.': 'Schiffe baust du nur in deinem eigenen Hafen.',
  'Ships can only be built at a port. Only a village with the Port archetype has a shipyard.':
    'Schiffe werden nur in einem Hafen gebaut. Nur ein Dorf mit dem Archetyp Hafen hat eine Werft.',
  'A galleon can only be built at a port that is also a city.':
    'Eine Galeone wird nur in einem Hafen gebaut, der zugleich Stadt oder Hauptstadt ist.',
  'Enemy warships blockade this port: its shipyard is closed until they leave.':
    'Feindliche Kriegsschiffe blockieren diesen Hafen: Die Werft bleibt zu, bis sie abziehen.',
  'This port has no free sea spot next to it for a new ship.':
    'Dieser Hafen hat keinen freien Wasserplatz für ein neues Schiff.',
  'Land units cannot be split off a ship. Unload them first.':
    'Landeinheiten lassen sich nicht vom Schiff abspalten. Lade sie zuerst aus.',
  'The fleet does not have that many ships.': 'So viele Schiffe hat die Flotte nicht.',
  'Unload the cargo first, or move the whole fleet.':
    'Lade zuerst die Fracht aus oder bewege die ganze Flotte.',
  'Ships cannot sail over land.': 'Schiffe können nicht über Land fahren.',
  'Ships can only attack across the water.': 'Schiffe können nur über das Wasser angreifen.',
  'There is nothing to attack there.': 'Dort gibt es nichts anzugreifen.',
  'Ships can only shell a garrison. There is no garrison there to bombard.':
    'Schiffe können nur eine Besatzung beschießen. Dort ist keine Besatzung.',
  'Only land units can board a ship.': 'Nur Landeinheiten können an Bord gehen.',
  'Only a transport can carry land units.': 'Nur ein Transportschiff kann Landeinheiten tragen.',
  'That ship carries nothing.': 'Dieses Schiff hat nichts geladen.',
  'That ship has no movement points left to unload.':
    'Dieses Schiff hat keine Bewegungspunkte mehr zum Ausladen.',
  'Units can only be unloaded onto a land spot right next to the ship.':
    'Einheiten lassen sich nur auf einen Landplatz direkt neben dem Schiff ausladen.',
  'The ship does not carry that many units.': 'So viele Einheiten hat das Schiff nicht geladen.',
  'You cannot unload there.': 'Dort kannst du nicht ausladen.',
  'Only a transport can found a colony.': 'Nur ein Transportschiff kann eine Kolonie gründen.',
  'A colony needs a spot on a coast.': 'Eine Kolonie braucht einen Platz an der Küste.',
  'Ships are not available yet.': 'Schiffe gibt es noch nicht.',
  'Finish the setup phase first.': 'Beende zuerst die Aufbauphase.',
  'Roll the dice first.': 'Würfle zuerst.',
  'Move the robber first.': 'Setze zuerst den Räuber um.',
  'You have already rolled this turn.': 'Du hast in diesem Zug schon gewürfelt.',
  'The robber has already moved.': 'Der Räuber ist schon umgesetzt.',
  'It is not your turn.': 'Du bist nicht am Zug.',
  'You cannot do this right now.': 'Das geht gerade nicht.',
  'You cannot do that there.': 'Das geht dort nicht.',
  'No movement points left.': 'Keine Bewegungspunkte mehr.',
  // lobby, rooms, server
  'Slow down: too many requests.': 'Langsamer: zu viele Anfragen.',
  'Something went wrong on the server.': 'Auf dem Server ist etwas schiefgelaufen.',
  'You are already in a room. Leave it first.': 'Du bist schon in einem Raum. Verlasse ihn zuerst.',
  'The game has not started yet.': 'Das Spiel hat noch nicht begonnen.',
  'You are chatting too fast.': 'Du schreibst zu schnell.',
  'The server is full right now. Please try again later.':
    'Der Server ist gerade voll. Bitte versuche es später noch einmal.',
  'Those settings are not allowed.': 'Diese Einstellungen sind nicht erlaubt.',
  'No room with that code. Check the letters and try again.':
    'Es gibt keinen Raum mit diesem Code. Prüfe die Buchstaben und versuche es noch einmal.',
  'Wrong room password.': 'Falsches Raum-Passwort.',
  'This game has already started.': 'Dieses Spiel hat schon begonnen.',
  'The game has already started.': 'Das Spiel hat schon begonnen.',
  'This room is full.': 'Dieser Raum ist voll.',
  'Someone in this room already uses that name. Pick another one.':
    'Jemand in diesem Raum heißt schon so. Wähle einen anderen Namen.',
  'Your seat was not found. The room may have been closed.':
    'Dein Platz wurde nicht gefunden. Vielleicht wurde der Raum geschlossen.',
  'Only the host can change the settings.': 'Nur der Gastgeber kann die Einstellungen ändern.',
  'There are already more players in the room than that.':
    'Es sind schon mehr Spieler im Raum als erlaubt.',
  'Only the host can start the game.': 'Nur der Gastgeber kann das Spiel starten.',
  'Nobody is in the room.': 'Niemand ist im Raum.',
  'The server is restarting. Your game is saved.':
    'Der Server startet neu. Dein Spiel ist gespeichert.',
  'You opened this game in another tab. This tab is now idle.':
    'Du hast das Spiel in einem anderen Tab geöffnet. Dieser Tab ist jetzt inaktiv.',
  // action labels (rules/legal.ts)
  'Place settlement': 'Siedlung setzen',
  'Place road': 'Straße setzen',
  'Roll dice': 'Würfeln',
  'End turn': 'Zug beenden',
  'Build road': 'Straße bauen',
  'Build settlement': 'Siedlung bauen',
  'Upgrade to city': 'Zur Stadt ausbauen',
  'Upgrade to capital': 'Zur Hauptstadt ausbauen',
  'Village: port': 'Dorf: Hafen',
  'Village: fortress': 'Dorf: Festung',
  'Village: trade': 'Dorf: Handel',
  'Village: gathering': 'Dorf: Sammler',
  'Move robber here': 'Räuber hierher setzen',
  Attack: 'Angreifen',
  'Pillage road': 'Straße plündern',
};

const RULES: Rule[] = [
  [/^(.+) built a road\.$/, (m) => `${m[1]} hat eine Straße gebaut.`],
  [/^(.+) built a settlement\.$/, (m) => `${m[1]} hat eine Siedlung gebaut.`],
  [/^(.+) upgraded a village to a city\.$/, (m) => `${m[1]} hat ein Dorf zur Stadt ausgebaut.`],
  [
    /^(.+) upgraded a settlement to a (port|fortress|trade|gathering) village\.$/,
    (m) => {
      const kind = { port: 'Hafen', fortress: 'Festungs', trade: 'Handels', gathering: 'Sammler' }[
        m[2] as 'port'
      ];
      return `${m[1]} hat eine Siedlung zum ${m[2] === 'port' ? 'Hafendorf' : `${kind}dorf`} ausgebaut.`;
    },
  ],
  [/^(.+) made a city the capital\.$/, (m) => `${m[1]} hat eine Stadt zur Hauptstadt gemacht.`],
  [
    /^(.+) rolled (\d+)(?: \((\d+) \+ (\d+)\))?\.$/,
    (m) => `${m[1]} hat ${m[2]} gewürfelt${m[3] ? ` (${m[3]} + ${m[4]})` : ''}.`,
  ],
  [/^(.+) ended their turn\.$/, (m) => `${m[1]} hat den Zug beendet.`],
  [/^(.+) wins the game!$/, (m) => `${m[1]} gewinnt das Spiel!`],
  [/^You received (.+)\.$/, (m) => `Du hast ${nouns(m[1] as string)} bekommen.`],
  [
    /^You received (.+) for your second settlement\.$/,
    (m) => `Du hast ${nouns(m[1] as string)} für deine zweite Siedlung bekommen.`,
  ],
  [/^(.+) discarded (\d+) cards\.$/, (m) => `${m[1]} hat ${m[2]} Karten abgeworfen.`],
  [/^You discarded (.+)\.$/, (m) => `Du hast ${nouns(m[1] as string)} abgeworfen.`],
  [/^(.+) moved the robber\.$/, (m) => `${m[1]} hat den Räuber umgesetzt.`],
  [/^(.+) stole a card from (.+)\.$/, (m) => `${m[1]} hat ${m[2]} eine Karte gestohlen.`],
  [
    /^You stole 1 (\w+) from (.+)\.$/,
    (m) => `Du hast 1 ${nouns(m[1] as string)} von ${m[2]} gestohlen.`,
  ],
  [
    /^(.+) stole 1 (\w+) from you\.$/,
    (m) => `${m[1]} hat dir 1 ${nouns(m[2] as string)} gestohlen.`,
  ],
  [/^(.+) had no cards to steal\.$/, (m) => `${m[1]} hatte keine Karten zum Stehlen.`],
  [
    /^(.+) lit a beacon on the coast\.$/,
    (m) => `${m[1]} hat ein Leuchtfeuer an der Küste entzündet.`,
  ],
  [/^(.+) placed a settlement\.$/, (m) => `${m[1]} hat eine Siedlung gesetzt.`],
  [/^(.+) placed a road\.$/, (m) => `${m[1]} hat eine Straße gesetzt.`],
  [
    /^Setup is complete\. (.+) rolls first\.$/,
    (m) => `Der Aufbau ist fertig. ${m[1]} würfelt zuerst.`,
  ],
  [/^It is (.+)'s turn to place\.$/, (m) => `${m[1]} ist mit dem Setzen dran.`],
  [/^It is (.+)'s turn\.$/, (m) => `${m[1]} ist am Zug.`],
  [
    /^(.+) traded (.+) to the bank for (.+)\.$/,
    (m) =>
      `${m[1]} hat ${nouns(m[2] as string)} bei der Bank gegen ${nouns(m[3] as string)} getauscht.`,
  ],
  [
    /^(.+) offers (.+) for (.+)\.$/,
    (m) => `${m[1]} bietet ${nouns(m[2] as string)} für ${nouns(m[3] as string)}.`,
  ],
  [
    /^(.+) accepted (.+)'s offer: (.+) for (.+)\.$/,
    (m) =>
      `${m[1]} hat das Angebot von ${m[2]} angenommen: ${nouns(m[3] as string)} gegen ${nouns(m[4] as string)}.`,
  ],
  [
    /^(.+)'s offer was withdrawn \(they no longer have the cards\)\.$/,
    (m) => `Das Angebot von ${m[1]} wurde zurückgezogen (die Karten fehlen).`,
  ],
  [/^(.+) cancelled their offer\.$/, (m) => `${m[1]} hat das Angebot zurückgezogen.`],
  [
    /^The bank trades (\d+):1\. Give (.+) in multiples of (\d+)\.$/,
    (m) => `Die Bank tauscht ${m[1]}:1. Gib ${nouns(m[2] as string)} in Vielfachen von ${m[3]}.`,
  ],
  [
    /^You need (.+)\.$/,
    (m) => `Dir fehlen ${nouns((m[1] as string).replace(/(\d+) more /g, '$1 weitere '))}.`,
  ],
  [/^(.+) recruited (.+)\.$/, (m) => `${m[1]} hat ${nouns(m[2] as string)} angeworben.`],
  [/^(.+) built (\d+ .+)\.$/, (m) => `${m[1]} hat ${nouns(m[2] as string)} gebaut.`],
  [
    /^(.+) moved (.+) and ran into an enemy\.$/,
    (m) => `${m[1]} hat ${nouns(m[2] as string)} bewegt und ist auf einen Feind gestoßen.`,
  ],
  [/^(.+) moved (.+)\.$/, (m) => `${m[1]} hat ${nouns(m[2] as string)} bewegt.`],
  [
    /^(.+) sailed (.+) and ran into enemy ships\.$/,
    (m) => `${m[1]} ist mit ${nouns(m[2] as string)} gesegelt und auf feindliche Schiffe gestoßen.`,
  ],
  [/^(.+) sailed (.+)\.$/, (m) => `${m[1]} ist mit ${nouns(m[2] as string)} gesegelt.`],
  [
    /^(.+) loaded (.+) onto a transport\.$/,
    (m) => `${m[1]} hat ${nouns(m[2] as string)} auf ein Transportschiff geladen.`,
  ],
  [/^(.+) landed (.+)\.$/, (m) => `${m[1]} hat ${nouns(m[2] as string)} an Land gesetzt.`],
  [
    /^(.+) attacks from the sea with (.+)\.$/,
    (m) => `${m[1]} greift mit ${nouns(m[2] as string)} vom Meer aus an.`,
  ],
  [/^(.+) founded a new colony\.$/, (m) => `${m[1]} hat eine neue Kolonie gegründet.`],
  [
    /^(.+) has lost everything and is out of the game\.$/,
    (m) => `${m[1]} hat alles verloren und ist ausgeschieden.`,
  ],
  [/^(.+) now has the Largest Army\.$/, (m) => `${m[1]} hat jetzt die größte Armee.`],
  [
    /^(.+)'s fortress cannot be taken without a siege engine\.$/,
    (m) => `Die Festung von ${m[1]} fällt nur mit einer Belagerungsmaschine.`,
  ],
  [/^(.+)'s survivors retreat\.$/, (m) => `Die Überlebenden von ${m[1]} ziehen sich zurück.`],
  [
    /^(.+)'s survivors have nowhere to retreat and are destroyed\.$/,
    (m) => `Die Überlebenden von ${m[1]} können nirgends hin und werden vernichtet.`,
  ],
  [
    /^(.+) captured (.+)'s (fortress )?(settlement|village|city|capital)\.$/,
    (m) => {
      const what = {
        settlement: 'die Siedlung',
        village: 'das Dorf',
        city: 'die Stadt',
        capital: 'die Hauptstadt',
      }[m[4] as 'city'];
      return `${m[1]} hat ${m[3] ? `${what} (Festung)` : what} von ${m[2]} erobert.`;
    },
  ],
  [
    /^(.+) took over (.+)'s road \(rolled (\d+) \+ (\d+) supply\)\.$/,
    (m) => `${m[1]} hat die Straße von ${m[2]} übernommen (gewürfelt ${m[3]} + ${m[4]} Nachschub).`,
  ],
  [
    /^(.+) failed to pillage (.+)'s road \(rolled (\d+) \+ (\d+) supply\) and lost (.+)\.$/,
    (m) =>
      `${m[1]} ist beim Plündern der Straße von ${m[2]} gescheitert (gewürfelt ${m[3]} + ${m[4]} Nachschub) und verlor ${nouns(m[5] as string)}.`,
  ],
  [
    /^(.+) (attacked|bombarded) (.+?)'s (.+) with (.+): the (attackers win|defenders hold) \((.+) against (.+)\)\. Attackers lost (.+), defenders lost (.+)\.$/,
    (m) =>
      `${m[1]} hat ${m[3]} (${nouns(m[4] as string)}) mit ${nouns(m[5] as string)} ${m[2] === 'bombarded' ? 'beschossen' : 'angegriffen'}: ${m[6] === 'attackers win' ? 'die Angreifer siegen' : 'die Verteidiger halten stand'} (${m[7]} gegen ${m[8]}). Angreifer verloren ${nouns(m[9] as string)}, Verteidiger verloren ${nouns(m[10] as string)}.`,
  ],
  [
    /^(.+) lost a trade route: its ship or port is gone\.$/,
    (m) => `${m[1]} hat eine Handelsroute verloren: Schiff oder Hafen ist weg.`,
  ],
  [
    /^A trade route brought (.+) (\d+) (\w+)\.$/,
    (m) => `Eine Handelsroute brachte ${m[1]} ${m[2]} ${nouns(m[3] as string)}.`,
  ],
  [/^(.+) opened a trade route\.$/, (m) => `${m[1]} hat eine Handelsroute eröffnet.`],
  [/^(.+) (?:changed|moved) a trade route\.$/, (m) => `${m[1]} hat eine Handelsroute geändert.`],
  [
    /^(.+) (joined|left|reconnected|disconnected|came back)\.$/,
    (m) =>
      `${m[1]} ${{ joined: 'ist beigetreten', left: 'hat den Raum verlassen', reconnected: 'ist wieder da', disconnected: 'ist offline gegangen', 'came back': 'ist wieder da' }[m[2] as string]}.`,
  ],
  [/^(.+) is the new host\.$/, (m) => `${m[1]} ist jetzt Gastgeber.`],
  [
    /^Could not start the game: (.+)\.$/,
    (m) => `Das Spiel konnte nicht gestartet werden: ${m[1]}.`,
  ],
  [
    /^(.+?) units can only be recruited in a city\.$/,
    (m) => `${nouns(m[1] as string)} lassen sich nur in einer Stadt anwerben.`,
  ],
  [/^You do not have a (.+) card\.$/, (m) => `Du hast keine ${card(m[1] as string)}-Karte.`],
  [/^Pick exactly (\d+) resources\.$/, (m) => `Wähle genau ${m[1]} Rohstoffe.`],
  [/^(.+) bought a development card\.$/, (m) => `${m[1]} hat eine Entwicklungskarte gekauft.`],
  [/^You drew a (.+) card\.$/, (m) => `Du hast eine ${card(m[1] as string)}-Karte gezogen.`],
  [
    /^(.+) played a (Knight|Victory Point|Road Building|Year of Plenty|Monopoly|Scout Party|Levy|Sea Chart) card\.$/,
    (m) => `${m[1]} hat die Karte „${card(m[2] as string)}“ ausgespielt.`,
  ],
  [
    /^(.+) built (a free road|two free roads)\.$/,
    (m) =>
      `${m[1]} hat ${m[2] === 'a free road' ? 'eine Gratis-Straße' : 'zwei Gratis-Straßen'} gebaut.`,
  ],
  [
    /^(.+) took (.+) from the bank\.$/,
    (m) => `${m[1]} hat sich ${nouns(m[2] as string)} von der Bank genommen.`,
  ],
  [
    /^(.+) called a monopoly on (\w+) and took (\d+) cards\.$/,
    (m) =>
      `${m[1]} hat ein Monopol auf ${nouns(m[2] as string)} ausgerufen und ${m[3]} Karten genommen.`,
  ],
  [
    /^(.+) took your (\d+) (\w+)\.$/,
    (m) => `${m[1]} hat dir ${m[2]} ${nouns(m[3] as string)} abgenommen.`,
  ],
  [
    /^Your scouts explored the area( \(nothing new\))?\.$/,
    (m) => `Deine Späher haben die Gegend erkundet${m[1] ? ' (nichts Neues)' : ''}.`,
  ],
  [/^(.+) called up (.+)\.$/, (m) => `${m[1]} hat ${nouns(m[2] as string)} aufgeboten.`],
  [
    /^(.+)'s fleet sails faster this turn\.$/,
    (m) => `Die Flotte von ${m[1]} fährt in diesem Zug schneller.`,
  ],
  [/^Move here \((.+) MP\)$/, (m) => `Hierher ziehen (${m[1]} BP)`],
];

/** German version of a server sentence when we know it; the original text otherwise. */
export function translateServerText(text: string): string {
  if (getLang() === 'en') return text;
  const exact = EXACT[text];
  if (exact) return exact;
  for (const [re, make] of RULES) {
    const m = text.match(re);
    if (m) return make(m);
  }
  return text;
}
