// Top bar: whose turn it is, last dice roll, turn timer, own victory points.
import { useSession } from '../store/session';
import { activePlayerOf, isMyTurn, meOf } from './derive';
import { formatClock, useCountdown } from './hooks';
import { HelpButtons } from './Help';
import { LangSwitch } from './LangSwitch';
import { LeaveGame } from './LeaveGame';
import { Marker } from './Marker';
import { t } from './text';

const PIPS = ['', '⚀', '⚁', '⚂', '⚃', '⚄', '⚅'];

export function TopBar() {
  const view = useSession((s) => s.view);
  const left = useCountdown(view?.turn.timerEndsAt);
  if (!view) return <header className="topbar">{t('top.waiting')}</header>;

  const active = activePlayerOf(view);
  const me = meOf(view);
  const roll = view.turn.lastRoll;
  const timerOn = view.settings.turnSeconds > 0 && left !== null;

  let phase = t(`top.phase.${view.turn.phase}`);
  if (view.setup) {
    phase = view.setup.sub === 'settlement' ? t('top.setupSettlement') : t('top.setupRoad');
  }

  return (
    <header className="topbar">
      <div className="topbar-turn" data-testid="turn-owner">
        {active && <Marker colour={active.colour} name={active.name} />}
        <div>
          <strong>
            {isMyTurn(view) ? t('top.yourTurn') : t('top.turnOf', { name: active?.name ?? '?' })}
          </strong>
          <div className="muted small">{phase}</div>
        </div>
      </div>

      <div className="topbar-item" data-testid="dice">
        <span className="muted small">{t('top.dice')}</span>
        {roll ? (
          <strong>
            <span className="dice" aria-hidden>
              {PIPS[roll.dice[0]]} {PIPS[roll.dice[1]]}
            </span>{' '}
            {roll.total}
          </strong>
        ) : (
          <span className="muted">{t('top.notRolled')}</span>
        )}
      </div>

      <div
        className={`topbar-item ${timerOn && left <= 10 ? 'timer-low' : ''}`}
        data-testid="timer"
      >
        <span className="muted small">{t('top.timer')}</span>
        <strong>{timerOn ? formatClock(left) : t('top.noTimer')}</strong>
      </div>

      <div className="topbar-item" data-testid="my-vp">
        <span className="muted small">{t('top.vp')}</span>
        <strong>{t('top.vpOf', { vp: me?.vp ?? 0, target: view.settings.vpTarget })}</strong>
      </div>

      <div className="topbar-tools">
        <LangSwitch />
        <HelpButtons />
        <LeaveGame />
      </div>
    </header>
  );
}
