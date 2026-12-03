// Unit icon for the HTML panels: the same silhouettes as on the board (board/unitArt.ts) on a
// plate in the owner's colour, so a unit looks the same everywhere.
import type { UnitType } from '@catan/shared';
import { unitIconMarkup } from '../board/unitArt';

const SHIPS: readonly UnitType[] = ['scoutShip', 'tradeShip', 'transport', 'frigate', 'galleon'];

// The colour comes from the network: only plain hex colours may reach innerHTML (XSS guard).
const safeColour = (c: string): string => (/^#[0-9a-fA-F]{3,8}$/.test(c) ? c : '#888888');

export function UnitIcon({ type, colour = '#4b6584' }: { type: UnitType; colour?: string }) {
  return (
    <span
      className="unit-icon"
      // static markup built from our own constants, no user input
      dangerouslySetInnerHTML={{
        __html: unitIconMarkup(type, safeColour(colour), SHIPS.includes(type)),
      }}
    />
  );
}
