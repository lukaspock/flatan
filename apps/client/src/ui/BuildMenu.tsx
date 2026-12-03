// Build and upgrade menus (recruiting lives in StructurePanel). Costs come from config/balance.json (via derive.ts), never
// from hard-coded numbers. Clicking an entry either acts on the current selection or waits for a
// click on the map ("placing" mode, cancelled with Esc).
import { RESOURCES, type Bag } from '@catan/shared';
import { useGame, type Pending } from '../store/game';
import { useSession } from '../store/session';
import {
  BUILD_ITEMS,
  UPGRADE_ITEMS,
  affordable,
  buildCommand,
  canBuildNow,
  describeBag,
  type BuildItem,
} from './derive';
import { RES_EMOJI } from './emoji';
import { InfoTip } from './InfoTip';
import { t } from './text';

interface EntryProps {
  label: string;
  cost: Bag;
  enabled: boolean;
  reason?: string;
  tip: string;
  onClick: () => void;
  active?: boolean;
}

function Entry({ label, cost, enabled, reason, tip, onClick, active }: EntryProps) {
  return (
    <button
      className={`menu-entry ${active ? 'is-active' : ''}`}
      disabled={!enabled}
      title={enabled ? tip : reason}
      onClick={onClick}
    >
      <span className="entry-label">{label}</span>
      <span className="cost">
        <span className="sr-only">{describeBag(cost)}</span>
        <span aria-hidden className="cost-chips">
          {RESOURCES.filter((r) => (cost[r] ?? 0) > 0).map((r) => (
            <span key={r} className={`chip res-${r}`}>
              <span className="chip-emoji">{RES_EMOJI[r]}</span>
              {cost[r]}
            </span>
          ))}
        </span>
      </span>
    </button>
  );
}

export function BuildMenu() {
  const view = useSession((s) => s.view);
  const { selection, pending, setPending, send, inFlight } = useGame();
  if (!view) return null;

  const ownStructure =
    selection?.kind === 'vertex' && view.structures[selection.id]?.owner === view.me;
  const open = canBuildNow(view);
  const gateReason = open ? t('act.needAffordable') : t('act.notYourTurn');
  const canPay = (cost: Bag) => open && affordable(view, cost);

  const isActive = (p: Pending, kind: string) => p?.kind === kind;

  const chooseBuild = (item: BuildItem) => {
    if (selection && selection.kind === item.target && !ownStructure) {
      void send(buildCommand(item.kind, selection.id));
    } else {
      setPending({ kind: item.kind });
    }
  };

  const group = (title: string, items: BuildItem[]) => (
    <div className="menu-group">
      <div className="group-head">
        <h3>{title}</h3>
        <InfoTip label={title}>
          <dl className="tip-list">
            {items.map((item) => (
              <div key={item.kind}>
                <dt>{t(`menu.${item.kind}`)}</dt>
                <dd>{t(`tip.build.${item.kind}`)}</dd>
              </div>
            ))}
          </dl>
        </InfoTip>
      </div>
      <div className="menu-grid">
        {items.map((item) => (
          <Entry
            key={item.kind}
            label={t(`menu.${item.kind}`)}
            cost={item.cost}
            enabled={canPay(item.cost) && inFlight === 0}
            reason={gateReason}
            tip={`${t(`tip.build.${item.kind}`)} ${t('tip.cost', { cost: describeBag(item.cost) })}`}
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
      {!ownStructure && group(t('menu.upgrade'), UPGRADE_ITEMS)}
      <div className="menu-foot">
        <span>{t('menu.recruit')}</span>
        <InfoTip text={t('menu.recruitHint')} />
      </div>
    </div>
  );
}
