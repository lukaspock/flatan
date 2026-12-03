// Unit silhouettes as plain SVG markup: ONE source of truth for the PixiJS board (Graphics.svg)
// and the HTML panels (inline <svg>). Every glyph is drawn in a 24 x 24 box centred on 0,0,
// in ivory with a few dark ink details, so it reads on any player colour.
//
// Land units sit on a round plate, ships on a boat-shaped plate (see pieces.ts); the silhouette
// alone tells the ten types apart:
//   scout = compass star        infantry = shield        archer = bow and arrow
//   cavalry = horse head        siege = catapult
//   scoutShip = one sail        tradeShip = hull + coin  transport = hull + crates
//   frigate = two sails         galleon = three masts + stern castle
import type { UnitType } from '@catan/shared';

export const IVORY = '#fdf6e3';
export const INK = '#2b2118';
const GOLD = '#f6c445';
const CRATE = '#d2a05a';

const fill = (d: string, colour = IVORY) => `<path d="${d}" fill="${colour}"/>`;
const line = (d: string, width = 1.4, colour = IVORY) =>
  `<path d="${d}" fill="none" stroke="${colour}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>`;
const dot = (x: number, y: number, r: number, colour = INK) =>
  `<circle cx="${x}" cy="${y}" r="${r}" fill="${colour}"/>`;

/** A flat hull: wide at the deck, narrowing to the keel. */
const hull = (w: number, deck: number, keel: number) =>
  fill(`M${-w} ${deck} L${w} ${deck} L${w - 3.2} ${keel} L${-w + 3.2} ${keel} Z`);

