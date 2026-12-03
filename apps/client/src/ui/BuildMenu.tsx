// Build / upgrade / recruit menus. Costs come from config/balance.json (via derive.ts), never
// from hard-coded numbers. Clicking an entry either acts on the current selection or waits for a
// click on the map ("placing" mode, cancelled with Esc).
import { LAND_UNITS, SHIP_UNITS, balance, type Bag, type UnitType } from '@catan/shared';
import { useGame, type Pending } from '../store/game';
import { toastInfo } from '../store/toasts';
import { useSession } from '../store/session';
import {
  BUILD_ITEMS,
  UPGRADE_ITEMS,
  affordable,
  buildCommand,
  canBuildNow,
  describeBag,
  recruitableAt,
  unitName,
  type BuildItem,
} from './derive';
import { t } from './text';

interface EntryProps {
  label: string;
  cost: Bag;
  enabled: boolean;
  reason?: string;
  onClick: () => void;
  active?: boolean;
}

function Entry({ label, cost, enabled, reason, onClick, active }: EntryProps) {
  return (
    <button
      className={`menu-entry ${active ? 'is-active' : ''}`}
      disabled={!enabled}
      title={enabled ? undefined : reason}
      onClick={onClick}
    >
      <span>{label}</span>
      <span className="muted small">{describeBag(cost)}</span>
    </button>
  );
}

export function BuildMenu() {
  const view = useSession((s) => s.view);
  const { selection, pending, setPending, send, inFlight } = useGame();
  if (!view) return null;

  const open = canBuildNow(view);
  const gateReason = open ? t('act.needAffordable') : t('act.notYourTurn');
  const canPay = (cost: Bag) => open && affordable(view, cost);

  const isActive = (p: Pending, kind: string, unit?: UnitType) =>
    p?.kind === kind && (p.kind !== 'recruit' || p.unit === unit);

  const chooseBuild = (item: BuildItem) => {
    if (selection && selection.kind === item.target) {
      void send(buildCommand(item.kind, selection.id));
    } else {
      setPending({ kind: item.kind });
    }
  };

  const chooseRecruit = (unit: UnitType) => {
    const own = selection?.kind === 'vertex' && view.structures[selection.id]?.owner === view.me;
    if (selection && own) {
      void send({ type: 'recruit', vertex: selection.id, unit, count: 1 });
    } else {
      toastInfo(t('act.needStructure'));
      setPending({ kind: 'recruit', unit });
    }
  };

  // With a structure selected only list what it can recruit; otherwise list everything.
  const here =
    selection?.kind === 'vertex' ? recruitableAt(view, selection.id).map((r) => r.unit) : [];
  const units: UnitType[] = here.length > 0 ? here : [...LAND_UNITS, ...SHIP_UNITS];

  const group = (title: string, items: BuildItem[]) => (
    <div className="menu-group">
      <h3>{title}</h3>
      <div className="menu-grid">
        {items.map((item) => (
          <Entry
            key={item.kind}
            label={t(`menu.${item.kind}`)}
            cost={item.cost}
            enabled={canPay(item.cost) && inFlight === 0}
            reason={gateReason}
            active={isActive(pending, item.kind)}
            onClick={() => chooseBuild(item)}
          />
        ))}
      </div>
    </div>
  );

  return (
    <div className="build-menu">
      {group(t('menu.build'), BUILD_ITEMS)}
      {group(t('menu.upgrade'), UPGRADE_ITEMS)}
      <div className="menu-group">
        <h3>{t('menu.recruit')}</h3>
        <div className="menu-grid">
          {units.map((unit) => (
            <Entry
              key={unit}
              label={unitName(unit)}
              cost={balance.costs[unit]}
              enabled={canPay(balance.costs[unit]) && inFlight === 0}
              reason={gateReason}
              active={isActive(pending, 'recruit', unit)}
              onClick={() => chooseRecruit(unit)}
            />
          ))}
        </div>
      </div>
    </div>
  );
}
