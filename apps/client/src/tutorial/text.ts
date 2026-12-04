// Every string of the interactive tutorial, English and German. Same contract as ui/text.ts: the
// German table is typed as Record<TutKey, string>, so a missing translation is a compile error,
// and i18n.test.ts checks that both tables have the same keys and placeholders.
import { fill, getLang } from '../i18n';

const en = {
  // ---- first-run offer and menus ----
  'tut.first.title': 'New here?',
  'tut.first.body':
    'Learn the game in about 5 minutes. A short hands-on tutorial walks you through every rule. It runs on your device only: no room and no other players needed.',
  'tut.first.start': 'Start tutorial',
  'tut.first.later': 'Maybe later',
  'tut.first.never': "Don't ask again",
  'tut.menu.button': 'Tutorial',
  'tut.menu.hint': 'Learn the game in about 5 minutes',
  'tut.help.title': 'Help',
  'tut.help.start': 'Interactive tutorial',
  'tut.help.startHint': 'Practise on a small offline board. Your running game is not touched.',
  'tut.help.rules': 'Rules cheat sheet',
  'tut.help.restart': 'Restart tutorial',
  'tut.name.me': 'You',
  'tut.name.bot': 'Bot',

  // ---- coach card ----
  'tut.ui.coach': 'Tutorial coach',
  'tut.ui.progress': 'Step {n} of {total}',
  'tut.ui.next': 'Next',
  'tut.ui.back': 'Back',
  'tut.ui.skip': 'Skip step',
  'tut.ui.exit': 'Exit tutorial',
  'tut.ui.try': 'Your turn to try it',
  'tut.ui.wait': 'The Bot is playing. One moment ...',
  'tut.ui.hide': 'Hide',
  'tut.ui.show': 'Show coach',
  'tut.ui.keys': 'Keys: Right arrow = next, Left arrow = back, Esc = leave.',
  'tut.ui.exitTitle': 'Leave the tutorial?',
  'tut.ui.exitBody': 'You can start it again any time from the menu or the help button.',
  'tut.ui.exitConfirm': 'Leave',
  'tut.ui.exitCancel': 'Keep learning',
  'tut.ui.stepDone': 'Done! Next: {title}',

  // ---- refusals (shown as a toast when a click does not fit the step) ----
  'tut.reason.explain': 'Press Next in the tutorial box first. This step is only explained.',
  'tut.reason.notNow':
    'Not now: please do the highlighted thing first. (Skip step in the tutorial box moves on.)',
  'tut.reason.bankRatio': 'In this lesson, trade exactly {n} cards of one kind with the bank.',
  'tut.reason.count': 'In this lesson, recruit exactly {n} at once (use the + button).',

  // ---- completion ----
  'tut.done.title': 'Tutorial complete!',
  'tut.done.intro': 'You have seen every part of the game. A short recap:',
  'tut.done.r1': 'Collect victory points with settlements, cities, castles and bonuses.',
  'tut.done.r2': 'Dice pay resources; build, trade and recruit with them.',
  'tut.done.r3': 'A 7 moves the robber and costs big hands half their cards.',
  'tut.done.r4': 'Ports give you ships; transports carry troops to new islands.',
  'tut.done.r5': 'Fog hides what you cannot see: scout before you strike.',
  'tut.done.r6': 'Check the forecast, bring siege engines for castles.',
  'tut.done.lobby': 'Create a lobby',
  'tut.done.menu': 'Back to menu',
  'tut.done.game': 'Back to my game',

  // ---- the steps ----
  'tut.goal.title': 'The goal',
  'tut.goal.body':
    'Be the first to reach {vp} victory points (VP). Your points are shown up here. Settlements, cities, castles and two big bonuses all add to them.',
  'tut.board.title': 'The board',
  'tut.board.body':
    'Hexagons are land (forest, hills, pasture, fields, mountains, desert) or sea. A number token tells which dice roll pays that hex; 6 and 8 come up most often. Drag to pan and use the wheel to zoom.',

  'tut.setupBeacon.title': 'Place your first settlement',
  'tut.setupBeacon.body':
    'Click the glowing spot on the coast, then confirm in the Actions box. Your first settlement has to touch the sea. It becomes your beacon, which every player can see for the whole game.',
  'tut.setupBeaconRoad.title': 'Add a road',
  'tut.setupBeaconRoad.body':
    'Every settlement comes with a road. Click the glowing edge next to it, then confirm.',
  'tut.setupSecond.title': 'Your second settlement',
  'tut.setupSecond.body':
    'The Bot placed its start while you read. Now place your second settlement on the glowing spot (click, then confirm). It stays hidden from others and pays you one card for every land hex around it.',
  'tut.setupSecondRoad.title': 'Another road',
  'tut.setupSecondRoad.body':
    'Place its road on the glowing edge (click, then confirm). Then you get your starting kit: a few cards, a scout and a scout ship.',

  'tut.fog.title': 'Fog of war',
  'tut.fog.body':
    "You only see what your buildings, units and ships can see. Bright hexes are visible right now. Dim hexes are explored: you remember the land, but not what stands there. Pale ghosts show what you saw last, which may be outdated. Black means unexplored. The Bot's beacon is public, so you always know where it started.",

  'tut.roll.title': 'Roll the dice',
  'tut.roll.body':
    'Every turn starts with a roll. Press Roll dice (or the R key). Each building next to a hex with the rolled number gets cards: 1 for a settlement, 2 for a city.',
  'tut.production.title': 'Production',
  'tut.production.body':
    'An 8 came up, so the brick hex next to your settlement paid 1 brick. Your cards are shown at the bottom. A hex with the robber pays nothing.',

  'tut.road.title': 'Build a road',
  'tut.road.body':
    'A road costs {cost} and must connect to your own roads or buildings. Click the glowing edge and press Road in the little menu that appears. (We topped up your hand so you can build right away.)',
  'tut.settlement.title': 'Build a settlement',
  'tut.settlement.body':
    'A settlement costs {cost}. It needs one of your roads next to it and must be at least two edges away from every other settlement: the distance rule. Click the glowing spot and press Settlement in the little menu that appears.',
  'tut.archetypes.title': 'Buildings grow in four steps',
  'tut.archetypes.body':
    'Settlement, Village, City, Capital (only one). When a settlement becomes a village you choose one archetype for good: Port (ships, harbour trade), Fortress (defence, supply), Trade (cards safe from the robber, better development cards) or Gathering (more resources). Select a building to see its ladder and what it does.',
  'tut.city.title': 'Make it a port village',
  'tut.city.body':
    'Click your first settlement, then press Upgrade ({cost}) and pick the Port card. A village picks one archetype for good: Port (ships and harbour trade), Fortress (defence), Trade (safe cards) or Gathering (more resources). Your coast makes Port a good choice.',

  'tut.hand.title': 'Your hand',
  'tut.hand.body':
    'Resources: wood, brick, wool, grain and ore. Keep an eye on the total: when a 7 is rolled, everybody holding more than {limit} cards loses half of them.',
  'tut.bank.title': 'Trade with the bank',
  'tut.bank.body':
    'Press Trade, pick Bank, add {ratio} cards of one kind with + and 1 card of another kind you want, then press Trade with bank. We gave you 4 spare wool to trade.',
  'tut.tradeOffer.title': 'Offer a trade',
  'tut.tradeOffer.body':
    'Open Trade, pick All players, choose what you give and what you want, and press Offer to everyone. Anyone can accept it, even in their own turn. The Bot answers in a moment.',
  'tut.endTurn.title': 'End your turn',
  'tut.endTurn.body':
    'When you are done, press End turn (or E). The Bot plays its turn, then it is yours again.',

  'tut.seven.title': 'A 7 is rolled',
  'tut.seven.body':
    'A 7 pays nobody. Instead everyone with more than {limit} cards loses half of them at random, and the player who rolled moves the robber. Roll the dice: this one will be a 7.',
  'tut.robber.title': 'Move the robber',
  'tut.robber.body':
    "The robber blocks the hex it stands on. Click the glowing hex next to the Bot's settlements, then confirm: you steal one random card from the Bot.",

  'tut.port.title': 'Upgrade to a city',
  'tut.port.body':
    'Select your village again and press Upgrade ({cost}). A city pays double, sees farther, holds more troops and keeps its archetype. Later one city can become your only capital.',
  'tut.harbor.title': 'Harbour trade',
  'tut.harbor.body':
    'With a port the bank asks only {ratio} cards for 1. Trade again and feel the difference.',
  'tut.ship.title': 'Build a ship',
  'tut.ship.body':
    'Ships are built in port cities only. Select your port city, open Recruit and build a Transport ({cost}). It carries troops across the sea. New ships can sail from the next turn on.',

  'tut.caps.title': 'Supply and fleet caps',
  'tut.caps.body':
    'Troops cost supply. A settlement carries {settlement}, a city {city}, and your units may never use more. Every port also keeps at most {fleet} ships. Click your city: the two meters show both limits.',
  'tut.recruit.title': 'Recruit infantry',
  'tut.recruit.body':
    'Soldiers are recruited in settlements and cities. Select your new settlement, raise the count to 3 with the + button and recruit infantry ({cost} each). Recruits can act from your next turn.',
  'tut.scout.title': 'Recruit a scout',
  'tut.scout.body':
    'Scouts are cheap, fast and see far. Select your other settlement (the hidden one) and recruit a scout there ({cost}).',
  'tut.army.title': 'Largest Army and Master of the Seas',
  'tut.army.body':
    'Land units worth at least {supply} supply give you the Largest Army: +{vp} VP while nobody has more. Master of the Seas works the same with warships (frigate 1, galleon 2) and needs {value} or more. Look at the scoreboard: your points just grew.',

  'tut.nextTurn.title': 'A new turn',
  'tut.nextTurn.body':
    'Press End turn, then roll for your next turn. Your recruits and your transport are ready to move now.',
  'tut.explore.title': 'Explore with the scout ship',
  'tut.explore.body':
    'Click your scout ship, then the marked spot. A ship moves up to its movement points (MP) per turn, one step each. What it sees on the way stays explored.',
  'tut.move.title': 'Move a stack',
  'tut.move.body':
    'Click your infantry, then the marked spot. Walking costs 1 MP per step, but only half on your own roads: this trip costs just 1 of the 2 MP.',
  'tut.load.title': 'Board the transport',
  'tut.load.body':
    'Troops next to your transport can board it. Select the infantry and press Board transport. Boarding uses up their remaining movement.',
  'tut.sail.title': 'Set sail',
  'tut.sail.body':
    'Select the transport and click the marked spot on the island to the south. The dotted line shows the path and the MP you keep.',
  'tut.unload.title': 'Land the troops',
  'tut.unload.body':
    'Select the transport and click the marked landing spot (or press Unload cargo first). Troops that land can act from the next turn on. The red building nearby belongs to the Bot.',
  'tut.colonize.title': 'Found a colony',
  'tut.colonize.body':
    'A transport on a free coast spot can found a settlement right there ({cost}). Select it and press Found colony here. A colony pays out its hexes like any settlement.',

  'tut.turnAfterLanding.title': 'Next turn',
  'tut.turnAfterLanding.body':
    "End the turn and roll: an 11 pays your colony's ore hex. Your landed infantry can act now.",
  'tut.forecast.title': 'Look before you strike',
  'tut.forecast.body':
    'Select your infantry, press Attack (or A) and click the red outpost. Before anything happens you see a forecast: both strengths, terrain and building bonuses and your chance to win.',
  'tut.attack.title': 'Attack!',
  'tut.attack.body':
    'Confirm with Attack now. Attack strength plus a die beats defence plus a die; a tie goes to the defender. If you win against a building, your troops take it over.',
  'tut.turnAfterConquest.title': 'Victory!',
  'tut.turnAfterConquest.body':
    "The outpost is yours, and you gained a victory point. Fighting uses up a stack's movement, so end the turn and roll again before the troops act once more.",
  'tut.pillage.title': 'Pillage a road',
  'tut.pillage.body':
    "Your stack stands where enemy roads start. Select it and press Pillage road: roll a die, add your stack's supply and reach {threshold} to take the road over. A failure costs a unit.",
  'tut.siege.title': 'Castles and siege engines',
  'tut.siege.body':
    'A fortress city has defence {defense}. Winning against it only kills defenders: it can be conquered only by an army with a siege engine, which hits buildings {mult} times as hard. Siege engines are built in cities.',
  'tut.naval.title': 'Ships fight too',
  'tut.naval.body':
    'Frigates and galleons battle other ships at sea (no terrain bonus) and can shell a coastal garrison. A warship next to an enemy port blockades it: no new ships, no harbour trade.',
  'tut.win.title': 'Winning',
  'tut.win.body':
    'Reach {vp} VP and end your turn to win. That is everything you need. Finish the tutorial to see the recap.',
} as const;

