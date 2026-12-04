// Game-over overlay with final standings.
import { leaveRoom } from '../net/socket';
import { useSession } from '../store/session';
import { Marker } from './Marker';
import { t } from './text';
import { Backdrop } from './Backdrop';

export function GameOver() {
  const view = useSession((s) => s.view);
  if (!view?.winner) return null;
  const winner = view.players.find((p) => p.id === view.winner);
  const standings = [...view.players].sort(
    (a, b) => (a.id === view.winner ? -1 : 0) - (b.id === view.winner ? -1 : 0) || b.vp - a.vp,
  );
  return (
    <Backdrop>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="over-title">
        <h2 id="over-title">{t('over.title')}</h2>
        <p className="big">
          {winner?.id === view.me
            ? t('over.youWin')
            : t('over.winner', { name: winner?.name ?? '?' })}
        </p>
        <h3>{t('over.standings')}</h3>
        <ol className="standings">
          {standings.map((p, i) => (
            <li key={p.id} className={p.id === view.winner ? 'winner' : ''}>
              <span className="rank">{i + 1}</span>
              <Marker colour={p.colour} name={p.name} size="sm" />
              <span className="score-name">
                {p.name}
                {p.id === view.me && <span className="tag">{t('ui.you')}</span>}
              </span>
              <strong>{t('score.vp', { vp: p.vp })}</strong>
            </li>
          ))}
        </ol>
        <button className="primary" onClick={() => void leaveRoom()}>
          {t('over.leave')}
        </button>
      </div>
    </Backdrop>
  );
}
