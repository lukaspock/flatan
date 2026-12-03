// Colour plus shape, so players are told apart without relying on colour alone (Plan 12.3).
import { shapeFor } from './Lobby';

export function Marker({ colour, size = 'md' }: { colour: string; size?: 'sm' | 'md' }) {
  return (
    <span className={`marker marker-${size}`} style={{ background: colour }} aria-hidden>
      {shapeFor(colour)}
    </span>
  );
}