export const UNIT_GLYPH: Record<UnitType, string> = {
  scout:
    fill('M0 -11 L2.5 -2.5 L11 0 L2.5 2.5 L0 11 L-2.5 2.5 L-11 0 L-2.5 -2.5 Z') +
    fill('M0 -5.5 L1.2 -1.2 L5.5 0 L1.2 1.2 L0 5.5 L-1.2 1.2 L-5.5 0 L-1.2 -1.2 Z', INK) +
    dot(0, 0, 1.4, IVORY),

  infantry:
    fill('M-7.5 -9 L7.5 -9 L7.5 0 C7.5 5.5 3.5 9 0 11 C-3.5 9 -7.5 5.5 -7.5 0 Z') +
    line('M0 -9 L0 10.2', 1.7, INK) +
    line('M-7.5 -2.8 L7.5 -2.8', 1.7, INK) +
    dot(0, -2.8, 2.1, INK) +
    dot(0, -2.8, 0.9, IVORY),

  archer:
    line('M-3 -10.5 C10 -6 10 6 -3 10.5', 2.1) +
    line('M-3 -10.5 L-3 10.5', 0.9) +
    line('M-10.5 0 L9 0', 1.5) +
    fill('M11.5 0 L6.8 -3.2 L6.8 3.2 Z') +
    line('M-10.5 0 L-12 -2.4 M-10.5 0 L-12 2.4 M-8.2 0 L-9.7 -2.4 M-8.2 0 L-9.7 2.4', 1.1),

  cavalry:
    // chess-knight style horse head, facing left, mane notches along the neck
    fill(
      'M-8 11 L-8 8.5 C-8 4.5 -4.5 3.2 -3.2 -0.5 C-5.5 0.3 -8.5 2.2 -10.8 5 C-11.4 1.8 -9.6 -3 -6.4 -6.2 L-5.4 -11 L-2.4 -8.4 C0.8 -9.6 4.8 -9 7.2 -5.6 C10.2 -1.2 10.6 5 9.4 8.5 L10 11 Z',
    ) +
    dot(-4.4, -4.6, 1.15) +
    line('M5.6 -6.6 C7.3 -3.6 7.6 0.6 6.6 4.2', 1.1, INK) +
    line('M2.4 -7.8 C4 -5 4.4 -1.4 3.6 1.8', 1.1, INK) +
    line('M-9.6 3.4 L-8 4.2', 1, INK),

  siege:
    // catapult: base beam, two wheels, A-frame and a throwing arm with a boulder
    fill('M-10 6.2 L10 6.2 L10 8.2 L-10 8.2 Z') +
    `<circle cx="-5.6" cy="8.6" r="3.1" fill="${IVORY}" stroke="${INK}" stroke-width="1"/>` +
    `<circle cx="5.6" cy="8.6" r="3.1" fill="${IVORY}" stroke="${INK}" stroke-width="1"/>` +
    dot(-5.6, 8.6, 0.9) +
    dot(5.6, 8.6, 0.9) +
    line('M-6 6 L0 -1.5 L6 6', 1.7) +
    line('M-8.2 3.2 L5.6 -8.6', 2.1) +
    fill('M-9.6 2 L-6.6 5.2 L-9 6.4 Z') +
    `<circle cx="7.4" cy="-9.6" r="2.7" fill="${IVORY}" stroke="${INK}" stroke-width="0.9"/>`,

  scoutShip:
    hull(7.5, 4.5, 8.6) +
    line('M0 4.5 L0 -10', 1.2) +
    fill('M1.4 -10 L1.4 2.8 L8.4 2.8 Z') +
    fill('M-1.2 -6 L-1.2 2.8 L-5.4 2.8 Z') +
    fill('M0 -10 L-4 -8.6 L0 -7.2 Z'),

  tradeShip:
    hull(8.5, 3.6, 8.6) +
    line('M0 3.6 L0 -4.2', 1.1) +
    `<circle cx="0" cy="-5.6" r="5.2" fill="${GOLD}" stroke="${IVORY}" stroke-width="1.3"/>` +
    line('M0 -8.4 L0 -2.8 M-1.7 -7 L1.7 -7 M-1.7 -4.2 L1.7 -4.2', 1, '#8a6414'),

  transport:
    hull(10, 3.2, 8.8) +
    `<rect x="-8" y="-5" width="7.4" height="8" rx="0.8" fill="${CRATE}" stroke="${IVORY}" stroke-width="1"/>` +
    `<rect x="0.8" y="-5" width="7.4" height="8" rx="0.8" fill="${CRATE}" stroke="${IVORY}" stroke-width="1"/>` +
    `<rect x="-4" y="-10.4" width="7.4" height="5.4" rx="0.8" fill="${CRATE}" stroke="${IVORY}" stroke-width="1"/>` +
    line('M-8 -1 L-0.6 -1 M0.8 -1 L8.2 -1', 0.8, INK),

  frigate:
    hull(8.8, 4, 8.8) +
    line('M-2.6 4 L-2.6 -10 M3.6 4 L3.6 -8', 1.1) +
    fill('M-2.6 -9 L-9 1.8 L-2.6 1.8 Z') +
    fill('M3.6 -7 L9.6 1.8 L3.6 1.8 Z') +
    dot(-4.8, 6.4, 0.85) +
    dot(-1.2, 6.4, 0.85) +
    dot(2.4, 6.4, 0.85) +
    dot(6, 6.4, 0.85),

  galleon:
    fill('M-10.5 3.6 L10.5 3.6 L8.2 9.2 L-8.2 9.2 Z') +
    fill('M5 3.6 L5 -1 L10.5 -1 L10.5 3.6 Z') +
    line('M-5.6 3.6 L-5.6 -10.6 M-0.6 3.6 L-0.6 -11.4 M7.2 -1 L7.2 -6.5', 1.1) +
    fill('M-5.6 -9.6 L-11 1.8 L-5.6 1.8 Z') +
    fill('M-0.6 -10.4 L-4.6 1.8 L4 1.8 Z') +
    fill('M7.2 -5.6 L10.2 -1.6 L7.2 -1.6 Z') +
    dot(-6.2, 6.4, 0.85) +
    dot(-2.2, 6.4, 0.85) +
    dot(1.8, 6.4, 0.85) +
    dot(5.8, 6.4, 0.85),
};

/** Glyphs that would poke out of the round plate are drawn a little smaller. */
export const GLYPH_SCALE: Partial<Record<UnitType, number>> = { cavalry: 0.8, siege: 0.82 };

/** Standalone SVG document for Pixi's Graphics.svg() (no viewBox: coordinates are used as is). */
export function glyphDocument(type: UnitType): string {
  return `<svg xmlns="http://www.w3.org/2000/svg">${UNIT_GLYPH[type]}</svg>`;
}

/** HTML markup for a unit icon on a coloured plate (round for land units, pill for ships). */
export function unitIconMarkup(type: UnitType, colour: string, ship: boolean): string {
  const plate = ship
    ? `<rect x="-13" y="-11.5" width="26" height="23" rx="9" fill="${colour}" stroke="#fff" stroke-width="1.6"/>`
    : `<circle r="12" fill="${colour}" stroke="#fff" stroke-width="1.6"/>`;
  return `<svg viewBox="-14 -14 28 28" width="28" height="28" aria-hidden="true">${plate}<g transform="scale(${GLYPH_SCALE[type] ?? 1})">${UNIT_GLYPH[type]}</g></svg>`;
}
