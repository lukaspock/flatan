// Panel for one of my settlements / cities: the ladder and the recruit menu (upgrades live in the board popup).
//  Entries that cannot be used show WHY in plain language instead of just being greyed out.
import {
  RESOURCES,
  balance,
  type Archetype,
  type Bag,
  type PlayerView,
  type UnitType,
  type VertexId,
} from '@catan/shared';
import { useState } from 'react';
import { useGame } from '../store/game';
import { useSession } from '../store/session';
import { describeBag, unitName } from './derive';
import {
  ARCHETYPE_ICON,
  LADDER,
  archetypeNow,
  archetypeTriple,
  levelLine,
  fleetMeter,
  recruitRows,
  supplyMeter,
  type Meter,
  type UpgradeRow,
} from './structures';
import { Dialog } from './Dialog';
import { RES_EMOJI } from './emoji';
import { HoverTip } from './HoverTip';
import { t } from './text';
import { UnitIcon } from './UnitIcon';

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
  return `${t('tip.recruit', {
    name: unitName(unit),
    atk: u.atk,
    def: u.def,
    mp: u.mp,
    supply: u.supply ?? u.cargoSupply ?? 0,
  })} ${t(`unit.role.${unit}`)}`;
};

const statLine = (unit: UnitType) => {
  const u = balance.units[unit];
  return t('recruit.stats', { atk: u.atk, def: u.def, mp: u.mp });
};

/** Where this building stands on the ladder, what it does now and what its archetype adds. */
function Ladder({ view, vertex }: { view: PlayerView; vertex: VertexId }) {
  const s = view.structures[vertex];
  if (!s) return null;
  const at = LADDER.indexOf(s.kind);
  return (
    <div className="ladder-box" data-testid="ladder">
      <ol className="ladder" aria-label={t('ladder.title')}>
        {LADDER.map((k, i) => (
          <li key={k} className={i < at ? 'is-past' : i === at ? 'is-now' : 'is-next'}>
            {t(`menu.${k}`)}
          </li>
        ))}
      </ol>
      <p className="small">{levelLine(s.kind)}</p>
      {s.archetype && (
        <p className="small archetype-now">
          <span aria-hidden>{ARCHETYPE_ICON[s.archetype]}</span>{' '}
          <strong>{t(`archetype.${s.archetype}`)}:</strong> {archetypeNow(s.archetype, s.kind)}
        </p>
      )}
    </div>
  );
}

export const costEmoji = (cost: Bag) =>
  RESOURCES.filter((r) => (cost[r] ?? 0) > 0)
    .map((r) => `${RES_EMOJI[r]}${cost[r]}`)
    .join(' ');

/** Choose the archetype of a new village: one card each, permanent. */
export function ArchetypeDialog({ rows, onClose }: { rows: UpgradeRow[]; onClose: () => void }) {
  const { send, inFlight } = useGame();
  return (
    <Dialog titleId="arch-title" onClose={onClose} wide>
      <h2 id="arch-title">{t('upgrade.chooseTitle')}</h2>
      <p className="small muted">
        {t('ladder.permanent')} ({t('ladder.levels')})
      </p>
      <div className="arch-cards arch-cards-big">
        {rows.map((row) => {
          const archetype = (row.command as { archetype: Archetype }).archetype;
          return (
            <button
              key={row.id}
              className="arch-card"
              disabled={!row.enabled || inFlight > 0}
              title={row.perk}
              onClick={() =>
                void send(row.command).then((ack) => {
                  if (ack.ok) onClose();
                })
              }
            >
              <span className="arch-icon" aria-hidden>
                {ARCHETYPE_ICON[archetype]}
              </span>
              <strong>{t(`archetype.${archetype}`)}</strong>
              <span className="small">{t(`archetype.desc.${archetype}`)}</span>
              <span className="small muted">
                {t(`archetype.triple.${archetype}`, { x: archetypeTriple(archetype) })}
              </span>
              {row.reason && <span className="small reason">{row.reason}</span>}
            </button>
          );
        })}
      </div>
      <div className="dialog-actions">
        <button onClick={onClose}>{t('act.cancel')}</button>
      </div>
    </Dialog>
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
                  <span className="muted small role-line">{t(`unit.role.${row.unit}`)}</span>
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
    t(`menu.${structure.kind}`),
    structure.archetype ? t(`archetype.${structure.archetype}`) : null,
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <div className="structure-panel" data-testid="structure-panel">
      <h3>{name}</h3>
      <Ladder view={view} vertex={vertex} />
      <Recruit view={view} vertex={vertex} />
    </div>
  );
}
