// Selected-stack panel: what is in the stack, movement points, cargo and supply, then everything
// the player can do with it (move / attack with a combat forecast, split, pillage, load, unload,
// colonize, trade routes). Selecting an enemy stack only shows what the view tells us about it.
import {
  LAND_UNITS,
  balance,
  hexesOfVertex,
  type PlayerView,
  type UnitCounts,
  type UnitType,
  type VertexId,
  type ViewStack,
} from '@catan/shared';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useGame } from '../store/game';
import { useSession } from '../store/session';
import { playerById, unitName } from './derive';
import { forecastCombat, type Forecast } from './forecast';
import {
  formatMp,
  isEmptySplit,
  ownPorts,
  planStack,
  splittableUnits,
  supplyOf,
  unitTotal,
  type StackPlan,
} from './moves';
import { pillageOdds } from './pillage';
import { t } from './text';
import { UnitIcon } from './UnitIcon';
import { translateServerText as tr } from '../i18n.serverText';

const entries = (units: UnitCounts | undefined) =>
  (Object.entries(units ?? {}) as Array<[UnitType, number]>).filter(([, n]) => n > 0);

function UnitList({ units, colour }: { units: UnitCounts | undefined; colour: string }) {
  return (
    <ul className="unit-list">
      {entries(units).map(([type, n]) => (
        <li key={type}>
          <UnitIcon type={type} colour={colour} />
          <span>{unitName(type)}</span>
          <strong>×{n}</strong>
        </li>
      ))}
    </ul>
  );
}

/** Plain-language description of what stands at an attack target. */
export function describeTarget(view: PlayerView, vertex: VertexId): string {
  const stack = Object.values(view.stacks).find((s) => s.vertex === vertex && s.owner !== view.me);
  const structure = view.structures[vertex];
  const owner = playerById(view, stack?.owner ?? structure?.owner ?? '')?.name ?? '?';
  const parts: string[] = [];
  if (stack)
    parts.push(
      entries(stack.units)
        .map(([u, n]) => `${n} ${unitName(u)}`)
        .join(', '),
    );
  if (structure && structure.owner !== view.me) {
    parts.push(
      structure.castle
        ? t('stack.target.castle')
        : structure.kind === 'city'
          ? t('stack.target.city')
          : t('stack.target.settlement'),
    );
  }
  return t('stack.target.of', { name: owner, what: parts.join(' + ') });
}

export function ForecastCard({ forecast }: { forecast: Forecast }) {
  if (!forecast.known) {
    return (
      <div className="forecast forecast-unknown" data-testid="forecast">
        <strong>{t('forecast.title')}</strong>
        <p className="hint">
          {forecast.reason === 'hidden' ? t('forecast.hidden') : t('forecast.empty')}
        </p>
      </div>
    );
  }
  const pct = Math.round(forecast.winChance * 100);
  return (
    <div className={`forecast forecast-${forecast.verdict}`} data-testid="forecast">
      <div className="forecast-head">
        <strong>{t(`forecast.${forecast.verdict}`)}</strong>
        <span>{t('forecast.chance', { pct })}</span>
      </div>
      <div className="forecast-bar" aria-hidden>
        <span style={{ width: `${pct}%` }} />
      </div>
      <p className="small">
        {t('forecast.powers', { a: forecast.attackPower, d: forecast.defensePower })}
      </p>
      <ul className="forecast-notes small">
        {forecast.notes.map((n) => (
          <li key={n.kind}>
            {n.kind === 'terrain' && t('forecast.note.terrain', { n: n.bonus })}
            {n.kind === 'structure' &&
              t(n.castle ? 'forecast.note.castle' : 'forecast.note.structure', { n: n.defense })}
            {n.kind === 'amphibious' && t('forecast.note.amphibious')}
            {n.kind === 'siege' && t('forecast.note.siege')}
          </li>
        ))}
        {forecast.bombard && <li>{t('forecast.note.bombard')}</li>}
        {forecast.castleHolds && <li>{t('forecast.note.castleHolds')}</li>}
        {forecast.capturesStructure && <li>{t('forecast.note.captures')}</li>}
      </ul>
    </div>
  );
}

