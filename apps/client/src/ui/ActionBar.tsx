// Right-hand context action bar: Roll / End turn, then only the actions that make sense for the
// current selection, the build menus and the trade button.
import type { LegalAction } from '@catan/shared';
import { useGame, pendingWhat } from '../store/game';
import { useSession } from '../store/session';
import { BuildMenu } from './BuildMenu';
import { InfoTip } from './InfoTip';
import {
  actionsFor,
  activePlayerOf,
  bankRatioFor,
  canEndTurn,
  canRoll,
  isMySetupStep,
  isMyTurn,
  isRobberPhase,
} from './derive';
import { RobberPicker } from './RobberPicker';
import { StackPanel } from './StackPanel';
import { StructurePanel } from './StructurePanel';
import { t } from './text';
import { translateServerText as tr } from '../i18n.serverText';

function ActionButton({ action, busy }: { action: LegalAction; busy: boolean }) {
  const send = useGame((s) => s.send);
  return (
    <button
      disabled={!action.enabled || busy}
      title={action.enabled ? undefined : action.reason && tr(action.reason)}
      onClick={() => void send(action.command)}
    >
      {tr(action.label)}
    </button>
  );
}

/** Why Roll / End turn is greyed out right now, in plain words. */
function turnHint(view: NonNullable<ReturnType<typeof useSession.getState>['view']>): string {
  if (!isMyTurn(view)) return t('act.notYourTurn');
  if (view.turn.phase === 'roll') return t('act.rollFirst');
  return t('stack.cannotNow');
}

export function ActionBar() {
  const view = useSession((s) => s.view);
  const { selection, pending, inFlight, send, setPending, setDrawer, cancel } = useGame();
  if (!view) return null;

  const mine = isMyTurn(view);
  const setupStep = isMySetupStep(view);
  const active = activePlayerOf(view);
  const rollable = canRoll(view);
  const endable = canEndTurn(view);
  const robber = isRobberPhase(view);
  const actions = robber ? [] : actionsFor(view, selection);
  const busy = inFlight > 0;
  const ownStructure =
    selection?.kind === 'vertex' && view.structures[selection.id]?.owner === view.me;

  let status: string | null = null;
  if (view.winner) status = null;
  else if (setupStep) status = t('act.setupHint');
  else if (!mine) status = t('act.waitingFor', { name: active?.name ?? '?' });
  else if (view.turn.phase === 'roll') status = t('act.rollFirst');

  return (
    <section className="panel actionbar" aria-label={t('act.title')}>
      <header className="panel-head">
        <h2>{t('act.title')}</h2>
        <InfoTip text={t('tip.actions')} />
      </header>

      <div className="turn-buttons">
        <button
          className="primary"
          disabled={!rollable || busy}
          title={rollable ? t('tip.roll') : turnHint(view)}
          onClick={() => void send({ type: 'turn:roll' })}
        >
          {t('act.roll')} <kbd>R</kbd>
        </button>
        <button
          disabled={!endable || busy}
          title={endable ? t('tip.end') : turnHint(view)}
          onClick={() => void send({ type: 'turn:end' })}
        >
          {t('act.end')} <kbd>E</kbd>
        </button>
      </div>

      {status && (
        <p className="status" role="status">
          {status}
        </p>
      )}

      {pending && (
        <div className="placing" role="status">
          <span>{t('act.placing', { what: t(pendingWhat(pending)) })}</span>
          <button onClick={() => setPending(null)}>{t('act.cancel')}</button>
        </div>
      )}

      {robber ? (
        <RobberPicker />
      ) : (
        <div className="context">
          {selection ? (
            <>
              <div className="context-head">
                <strong>{t(`act.selected.${selection.kind}`)}</strong>
                <button className="link" onClick={cancel}>
                  {t('act.cancel')}
                </button>
              </div>
              {selection.kind === 'stack' ? (
                <StackPanel key={selection.id} />
              ) : ownStructure && !setupStep ? (
                <StructurePanel vertex={selection.id} />
              ) : actions.length === 0 ? (
                <p className="hint">{t('act.noActions')}</p>
              ) : (
                <div className="context-actions">
                  {actions.map((a, i) => (
                    <ActionButton key={`${a.command.type}-${i}`} action={a} busy={busy} />
                  ))}
                </div>
              )}
            </>
          ) : (
            !setupStep && (
              <div className="empty-ctx">
                <span>{t('act.noSelection')}</span>
                <InfoTip text={t('act.nothingSelected')} />
              </div>
            )
          )}
        </div>
      )}

      {!setupStep && !robber && selection?.kind !== 'stack' && <BuildMenu />}

      {!setupStep && !view.winner && (
        <button
          className="trade-open"
          title={t('tip.trade', { ratio: bankRatioFor(view) })}
          onClick={() => setDrawer('trade')}
        >
          {t('act.trade')}
        </button>
      )}
    </section>
  );
}
