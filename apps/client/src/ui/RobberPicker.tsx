// Robber step: after a 7 the active player moves the robber to a land hex and may pick whom to
// steal from when several players have a building next to it.
import { useGame } from '../store/game';
import { useSession } from '../store/session';
import { isRobberTarget, victimsAtHex } from './derive';
import { Marker } from './Marker';
import { t } from './text';

export function RobberPicker() {
  const view = useSession((s) => s.view);
  const { selection, send, inFlight } = useGame();
  if (!view) return null;

  if (selection?.kind !== 'hex' || !isRobberTarget(view, selection.id)) {
    return <p className="hint">{t('robber.hint')}</p>;
  }
  const hex = selection.id;
  const victims = victimsAtHex(view, hex);

  return (
    <div className="robber-picker">
      {victims.length === 0 ? (
        <>
          <p className="hint">{t('robber.nobody')}</p>
          <button
            className="primary"
            disabled={inFlight > 0}
            onClick={() => void send({ type: 'robber:move', hex })}
          >
            {t('act.moveHere')}
          </button>
        </>
      ) : (
        <>
          <h3>{t('robber.title')}</h3>
          <p className="hint">{t('robber.body')}</p>
          {victims.map((p) => (
            <button
              key={p.id}
              className="victim"
              disabled={inFlight > 0}
              onClick={() => void send({ type: 'robber:move', hex, victim: p.id })}
            >
              <Marker colour={p.colour} name={p.name} size="sm" />
              <span>{p.name}</span>
              <span className="muted small">{t('robber.victimCards', { n: p.cardCount })}</span>
            </button>
          ))}
        </>
      )}
    </div>
  );
}