function SplitDialog({ stack }: { stack: ViewStack }) {
  const { mode, moveUnits, setMoveUnits } = useGame();
  const pool = splittableUnits(stack, mode);
  const types = entries(pool).map(([u]) => u);
  const chosen = moveUnits ?? pool;
  const step = (u: UnitType, d: number) => {
    const next = Math.max(0, Math.min(pool[u] ?? 0, (chosen[u] ?? 0) + d));
    setMoveUnits({ ...chosen, [u]: next });
  };
  const total = types.reduce((a, u) => a + (chosen[u] ?? 0), 0);
  return (
    <div className="split" role="group" aria-label={t('stack.split')}>
      <p className="hint">{t('stack.splitHint', { n: total, of: unitTotal(pool) })}</p>
      <ul className="stepper">
        {types.map((u) => (
          <li key={u}>
            <span>{unitName(u)}</span>
            <button aria-label={`${unitName(u)} -`} onClick={() => step(u, -1)}>
              -
            </button>
            <output>{chosen[u] ?? 0}</output>
            <button aria-label={`${unitName(u)} +`} onClick={() => step(u, 1)}>
              +
            </button>
          </li>
        ))}
      </ul>
      <button className="link" onClick={() => setMoveUnits(null)}>
        {t('stack.splitAll')}
      </button>
    </div>
  );
}

function RoutePicker({ view, stack }: { view: PlayerView; stack: ViewStack }) {
  const send = useGame((s) => s.send);
  const ports = ownPorts(view);
  const [a, setA] = useState(ports[0] ?? '');
  const [b, setB] = useState(ports[1] ?? '');
  const label = (v: VertexId, i: number) => {
    const land = hexesOfVertex(v).find((h) => {
      const terrain = view.explored[h]?.terrain;
      return terrain && terrain !== 'sea';
    });
    return t('stack.route.port', { n: i + 1, where: land ?? '?' });
  };
  const problem =
    ports.length < 2 ? t('stack.route.needTwo') : a === b ? t('stack.route.different') : undefined;
  const select = (value: string, set: (v: string) => void, name: string) => (
    <select aria-label={name} value={value} onChange={(e) => set(e.target.value)}>
      {ports.map((v, i) => (
        <option key={v} value={v}>
          {label(v, i)}
        </option>
      ))}
    </select>
  );
  return (
    <div className="route">
      <h3>{t('stack.route.title')}</h3>
      <div className="row">
        {select(a, setA, t('stack.route.from'))}
        <span aria-hidden>→</span>
        {select(b, setB, t('stack.route.to'))}
      </div>
      {problem && <p className="hint">{problem}</p>}
      <button
        disabled={!!problem}
        onClick={() => void send({ type: 'route:assign', shipId: stack.id, portA: a, portB: b })}
      >
        {t('stack.route.assign')}
      </button>
    </div>
  );
}

