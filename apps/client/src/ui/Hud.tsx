// In-game overlays placeholder (top bar, scoreboard, action panel, hand, log, trade drawer).
// The UI agent replaces this and adds more components under ui/.
import { useSession } from '../store/session';

export function Hud() {
  const view = useSession((s) => s.view);
  return (
    <aside className="hud">
      <h2>Players</h2>
      <ul>
        {view?.players.map((p) => (
          <li key={p.id} style={{ color: p.colour }}>
            {p.name} ({p.vp} VP)
          </li>
        ))}
      </ul>
    </aside>
  );
}
