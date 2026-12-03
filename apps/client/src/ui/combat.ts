// Reading combat events out of the (already fog-filtered) log. The server writes the text; this
// file only decides which entries are fights and whether they went well for ME, so the log can
// highlight them and a toast can announce them.
import type { LogEntry, PlayerView } from '@catan/shared';

/** Log entry kinds written by the combat rules (rules/combat.ts, rules/units). */
const COMBAT_KINDS = new Set([
  'battle',
  'naval-battle',
  'castle-holds',
  'capture',
  'retreat',
  'destroyed',
  'pillage',
  'pillage-failed',
  'eliminated',
]);

/** Only the headline events get a toast; the rest still show up in the log. */
const TOAST_KINDS = new Set(['battle', 'naval-battle', 'capture', 'pillage', 'eliminated']);

export type CombatOutcome = 'won' | 'lost' | 'neutral';

export const isCombatEntry = (e: LogEntry): boolean => COMBAT_KINDS.has(e.kind);
export const isCombatToast = (e: LogEntry): boolean => TOAST_KINDS.has(e.kind);

/** Did this event go well for the viewer? Neutral when the viewer is only watching. */
export function combatOutcome(entry: LogEntry, view: PlayerView): CombatOutcome {
  const name = view.players.find((p) => p.id === view.me)?.name;
  const attackerWon = /attackers win|captured|took over/i.test(entry.text);
  const failed = entry.kind === 'pillage-failed' || entry.kind === 'destroyed';
  if (entry.actor === view.me) {
    if (entry.kind === 'destroyed' || entry.kind === 'retreat') return 'lost';
    return failed || !attackerWon ? 'lost' : 'won';
  }
  const mentionsMe =
    !!name && (entry.text.includes(`${name}'s`) || entry.text.startsWith(`${name} `));
  if (!mentionsMe) return 'neutral';
  if (entry.kind === 'retreat' || entry.kind === 'destroyed') return 'lost';
  if (entry.kind === 'eliminated') return 'lost';
  return attackerWon ? 'lost' : 'won';
}