function OwnStackActions({
  view,
  plan,
  split,
  setSplit,
}: {
  view: PlayerView;
  plan: StackPlan;
  split: boolean;
  setSplit: (on: boolean) => void;
}) {
  const { mode, target, moveUnits, setMode, setMoveUnits, setTarget, send, inFlight } = useGame();
  const { stack } = plan;
  const forecast = useMemo(
    () => (target ? forecastCombat(view, stack, target) : null),
    [view, stack, target],
  );
  const attackAction = target ? plan.attacks.get(target) : undefined;
  // bring the forecast into view when a target is picked (the side panel scrolls)
  const card = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (target) card.current?.scrollIntoView?.({ block: 'nearest' });
  }, [target]);
  const busy = inFlight > 0;
  const canMove = [...plan.moves.values()].some((m) => m.action.enabled);
  const hasTargets = plan.attacks.size > 0;
  const unloadable = plan.unloads.size > 0;
  const trade = (stack.units.tradeShip ?? 0) > 0;

  return (
    <>
      <div className="stack-modes">
        <button
          className={mode === 'move' ? 'is-active' : ''}
          aria-pressed={mode === 'move'}
          disabled={!canMove}
          title={canMove ? t('tip.move') : t('stack.noMoves')}
          onClick={() => setMode(mode === 'move' ? null : 'move')}
        >
          {t('stack.move')} <kbd>M</kbd>
        </button>
        <button
          className={mode === 'attack' ? 'is-active' : ''}
          aria-pressed={mode === 'attack'}
          disabled={!hasTargets}
          title={hasTargets ? t('tip.attack') : t('stack.noTargets')}
          onClick={() => setMode(mode === 'attack' ? null : 'attack')}
        >
          {t('stack.attack')} <kbd>A</kbd>
        </button>
        {unitTotal(stack.units) > 1 || unloadable ? (
          <button
            className={split ? 'is-active' : ''}
            aria-pressed={split}
            onClick={() => {
              setSplit(!split);
              if (split) setMoveUnits(null);
            }}
          >
            {t('stack.split')}
          </button>
        ) : null}
      </div>
      {split && <SplitDialog stack={stack} />}
      {isEmptySplit(stack, moveUnits) && <p className="hint warn">{t('stack.splitEmpty')}</p>}

      {mode === 'move' && <p className="hint">{t('stack.hintMove')}</p>}
      {mode === 'attack' && !target && <p className="hint">{t('stack.hintAttack')}</p>}

      {target && (
        <div className="target-card" ref={card}>
          <strong>{t('stack.target.title')}</strong>
          <p>{describeTarget(view, target)}</p>
          {forecast && <ForecastCard forecast={forecast} />}
          <div className="row">
            <button
              className="danger"
              disabled={!attackAction?.enabled || busy}
              title={
                attackAction?.enabled ? undefined : attackAction?.reason && tr(attackAction.reason)
              }
              onClick={() => {
                if (!attackAction) return;
                setTarget(null);
                void send(attackAction.command);
              }}
            >
              {t('stack.attackNow')} <kbd>A</kbd>
            </button>
            <button onClick={() => setTarget(null)}>{t('ui.cancel')}</button>
          </div>
        </div>
      )}

      {!target && hasTargets && (
        <p className="hint">{t('stack.targetsHint', { n: plan.attacks.size })}</p>
      )}

      <div className="context-actions">
        {unloadable && (
          <button
            className={mode === 'unload' ? 'is-active' : ''}
            onClick={() => setMode(mode === 'unload' ? null : 'unload')}
          >
            {t('stack.unload')}
          </button>
        )}
        {mode === 'unload' && <p className="hint">{t('stack.hintUnload')}</p>}
        {plan.loads.map((a) => (
          <button
            key={a.command.type === 'load' ? a.command.shipId : a.label}
            disabled={!a.enabled || busy}
            title={a.enabled ? undefined : a.reason && tr(a.reason)}
            onClick={() => void send(a.command)}
          >
            {tr(a.label)}
          </button>
        ))}
        {plan.colonize && (
          <button
            disabled={!plan.colonize.enabled || busy}
            title={
              plan.colonize.enabled ? undefined : plan.colonize.reason && tr(plan.colonize.reason)
            }
            onClick={() => plan.colonize && void send(plan.colonize.command)}
          >
            {tr(plan.colonize.label)}
          </button>
        )}
      </div>
      {plan.pillages.size > 0 && <PillageCard view={view} plan={plan} />}
      {trade && <RoutePicker view={view} stack={stack} />}
    </>
  );
}

