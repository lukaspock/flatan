// Player badge: the player's colour with the capitalised first letter of their name.
export const initialOf = (name: string) => (Array.from(name.trim())[0] ?? '?').toUpperCase();

export function Marker({
  colour,
  name,
  size = 'md',
}: {
  colour: string;
  name: string;
  size?: 'sm' | 'md';
}) {
  return (
    <span className={`marker marker-${size}`} style={{ background: colour }} aria-hidden>
      {initialOf(name)}
    </span>
  );
}
