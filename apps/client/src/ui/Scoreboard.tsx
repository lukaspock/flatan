// Left scoreboard: every player with colour + shape, public VP, hand SIZE (never contents),
// and connection / idle badges.
import { useSession } from '../store/session';
import { Marker } from './Marker';
import { dt } from './devText';
import { t } from './text';

export function Scoreboard() {
  const view = useSession((s) => s.view);
  if (!view) return null;
  return (
    <section className="panel scoreboard" aria-label={t('score.title')}>
      <h2>{t('score.title')}</h2>
      <ul>
        {view.players.map((p) => {
          const active = p.id === view.turn.activePlayer;
          return (
            <li
              key={p.id}
              className={`score-row ${active ? 'active' : ''} ${p.connected && !p.eliminated ? '' : 'offline'}`}
              aria-current={active ? 'true' : undefined}
            >
              <Marker colour={p.colour} name={p.name} />
              <span className="score-name">
                {p.name}
                {p.id === view.me && <span className="tag">{t('ui.you')}</span>}
                {view.winner === p.id && <span className="tag tag-win">{t('score.winner')}</span>}
                {active && !view.winner && (
                  <span className="tag tag-active">{t('score.active')}</span>
                )}
                {!p.connected && <span className="tag">{t('score.offline')}</span>}
                {p.idle && <span className="tag tag-warn">{t('score.idle')}</span>}
                {p.eliminated && <span className="tag">{t('score.out')}</span>}
              </span>
              <span className="score-stats">
                <strong>{t('score.vp', { vp: p.vp })}</strong>
                <span className="muted small">{t('score.cards', { n: p.cardCount })}</span>
                {(p.devCardCount ?? 0) > 0 && (
                  <span className="muted small">{dt('dev.count', { n: p.devCardCount })}</span>
                )}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