/** Explains pillaging (odds, reward, risk) and lists every enemy road next to the stack. */
function PillageCard({ view, plan }: { view: PlayerView; plan: StackPlan }) {
  const { send, inFlight } = useGame();
  const { stack } = plan;
  const supply = supplyOf(stack.units) + supplyOf(stack.cargo);
  const threshold = balance.combat.pillageThreshold;
  const odds = pillageOdds(supply, threshold);
  const pct = Math.round(odds.chance * 100);
  const verdict =
    odds.chance >= 0.67 ? 'likely-win' : odds.chance >= 0.34 ? 'close' : 'likely-loss';
  return (
    <div className="target-card pillage-card" data-testid="pillage-card">
      <strong>{t('pillage.title')}</strong>
      <p>{t('pillage.intro', { supply, threshold })}</p>
      <div className={`forecast forecast-${verdict}`}>
        <div className="forecast-head">
          <strong>
            {odds.chance >= 1
              ? t('pillage.sure')
              : odds.chance <= 0
                ? t('pillage.never')
                : t('pillage.need', { n: odds.needed })}
          </strong>
          <span>{t('pillage.chance', { pct })}</span>
        </div>
        <div className="forecast-bar" aria-hidden>
          <span style={{ width: `${pct}%` }} />
        </div>
        <ul className="forecast-notes small">
          <li>{t('pillage.win')}</li>
          <li>{t('pillage.lose')}</li>
          <li>{t('pillage.cost')}</li>
        </ul>
      </div>
      <p className="hint">{t('pillage.hint')}</p>
      <div className="row">
        {[...plan.pillages.entries()].map(([edge, a]) => (
          <button
            key={edge}
            className="danger"
            disabled={!a.enabled || inFlight > 0}
            title={a.enabled ? undefined : a.reason && tr(a.reason)}
            onClick={() => void send(a.command)}
          >
            {t('pillage.road', {
              name: playerById(view, view.roads[edge]?.owner ?? '')?.name ?? '?',
            })}
          </button>
        ))}
      </div>
    </div>
  );
}

export function StackPanel() {
  const view = useSession((s) => s.view);
  const selection = useGame((s) => s.selection);
  const [split, setSplit] = useState(false);
  const stack = view && selection?.kind === 'stack' ? view.stacks[selection.id] : undefined;
  const plan = useMemo(() => (view && stack ? planStack(view, stack.id) : null), [view, stack]);
  if (!view || !stack) return null;

  const owner = playerById(view, stack.owner);
  const mine = stack.owner === view.me;
  const colour = owner?.colour ?? '#888';
  const cargo = unitTotal(stack.cargo);
  const supply = supplyOf(stack.units) + supplyOf(stack.cargo);
  const landUnits = entries(stack.units).filter(([u]) =>
    (LAND_UNITS as readonly UnitType[]).includes(u),
  );

  return (
    <div className="stack-panel" data-testid="stack-panel">
      <h3>{mine ? t('stack.yours') : t('stack.of', { name: owner?.name ?? '?' })}</h3>
      <UnitList units={stack.units} colour={colour} />
      <dl className="stack-facts">
        {mine && (
          <>
            <dt>{t('stack.mp')}</dt>
            <dd data-testid="stack-mp">{formatMp(stack.mpLeft ?? 0)}</dd>
          </>
        )}
        {(landUnits.length > 0 || supply > 0) && (
          <>
            <dt>{t('stack.supply')}</dt>
            <dd>{supply}</dd>
          </>
        )}
        {mine && (
          <>
            <dt>{t('stack.vision')}</dt>
            <dd>{Math.max(...entries(stack.units).map(([u]) => balance.units[u].vision), 0)}</dd>
          </>
        )}
      </dl>
      {cargo > 0 && (
        <>
          <h3>{t('stack.cargo')}</h3>
          <UnitList units={stack.cargo} colour={colour} />
        </>
      )}
      {!mine && <p className="hint">{t('stack.enemyHint')}</p>}
      {mine && plan && (
        <OwnStackActions view={view} plan={plan} split={split} setSplit={setSplit} />
      )}
    </div>
  );
}
