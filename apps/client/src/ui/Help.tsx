// Help for players: the Help menu (starts the interactive tutorial), a rules cheat sheet whose
// numbers are generated from config/balance.json, and the buttons that open them.
import { RES_EMOJI } from './emoji';
import { LAND_UNITS, RESOURCES, SHIP_UNITS, balance, type Bag, type UnitType } from '@catan/shared';
import { useState } from 'react';
import { useHelp } from '../store/help';
import { useSession } from '../store/session';
import { useTutorial } from '../tutorial/store';
import { tt as tutText } from '../tutorial/text';
import { describeBag, unitName } from './derive';
import { Dialog } from './Dialog';
import { t } from './text';

const costText = (cost: Bag) => describeBag(cost);

function CostsTable() {
  const s = balance.structures;
  const ar = balance.archetypes;
  const c = balance.costs;
  const rows: Array<[string, Bag, string]> = [
    [t('menu.road'), c.road, t('rules.fx.road')],
    [
      t('menu.settlement'),
      c.settlement,
      t('rules.fx.settlement', {
        vp: s.settlement.vp,
        supply: s.settlement.supply,
        vision: s.settlement.vision,
      }),
    ],
    [
      t('menu.city'),
      c.city,
      t('rules.fx.city', { vp: s.city.vp, supply: s.city.supply, vision: s.city.vision }),
    ],
    [
      t('menu.village'),
      c.village,
      t('rules.fx.village', {
        vp: s.village.vp,
        supply: s.village.supply,
        vision: s.village.vision,
      }),
    ],
    [
      t('menu.capital'),
      c.capital,
      t('rules.fx.capital', {
        vp: s.capital.vp,
        supply: s.capital.supply,
        vision: s.capital.vision,
      }),
    ],
    [
      t('archetype.port'),
      c.village,
      t('rules.fx.port', {
        ratio: balance.portRatio,
        fleet: `${ar.port.fleetCap.village}/${ar.port.fleetCap.city}/${ar.port.fleetCap.capital}`,
      }),
    ],
    [
      t('archetype.fortress'),
      c.village,
      t('rules.fx.fortress', {
        def: `${ar.fortress.defense.village}/${ar.fortress.defense.city}/${ar.fortress.defense.capital}`,
        supply: `${ar.fortress.supplyBonus.village}/${ar.fortress.supplyBonus.city}/${ar.fortress.supplyBonus.capital}`,
      }),
    ],
    [
      t('archetype.trade'),
      c.village,
      t('rules.fx.trade', {
        cards: `${ar.trade.protectedCards.village}/${ar.trade.protectedCards.city}/${ar.trade.protectedCards.capital}`,
        draw: `${ar.trade.devCardDraw.village}/${ar.trade.devCardDraw.city}/${ar.trade.devCardDraw.capital}`,
      }),
    ],
    [
      t('archetype.gathering'),
      c.village,
      t('rules.fx.gathering', {
        bonus: `+${ar.gathering.production.village}/+${ar.gathering.production.city}/+${ar.gathering.production.capital}`,
      }),
    ],
  ];
  return (
    <>
      <table className="rules-table">
        <thead>
          <tr>
            <th>{t('rules.item')}</th>
            <th>{t('rules.cost')}</th>
            <th>{t('rules.effect')}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([name, cost, fx]) => (
            <tr key={name}>
              <th scope="row">{name}</th>
              <td>{costText(cost)}</td>
              <td>{fx}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="small">
        {t('rules.bank', { bank: balance.bankRatio, port: balance.portRatio })}
      </p>
      <p className="small muted">
        {RESOURCES.map((r) => `${RES_EMOJI[r]} ${t(`res.${r}`)}`).join(' · ')}
      </p>
    </>
  );
}

function UnitTable({
  title,
  units,
  ships,
}: {
  title: string;
  units: readonly UnitType[];
  ships?: boolean;
}) {
  return (
    <table className="rules-table">
      <caption>{title}</caption>
      <thead>
        <tr>
          <th>{t('rules.item')}</th>
          <th>{t('rules.cost')}</th>
          <th>{t('rules.atk')}</th>
          <th>{t('rules.def')}</th>
          <th>{t('rules.mp')}</th>
          <th>{t('rules.vision')}</th>
          <th>{ships ? t('rules.cargo') : t('rules.supply')}</th>
          <th>{t('rules.where')}</th>
          <th>{t('rules.role')}</th>
        </tr>
      </thead>
      <tbody>
        {units.map((u) => {
          const st = balance.units[u];
          return (
            <tr key={u}>
              <th scope="row">{unitName(u)}</th>
              <td>{costText(balance.costs[u])}</td>
              <td>{st.atk}</td>
              <td>{st.def}</td>
              <td>{st.mp}</td>
              <td>{st.vision}</td>
              <td>{ships ? (st.cargoSupply ?? '-') : (st.supply ?? '-')}</td>
              <td>{t(unitWhere(u))}</td>
              <td>{t(`unit.role.${u}`)}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function unitWhere(u: UnitType) {
  if (u === 'galleon') return 'unit.where.portCity' as const;
  if ((SHIP_UNITS as readonly UnitType[]).includes(u)) return 'unit.where.port' as const;
  return u === 'cavalry' || u === 'siege'
    ? ('unit.where.city' as const)
    : ('unit.where.any' as const);
}

/** "Cavalry against Archer: x1.5" for every pair in config.combat.counters. */
function Counters() {
  const lines: string[] = [];
  for (const [a, row] of Object.entries(balance.combat.counters)) {
    for (const [b, m] of Object.entries(row ?? {})) {
      lines.push(t('rules.counter', { a: unitName(a as UnitType), b: unitName(b as UnitType), m }));
    }
  }
  return (
    <>
      <h4>{t('rules.counters')}</h4>
      <ul className="rules-list">
        {lines.map((l) => (
          <li key={l}>{l}</li>
        ))}
      </ul>
    </>
  );
}

function CombatBasics() {
  const cb = balance.combat;
  const tb = cb.terrainBonus;
  return (
    <ol className="rules-list">
      <li>{t('rules.combat.1')}</li>
      <li>{t('rules.combat.2')}</li>
      <li>{t('rules.combat.3', { siege: balance.units.siege.structureMult ?? 4 })}</li>
      <li>
        {t('rules.combat.4', {
          hills: tb.hills ?? 0,
          mountains: tb.mountains ?? 0,
          wood: tb.wood ?? 0,
          amph: cb.amphibiousMult,
        })}
      </li>
      <li>{t('rules.combat.5', { loss: Math.round(cb.loserLossRatio * 100) })}</li>
      <li>{t('rules.combat.6')}</li>
    </ol>
  );
}

const KEYS = ['R', 'E', 'M', 'A', 'Esc', 'Tab'] as const;

export function CheatSheet() {
  const open = useHelp((s) => s.open);
  const setOpen = useHelp((s) => s.setOpen);
  const [tab, setTab] = useState<'costs' | 'units' | 'combat' | 'keys'>('costs');
  if (open !== 'rules') return null;
  return (
    <Dialog titleId="rules-title" onClose={() => setOpen(null)} wide>
      <h2 id="rules-title">{t('rules.title')}</h2>
      <div className="tabs" role="tablist">
        {(['costs', 'units', 'combat', 'keys'] as const).map((id) => (
          <button
            key={id}
            role="tab"
            aria-selected={tab === id}
            className={tab === id ? 'is-active' : ''}
            onClick={() => setTab(id)}
          >
            {t(`rules.tab.${id}`)}
          </button>
        ))}
      </div>
      <div className="rules-body" role="tabpanel">
        {tab === 'costs' && <CostsTable />}
        {tab === 'units' && (
          <>
            <UnitTable title={t('rules.landUnits')} units={LAND_UNITS} />
            <UnitTable title={t('rules.ships')} units={SHIP_UNITS} ships />
            <Counters />
          </>
        )}
        {tab === 'combat' && <CombatBasics />}
        {tab === 'keys' && (
          <dl className="rules-keys">
            {KEYS.map((k) => (
              <div key={k}>
                <dt>
                  <kbd>{k}</kbd>
                </dt>
                <dd>{t(`rules.key.${k}`)}</dd>
              </div>
            ))}
          </dl>
        )}
      </div>
      <button className="primary" onClick={() => setOpen(null)}>
        {t('ui.close')}
      </button>
    </Dialog>
  );
}

/** The Help menu: start (or restart) the interactive tutorial, or open the rules cheat sheet. */
export function HelpMenu() {
  const open = useHelp((s) => s.open);
  const setOpen = useHelp((s) => s.setOpen);
  const offline = useSession((s) => s.offline);
  const startTutorial = useTutorial((s) => s.start);
  const restartTutorial = useTutorial((s) => s.restart);
  if (open !== 'menu') return null;
  const close = () => setOpen(null);
  return (
    <Dialog titleId="help-title" onClose={close}>
      <h2 id="help-title">{tutText('tut.help.title')}</h2>
      <div className="help-menu">
        <button
          className="primary"
          onClick={() => {
            close();
            if (offline) restartTutorial();
            else startTutorial();
          }}
        >
          {tutText(offline ? 'tut.help.restart' : 'tut.help.start')}
        </button>
        {!offline && <p className="muted small">{tutText('tut.help.startHint')}</p>}
        <button onClick={() => setOpen('rules')}>{tutText('tut.help.rules')}</button>
      </div>
      <button onClick={close}>{t('ui.close')}</button>
    </Dialog>
  );
}

/** "?" opens the Help menu, the book opens the cheat sheet directly. */
export function HelpButtons() {
  const setOpen = useHelp((s) => s.setOpen);
  const offline = useSession((s) => s.offline);
  return (
    <div className="help-buttons">
      {!offline && (
        <button
          type="button"
          onClick={() => setOpen('menu')}
          title={t('help.open')}
          aria-label={t('help.open')}
        >
          ?
        </button>
      )}
      <button
        type="button"
        onClick={() => setOpen('rules')}
        title={t('help.rules')}
        aria-label={t('help.rules')}
      >
        📖
      </button>
    </div>
  );
}