export type TutKey = keyof typeof en;

const de: Record<TutKey, string> = {
  'tut.first.title': 'Neu hier?',
  'tut.first.body':
    'Lerne das Spiel in etwa 5 Minuten. Ein kurzes Mitmach-Tutorial erklärt dir alle Regeln. Es läuft nur auf deinem Gerät: Du brauchst weder einen Raum noch andere Spieler.',
  'tut.first.start': 'Tutorial starten',
  'tut.first.later': 'Vielleicht später',
  'tut.first.never': 'Nicht mehr fragen',
  'tut.menu.button': 'Tutorial',
  'tut.menu.hint': 'Lerne das Spiel in etwa 5 Minuten',
  'tut.help.title': 'Hilfe',
  'tut.help.start': 'Interaktives Tutorial',
  'tut.help.startHint':
    'Übe auf einem kleinen Offline-Spielfeld. Dein laufendes Spiel bleibt unberührt.',
  'tut.help.rules': 'Regel-Spickzettel',
  'tut.help.restart': 'Tutorial neu starten',
  'tut.name.me': 'Du',
  'tut.name.bot': 'Bot',

  'tut.ui.coach': 'Tutorial-Coach',
  'tut.ui.progress': 'Schritt {n} von {total}',
  'tut.ui.next': 'Weiter',
  'tut.ui.back': 'Zurück',
  'tut.ui.skip': 'Schritt überspringen',
  'tut.ui.exit': 'Tutorial beenden',
  'tut.ui.try': 'Du bist dran: probier es aus',
  'tut.ui.wait': 'Der Bot spielt gerade. Einen Moment ...',
  'tut.ui.hide': 'Ausblenden',
  'tut.ui.show': 'Coach anzeigen',
  'tut.ui.keys': 'Tasten: Pfeil rechts = weiter, Pfeil links = zurück, Esc = verlassen.',
  'tut.ui.exitTitle': 'Tutorial verlassen?',
  'tut.ui.exitBody': 'Du kannst es jederzeit über das Menü oder den Hilfe-Knopf neu starten.',
  'tut.ui.exitConfirm': 'Verlassen',
  'tut.ui.exitCancel': 'Weiterlernen',
  'tut.ui.stepDone': 'Geschafft! Als Nächstes: {title}',

  'tut.reason.explain':
    'Jetzt nicht: Klicke zuerst im Tutorial-Kasten auf Weiter. Dieser Schritt wird nur erklärt.',
  'tut.reason.notNow':
    'Jetzt nicht: Bitte erledige zuerst das Markierte. (Mit Schritt überspringen im Tutorial-Kasten geht es weiter.)',
  'tut.reason.bankRatio':
    'In dieser Lektion tauschst du genau {n} Karten einer Sorte mit der Bank.',
  'tut.reason.count': 'In dieser Lektion wirbst du genau {n} auf einmal an (mit dem Knopf +).',

  'tut.done.title': 'Tutorial geschafft!',
  'tut.done.intro': 'Du hast jeden Teil des Spiels gesehen. Kurz zusammengefasst:',
  'tut.done.r1': 'Sammle Siegpunkte mit Siedlungen, Städten, Burgen und Boni.',
  'tut.done.r2': 'Würfel bringen Rohstoffe: Baue, handle und wirb damit an.',
  'tut.done.r3': 'Eine 7 versetzt den Räuber und kostet große Hände die Hälfte der Karten.',
  'tut.done.r4': 'Häfen bringen Schiffe; Transporter tragen Truppen zu neuen Inseln.',
  'tut.done.r5': 'Nebel verbirgt, was du nicht siehst: Erkunde, bevor du zuschlägst.',
  'tut.done.r6': 'Prüfe die Vorhersage und bring Belagerungsmaschinen für Burgen mit.',
  'tut.done.lobby': 'Lobby erstellen',
  'tut.done.menu': 'Zurück zum Menü',
  'tut.done.game': 'Zurück zu meinem Spiel',

  'tut.goal.title': 'Das Ziel',
  'tut.goal.body':
    'Erreiche als Erste/r {vp} Siegpunkte (SP). Deine Punkte siehst du hier oben. Siedlungen, Städte, Burgen und zwei große Boni zählen dazu.',
  'tut.board.title': 'Das Spielfeld',
  'tut.board.body':
    'Sechsecke sind Land (Wald, Hügel, Weide, Acker, Berge, Wüste) oder Meer. Ein Zahlenplättchen sagt, bei welchem Wurf das Feld auszahlt; 6 und 8 kommen am häufigsten. Mit Ziehen verschiebst du die Karte, mit dem Mausrad zoomst du.',

  'tut.setupBeacon.title': 'Setze deine erste Siedlung',
  'tut.setupBeacon.body':
    'Klicke auf den leuchtenden Platz an der Küste und bestätige dann im Kasten Aktionen. Deine erste Siedlung muss das Meer berühren. Sie wird dein Leuchtfeuer, das alle Spieler das ganze Spiel über sehen.',
  'tut.setupBeaconRoad.title': 'Füge eine Straße hinzu',
  'tut.setupBeaconRoad.body':
    'Zu jeder Siedlung gehört eine Straße. Klicke auf die leuchtende Kante daneben und bestätige.',
  'tut.setupSecond.title': 'Deine zweite Siedlung',
  'tut.setupSecond.body':
    'Der Bot hat seinen Start gesetzt, während du gelesen hast. Setze nun deine zweite Siedlung auf den leuchtenden Platz (klicken, dann bestätigen). Sie bleibt vor anderen verborgen und bringt dir eine Karte für jedes Landfeld ringsum.',
  'tut.setupSecondRoad.title': 'Noch eine Straße',
  'tut.setupSecondRoad.body':
    'Setze ihre Straße auf die leuchtende Kante (klicken, dann bestätigen). Danach bekommst du dein Startpaket: ein paar Karten, einen Späher und ein Späherschiff.',

  'tut.fog.title': 'Nebel des Krieges',
  'tut.fog.body':
    'Du siehst nur, was deine Gebäude, Einheiten und Schiffe sehen. Helle Felder siehst du gerade jetzt. Abgedunkelte Felder sind erkundet: Du erinnerst dich ans Land, aber nicht daran, was dort steht. Blasse Geister zeigen, was du zuletzt gesehen hast, das kann veraltet sein. Schwarz ist unerkundet. Das Leuchtfeuer des Bots ist öffentlich, du weißt also immer, wo er angefangen hat.',

  'tut.roll.title': 'Würfle',
  'tut.roll.body':
    'Jeder Zug beginnt mit einem Wurf. Klicke auf Würfeln (oder drücke R). Jedes Gebäude neben einem Feld mit der gewürfelten Zahl bekommt Karten: 1 für eine Siedlung, 2 für eine Stadt.',
  'tut.production.title': 'Ertrag',
  'tut.production.body':
    'Es kam eine 8, also hat das Lehmfeld neben deiner Siedlung 1 Lehm gebracht. Deine Karten siehst du unten. Ein Feld mit dem Räuber zahlt nichts aus.',

  'tut.road.title': 'Baue eine Straße',
  'tut.road.body':
    'Eine Straße kostet {cost} und muss an eigene Straßen oder Gebäude grenzen. Klicke auf die leuchtende Kante und wähle im kleinen Menü Straße. (Wir haben deine Hand aufgefüllt, damit du gleich bauen kannst.)',
  'tut.settlement.title': 'Baue eine Siedlung',
  'tut.settlement.body':
    'Eine Siedlung kostet {cost}. Sie braucht eine eigene Straße daneben und muss mindestens zwei Kanten von jeder anderen Siedlung entfernt sein: die Abstandsregel. Klicke auf den leuchtenden Platz und wähle im kleinen Menü Siedlung.',
  'tut.archetypes.title': 'Gebäude wachsen in vier Stufen',
  'tut.archetypes.body':
    'Siedlung, Dorf, Stadt, Hauptstadt (nur eine). Wird eine Siedlung zum Dorf, wählst du einen Archetyp für immer: Hafen (Schiffe, Hafenhandel), Festung (Verteidigung, Nachschub), Handel (Karten sicher vor dem Räuber, bessere Entwicklungskarten) oder Sammler (mehr Rohstoffe). Wähle ein Gebäude, um seine Leiter und Wirkung zu sehen.',
  'tut.city.title': 'Mach sie zum Hafendorf',
  'tut.city.body':
    'Klicke auf deine erste Siedlung, dann auf Ausbauen ({cost}) und wähle die Karte Hafen. Ein Dorf wählt einen Archetyp für immer: Hafen (Schiffe und Handel), Festung (Verteidigung), Handel (sichere Karten) oder Sammler (mehr Rohstoffe). Deine Küste passt zum Hafen.',

  'tut.hand.title': 'Deine Hand',
  'tut.hand.body':
    'Rohstoffe: Holz, Lehm, Wolle, Getreide und Erz. Behalte die Gesamtzahl im Blick: Wird eine 7 gewürfelt, verliert jeder mit mehr als {limit} Karten die Hälfte davon.',
  'tut.bank.title': 'Handle mit der Bank',
  'tut.bank.body':
    'Klicke auf Handeln, wähle Bank, lege mit + {ratio} Karten einer Sorte und 1 Karte einer anderen fest und klicke auf Mit der Bank tauschen. Wir haben dir 4 Wolle zum Tauschen dazugelegt.',
  'tut.tradeOffer.title': 'Biete einen Handel an',
  'tut.tradeOffer.body':
    'Öffne Handeln, wähle Allen Spielern, wähle, was du gibst und willst, und klicke auf Angebot an alle. Jeder darf es annehmen, auch außerhalb seines Zuges. Der Bot antwortet gleich.',
  'tut.endTurn.title': 'Beende deinen Zug',
  'tut.endTurn.body':
    'Wenn du fertig bist, klicke auf Zug beenden (oder drücke E). Der Bot spielt seinen Zug, dann bist du wieder dran.',

  'tut.seven.title': 'Eine 7 wird gewürfelt',
  'tut.seven.body':
    'Eine 7 zahlt niemandem etwas aus. Stattdessen verliert jeder mit mehr als {limit} Karten zufällig die Hälfte, und wer gewürfelt hat, versetzt den Räuber. Würfle: Dieser Wurf wird eine 7.',
  'tut.robber.title': 'Versetze den Räuber',
  'tut.robber.body':
    'Der Räuber blockiert das Feld, auf dem er steht. Klicke auf das leuchtende Feld neben den Siedlungen des Bots und bestätige: Du stiehlst dem Bot eine zufällige Karte.',

  'tut.port.title': 'Baue zur Stadt aus',
  'tut.port.body':
    'Wähle dein Dorf erneut und klicke auf Ausbauen ({cost}). Eine Stadt zahlt doppelt, sieht weiter, fasst mehr Truppen und behält ihren Archetyp. Später kann eine Stadt deine einzige Hauptstadt werden.',
  'tut.harbor.title': 'Hafenhandel',
  'tut.harbor.body':
    'Mit einem Hafen will die Bank nur {ratio} Karten für 1. Tausche noch einmal und spüre den Unterschied.',
  'tut.ship.title': 'Baue ein Schiff',
  'tut.ship.body':
    'Schiffe baust du nur in Hafenstädten. Wähle deine Hafenstadt, öffne Anwerben und baue einen Transporter ({cost}). Er trägt Truppen übers Meer. Neue Schiffe fahren ab dem nächsten Zug.',

  'tut.caps.title': 'Nachschub und Flottengrenze',
  'tut.caps.body':
    'Truppen kosten Nachschub. Eine Siedlung trägt {settlement}, eine Stadt {city}, und deine Einheiten dürfen nie mehr brauchen. Jeder Hafen fasst außerdem höchstens {fleet} Schiffe. Klicke auf deine Stadt: Zwei Anzeigen zeigen beide Grenzen.',
  'tut.recruit.title': 'Wirb Infanterie an',
  'tut.recruit.body':
    'Soldaten wirbst du in Siedlungen und Städten an. Wähle deine neue Siedlung, stelle mit dem Knopf + die Anzahl auf 3 und wirb Infanterie an ({cost} pro Stück). Rekruten können ab deinem nächsten Zug handeln.',
  'tut.scout.title': 'Wirb einen Späher an',
  'tut.scout.body':
    'Späher sind billig, schnell und sehen weit. Wähle deine andere Siedlung (die verborgene) und wirb dort einen an ({cost}).',
  'tut.army.title': 'Größte Armee und Herr der Meere',
  'tut.army.body':
    'Landeinheiten mit mindestens {supply} Nachschub geben dir die Größte Armee: +{vp} SP, solange niemand mehr hat. Herr der Meere funktioniert genauso mit Kriegsschiffen (Fregatte 1, Galeone 2) und braucht {value} oder mehr. Schau auf die Punktetafel: Deine Punkte sind gerade gewachsen.',

  'tut.nextTurn.title': 'Ein neuer Zug',
  'tut.nextTurn.body':
    'Klicke auf Zug beenden und würfle für deinen nächsten Zug. Deine Rekruten und dein Transporter sind jetzt bereit.',
  'tut.explore.title': 'Erkunde mit dem Späherschiff',
  'tut.explore.body':
    'Klicke auf dein Späherschiff, dann auf den markierten Platz. Ein Schiff bewegt sich pro Zug bis zu seinen Bewegungspunkten (BP), jeder Schritt kostet einen. Was es unterwegs sieht, bleibt erkundet.',
  'tut.move.title': 'Bewege einen Trupp',
  'tut.move.body':
    'Klicke auf deine Infanterie, dann auf den markierten Platz. Gehen kostet 1 BP pro Schritt, auf eigenen Straßen nur die Hälfte: Dieser Weg kostet nur 1 von 2 BP.',
  'tut.load.title': 'Gehe an Bord',
  'tut.load.body':
    'Truppen neben deinem Transporter können an Bord gehen. Wähle die Infanterie und klicke auf Transporter besteigen. Das verbraucht ihre restliche Bewegung.',
  'tut.sail.title': 'Setze die Segel',
  'tut.sail.body':
    'Wähle den Transporter und klicke auf den markierten Platz an der Insel im Süden. Die gepunktete Linie zeigt den Weg und die BP, die dir bleiben.',
  'tut.unload.title': 'Setze die Truppen an Land',
  'tut.unload.body':
    'Wähle den Transporter und klicke auf den markierten Landeplatz (oder klicke zuerst auf Ladung ausladen). Gelandete Truppen können ab dem nächsten Zug handeln. Das rote Gebäude in der Nähe gehört dem Bot.',
  'tut.colonize.title': 'Gründe eine Kolonie',
  'tut.colonize.body':
    'Ein Transporter an einem freien Küstenplatz kann dort gleich eine Siedlung gründen ({cost}). Wähle ihn und klicke auf Hier Kolonie gründen. Eine Kolonie zahlt ihre Felder aus wie jede Siedlung.',

  'tut.turnAfterLanding.title': 'Nächster Zug',
  'tut.turnAfterLanding.body':
    'Beende den Zug und würfle: Eine 11 zahlt das Erzfeld deiner Kolonie aus. Deine gelandete Infanterie kann jetzt handeln.',
  'tut.forecast.title': 'Erst schauen, dann zuschlagen',
  'tut.forecast.body':
    'Wähle deine Infanterie, klicke auf Angreifen (oder A) und dann auf den roten Außenposten. Vorher siehst du eine Vorhersage: beide Stärken, Gelände- und Gebäudeboni und deine Siegchance.',
  'tut.attack.title': 'Angriff!',
  'tut.attack.body':
    'Bestätige mit Jetzt angreifen. Angriffskraft plus Würfel schlägt Verteidigung plus Würfel; bei Gleichstand gewinnt der Verteidiger. Gewinnst du gegen ein Gebäude, übernehmen deine Truppen es.',
  'tut.turnAfterConquest.title': 'Sieg!',
  'tut.turnAfterConquest.body':
    'Der Außenposten gehört dir, und du hast einen Siegpunkt gewonnen. Kämpfen verbraucht die Bewegung eines Trupps: Beende den Zug und würfle erneut, bevor die Truppen wieder handeln.',
  'tut.pillage.title': 'Plündere eine Straße',
  'tut.pillage.body':
    'Dein Trupp steht dort, wo feindliche Straßen beginnen. Wähle ihn und klicke auf Straße plündern: Würfle, addiere den Nachschub deines Trupps und erreiche {threshold}, um die Straße zu übernehmen. Bei einem Fehlschlag verlierst du eine Einheit.',
  'tut.siege.title': 'Burgen und Belagerungsmaschinen',
  'tut.siege.body':
    'Eine Burg hat Verteidigung {defense}. Ein Sieg gegen sie tötet nur Verteidiger: Erobern kann sie nur eine Armee mit Belagerungsmaschine, die Gebäude {mult}-mal so hart trifft. Belagerungsmaschinen baust du in Städten.',
  'tut.naval.title': 'Auch Schiffe kämpfen',
  'tut.naval.body':
    'Fregatten und Galeonen kämpfen auf See gegen andere Schiffe (ohne Geländebonus) und können eine Küstenbesatzung beschießen. Ein Kriegsschiff neben einem feindlichen Hafen blockiert ihn: keine neuen Schiffe, kein Hafenhandel.',
  'tut.win.title': 'Gewinnen',
  'tut.win.body':
    'Erreiche {vp} SP und beende deinen Zug, um zu gewinnen. Das ist alles, was du brauchst. Schließe das Tutorial ab, um die Zusammenfassung zu sehen.',
};

export function tt(key: string, params: Record<string, string | number> = {}): string {
  const table: Record<string, string> = getLang() === 'de' ? de : en;
  return fill(table[key] ?? key, params);
}

/** Both tables, for the coverage test. */
export const TUT_TABLES: Record<'en' | 'de', Record<TutKey, string>> = { en, de };
