// Robber step: after a 7 the active player moves the robber to a land hex and may pick whom to
// steal from when several players have a building next to it.
import { useGame } from '../store/game';
import { useSession } from '../store/session';
import { RESOURCES, type Res } from '@catan/shared';
import { isRobberTarget, resName, victimsAtHex } from './derive';
import { Marker } from './Marker';
import { t } from './text';

export function RobberPicker() {
  const view = useSession((s) => s.view);
  const { selection, send, inFlight, select } = useGame();
  if (!view) return null;

  if (selection?.kind !== 'hex' || !isRobberTarget(view, selection.id)) {
    // Suggestions: hexes next to opponents who hold cards (best targets first).
    const suggestions = Object.entries(view.explored)
      .filter(([id]) => isRobberTarget(view, id))
      .map(([id, hex]) => ({ id, hex, victims: victimsAtHex(view, id) }))
      .filter((s) => s.victims.length > 0)
      .sort((a, b) => b.victims.length - a.victims.length)
      .slice(0, 6);
    return (
      <div className="robber-picker" data-testid="robber-picker">
        <h3>{t('robber.banner.title')}</h3>
        <p className="hint">{t('robber.hint')}</p>
        {suggestions.length > 0 && (
          <>
            <p className="muted small">{t('robber.suggest')}</p>
            {suggestions.map((s) => (
              <button
                key={s.id}
                className="victim"
                onClick={() => select({ kind: 'hex', id: s.id })}
              >
                <span>
                  {(RESOURCES as readonly string[]).includes(s.hex.terrain)
                    ? resName(s.hex.terrain as Res)
                    : s.hex.terrain}
                  {s.hex.number ? ` ${s.hex.number}` : ''}
                </span>
                <span className="muted small">{s.victims.map((p) => p.name).join(', ')}</span>
              </button>
            ))}
          </>
        )}
      </div>
    );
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
