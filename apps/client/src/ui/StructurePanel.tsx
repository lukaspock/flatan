// Panel for one of my settlements / cities: upgrades (city, port city, castle) and the recruit
// menu. Entries that cannot be used show WHY in plain language instead of just being greyed out.
import { balance, type Bag, type PlayerView, type UnitType, type VertexId } from '@catan/shared';
import { useState } from 'react';
import { useGame } from '../store/game';
import { useSession } from '../store/session';
import { describeBag, unitName } from './derive';
import {
  fleetMeter,
  recruitRows,
  supplyMeter,
  upgradeRows,
  type Meter,
  type UpgradeKind,
} from './structures';
import { HoverTip } from './HoverTip';
import { InfoTip } from './InfoTip';
import { t } from './text';
import { UnitIcon } from './UnitIcon';

const UPGRADE_COMMAND = {
  city: 'upgrade:city',
  port: 'upgrade:port',
  castle: 'upgrade:castle',
} as const satisfies Record<UpgradeKind, string>;

function MeterBar({ label, meter, hint }: { label: string; meter: Meter; hint: string }) {
  const full = meter.cap > 0 && meter.used >= meter.cap;
  const pct = meter.cap === 0 ? 100 : Math.min(100, (meter.used / meter.cap) * 100);
  return (
    <div className={`meter ${full ? 'meter-full' : ''}`} title={hint}>
      <div className="meter-head">
        <span>{label}</span>
        <strong>
          {meter.used} / {meter.cap}
        </strong>
      </div>
      <div className="meter-track" aria-hidden>
        <span style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

const tipFor = (cost: Bag, text: string) => `${text} ${t('tip.cost', { cost: describeBag(cost) })}`;
const tipRecruit = (unit: UnitType) => {
  const u = balance.units[unit];
  return t('tip.recruit', {
    name: unitName(unit),
    atk: u.atk,
    def: u.def,
    mp: u.mp,
    supply: u.supply ?? u.cargoSupply ?? 0,
  });
};

const statLine = (unit: UnitType) => {
  const u = balance.units[unit];
  return t('recruit.stats', { atk: u.atk, def: u.def, mp: u.mp });
};

function Upgrades({ view, vertex }: { view: PlayerView; vertex: VertexId }) {
  const { send, inFlight } = useGame();
  const rows = upgradeRows(view, vertex);
  return (
    <div className="menu-group">
      <h3 className="with-info">
        {t('menu.upgrade')}
        <InfoTip>
          {rows.map((row) => (
            <span key={row.kind} className="tip-line">
              <strong>{t(`menu.${row.kind}`)}:</strong> {row.perk}
              {!row.done && row.reason ? ` ${row.reason}` : ''}
            </span>
          ))}
        </InfoTip>
      </h3>
      <ul className="rows">
        {rows.map((row) => (
          <li key={row.kind} className={row.done ? 'row-done' : ''}>
            <button
              className="menu-entry"
              disabled={!row.enabled || inFlight > 0}
              onClick={() => void send({ type: UPGRADE_COMMAND[row.kind], vertex })}
            >
              <span>
                {row.done ? '✓ ' : ''}
                {t(`menu.${row.kind}`)}
              </span>
              <span className="muted small">
                {row.done ? t('upgrade.done') : describeBag(row.cost)}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Recruit({ view, vertex }: { view: PlayerView; vertex: VertexId }) {
  const { send, inFlight } = useGame();
  const [count, setCount] = useState(1);
  const rows = recruitRows(view, vertex, count);
  return (
    <div className="menu-group">
      <h3>{t('menu.recruit')}</h3>
      <MeterBar
        label={t('recruit.supply')}
        meter={supplyMeter(view)}
        hint={t('recruit.supplyHint')}
      />
      <MeterBar label={t('recruit.fleet')} meter={fleetMeter(view)} hint={t('recruit.fleetHint')} />
      <label className="count-pick">
        {t('recruit.count')}
        <button aria-label={t('recruit.fewer')} onClick={() => setCount(Math.max(1, count - 1))}>
          -
        </button>
        <output>{count}</output>
        <button aria-label={t('recruit.more')} onClick={() => setCount(Math.min(10, count + 1))}>
          +
        </button>
      </label>
      <ul className="rows">
        {rows.map((row) => (
          <li key={row.unit}>
            <HoverTip text={row.reason ?? tipFor(row.cost, tipRecruit(row.unit))}>
              <button
                className="menu-entry recruit-entry"
                disabled={!row.enabled || inFlight > 0}
                onClick={() => void send({ type: 'recruit', vertex, unit: row.unit, count })}
              >
                <UnitIcon type={row.unit} colour={playerColour(view)} />
                <span className="grow">
                  <span>{unitName(row.unit)}</span>
                  <span className="small">{describeBag(row.cost)}</span>
                  <span className="muted small">{statLine(row.unit)}</span>
                </span>
              </button>
            </HoverTip>
          </li>
        ))}
      </ul>
    </div>
  );
}

const playerColour = (view: PlayerView) =>
  view.players.find((p) => p.id === view.me)?.colour ?? '#4b6584';

export function StructurePanel({ vertex }: { vertex: VertexId }) {
  const view = useSession((s) => s.view);
  const structure = view?.structures[vertex];
  if (!view || !structure || structure.owner !== view.me) return null;
  const name = [
    structure.kind === 'city' ? t('menu.city') : t('menu.settlement'),
    structure.port ? t('structure.port') : null,
    structure.castle ? t('structure.castle') : null,
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <div className="structure-panel" data-testid="structure-panel">
      <h3>{name}</h3>
      <Upgrades view={view} vertex={vertex} />
      <Recruit view={view} vertex={vertex} />
    </div>
  );
}
