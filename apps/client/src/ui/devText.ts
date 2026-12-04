// Strings of the development-card panel (kept apart from text.ts so the two tables stay small).
import { fill, getLang } from '../i18n';

const en = {
  'dev.title': 'Development cards',
  'dev.tip':
    'Buy a secret card from the deck. You can play it from your next turn on, one card per turn. Victory Point cards count by themselves.',
  'dev.buy': 'Buy a card',
  'dev.left': '{n} left in the deck',
  'dev.none': 'You hold no development cards.',
  'dev.hiddenVp': '{n} secret victory points',
  'dev.play': 'Play',
  'dev.cancel': 'Cancel',
  'dev.confirm': 'Play card',
  'dev.pickHex': 'Click a hex on the map.',
  'dev.pickHexLand': 'Click a land hex on the map.',
  'dev.pickEdge': 'Click a free road spot on the map, then add it.',
  'dev.pickVertex': 'Click one of your buildings on the map.',
  'dev.addRoad': 'Add this road',
  'dev.roads': 'Roads chosen: {n} of 2',
  'dev.buildRoads': 'Build the roads',
  'dev.plenty': 'Pick 2 resources: {picked}',
  'dev.pickRes': 'Pick the resource everybody must give you.',
  'dev.pickUnit': 'Which unit?',
  'dev.moveHere': 'Move the robber here',
  'dev.scoutHere': 'Scout around here',
  'dev.callUp': 'Call up here',
  'dev.victims': 'Steal from…',
  'dev.cards': '{n} cards',
  'dev.count': '{n} development cards',
  'card.knight': 'Knight',
  'card.victoryPoint': 'Victory Point',
  'card.roadBuilding': 'Road Building',
  'card.yearOfPlenty': 'Year of Plenty',
  'card.monopoly': 'Monopoly',
  'card.scoutParty': 'Scout Party',
  'card.levy': 'Levy',
  'card.seaChart': 'Sea Chart',
  'card.knight.text': 'Move the robber and steal a card. May be played before the dice roll.',
  'card.victoryPoint.text': '1 secret victory point. Revealed by winning.',
  'card.roadBuilding.text': 'Build 2 roads for free.',
  'card.yearOfPlenty.text': 'Take any 2 resources from the bank.',
  'card.monopoly.text': 'Name a resource: every other player gives you all of theirs.',
  'card.scoutParty.text': 'Explore all hexes within {r} of a hex you already know.',
  'card.levy.text': 'Call up a free land unit at one of your buildings.',
  'card.seaChart.text': 'All your ships get {n} extra movement points this turn.',
} as const;

export type DevKey = keyof typeof en;

const de: Record<DevKey, string> = {
  'dev.title': 'Entwicklungskarten',
  'dev.tip':
    'Kaufe eine geheime Karte vom Stapel. Ab deinem nächsten Zug kannst du sie ausspielen, eine Karte pro Zug. Siegpunktkarten zählen von selbst.',
  'dev.buy': 'Karte kaufen',
  'dev.left': 'Noch {n} im Stapel',
  'dev.none': 'Du hast keine Entwicklungskarten.',
  'dev.hiddenVp': '{n} geheime Siegpunkte',
  'dev.play': 'Ausspielen',
  'dev.cancel': 'Abbrechen',
  'dev.confirm': 'Karte ausspielen',
  'dev.pickHex': 'Klicke auf der Karte ein Feld an.',
  'dev.pickHexLand': 'Klicke auf der Karte ein Landfeld an.',
  'dev.pickEdge': 'Klicke einen freien Straßenplatz an und füge ihn dann hinzu.',
  'dev.pickVertex': 'Klicke eines deiner Gebäude auf der Karte an.',
  'dev.addRoad': 'Diese Straße hinzufügen',
  'dev.roads': 'Gewählte Straßen: {n} von 2',
  'dev.buildRoads': 'Straßen bauen',
  'dev.plenty': 'Wähle 2 Rohstoffe: {picked}',
  'dev.pickRes': 'Wähle den Rohstoff, den dir alle geben müssen.',
  'dev.pickUnit': 'Welche Einheit?',
  'dev.moveHere': 'Räuber hierher setzen',
  'dev.scoutHere': 'Hier auskundschaften',
  'dev.callUp': 'Hier aufbieten',
  'dev.victims': 'Stehlen bei …',
  'dev.cards': '{n} Karten',
  'dev.count': '{n} Entwicklungskarten',
  'card.knight': 'Ritter',
  'card.victoryPoint': 'Siegpunkt',
  'card.roadBuilding': 'Straßenbau',
  'card.yearOfPlenty': 'Erfindung',
  'card.monopoly': 'Monopol',
  'card.scoutParty': 'Spähtrupp',
  'card.levy': 'Rekrutierung',
  'card.seaChart': 'Seekarte',
  'card.knight.text':
    'Setze den Räuber um und stiehl eine Karte. Darf schon vor dem Würfeln gespielt werden.',
  'card.victoryPoint.text': '1 geheimer Siegpunkt. Wird erst beim Sieg sichtbar.',
  'card.roadBuilding.text': 'Baue 2 Straßen gratis.',
  'card.yearOfPlenty.text': 'Nimm dir 2 beliebige Rohstoffe von der Bank.',
  'card.monopoly.text': 'Nenne einen Rohstoff: Alle anderen geben dir ihre gesamten Karten davon.',
  'card.scoutParty.text':
    'Erkunde alle Felder im Umkreis von {r} um ein Feld, das du schon kennst.',
  'card.levy.text': 'Biete gratis eine Landeinheit in einem deiner Gebäude auf.',
  'card.seaChart.text': 'Alle deine Schiffe bekommen in diesem Zug {n} Bewegungspunkte extra.',
};

/** Translate a development-card UI string. */
export function dt(key: DevKey, params: Record<string, string | number> = {}): string {
  return fill((getLang() === 'de' ? de : en)[key], params);
}

export const DEV_TABLES = { en: en as Record<DevKey, string>, de };
