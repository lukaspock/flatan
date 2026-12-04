// "Leave game" in the top bar: asks first, then resigns (the others play on) and returns to the
// start page. Not shown in the offline tutorial (it has its own "Exit tutorial").
import { useState } from 'react';
import { leaveRoom } from '../net/socket';
import { useGame } from '../store/game';
import { useSession } from '../store/session';
import { Dialog } from './Dialog';
import { t } from './text';

export function LeaveGame() {
  const view = useSession((s) => s.view);
  const offline = useSession((s) => s.offline);
  const send = useGame((s) => s.send);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!view || offline || view.winner) return null;

  const solo = view.players.length < 2;
  const leave = async () => {
    setBusy(true);
    // Alone in the game there is nobody to play on, so just go back to the start page.
    const ack = solo ? { ok: true } : await send({ type: 'game:resign' });
    setBusy(false);
    if (ack.ok) await leaveRoom();
    else setOpen(false);
  };

  return (
    <>
      <button
        type="button"
        className="leave-btn"
        title={t('leave.button')}
        aria-label={t('leave.button')}
        onClick={() => setOpen(true)}
      >
        <span aria-hidden>⎋</span> <span className="leave-label">{t('leave.button')}</span>
      </button>
      {open && (
        <Dialog titleId="leave-title" onClose={() => setOpen(false)}>
          <h2 id="leave-title">{t('leave.title')}</h2>
          <p>{solo ? t('leave.bodySolo') : t('leave.body')}</p>
          <div className="modal-actions">
            <button type="button" onClick={() => setOpen(false)}>
              {t('leave.stay')}
            </button>
            <button type="button" className="danger" disabled={busy} onClick={() => void leave()}>
              {t('leave.confirm')}
            </button>
          </div>
        </Dialog>
      )}
    </>
  );
}
