// The build menu next to the cursor: click a spot on the board and its actions pop up right there
// (to the right of where you clicked), so you never have to travel to the action bar on the right.
// It shows the same legal actions as the action bar; Esc or a click on empty ground closes it.
import { balance, RESOURCES, type LegalAction } from '@catan/shared';
import { createPortal } from 'react-dom';
import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { leaveGhostRef } from './useLeaveGhost';
import type { Selection } from '@catan/shared';
import { useGame } from '../store/game';
import { useSession } from '../store/session';
import { translateServerText as tr } from '../i18n.serverText';
import { actionsFor, isRobberPhase, isRobberTarget, victimsAtHex } from './derive';
import { ArchetypeDialog, costEmoji } from './StructurePanel';
import { recruitRows, upgradeRows } from './structures';
import { UnitIcon } from './UnitIcon';
import { HoverTip } from './HoverTip';
import { unitName } from './derive';
import { RES_EMOJI } from './emoji';
import { t } from './text';

export interface Anchor {
  x: number;
  y: number;
}

const GAP = 18; // distance from the click to the popup
const MARGIN = 8; // keep this far from the board edge

export function BoardPopup({ anchor }: { anchor: Anchor | null }) {
  const view = useSession((s) => s.view);
  const selection = useGame((s) => s.selection);
  const pending = useGame((s) => s.pending);
  const recruitMode = useGame((s) => s.recruitMode);
  const inFlight = useGame((s) => s.inFlight);
  const ref = useRef<HTMLDivElement | null>(null);
  const setBox = useCallback((node: HTMLDivElement | null) => {
    ref.current = node;
    return leaveGhostRef(node);
  }, []);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

  const shown = popupActions(view, selection, pending !== null);

  // place it right of the click; flip to the left / slide up when it would leave the board
  useLayoutEffect(() => {
    const el = ref.current;
    const box = el?.offsetParent;
    if (!el || !anchor) return;
    if (!(box instanceof HTMLElement)) {
      // no layout (tests): just sit next to the click
      setPos({ left: anchor.x + GAP, top: Math.max(MARGIN, anchor.y - 18) });
      return;
    }
    let left = anchor.x + GAP;
    if (left + el.offsetWidth > box.clientWidth - MARGIN) left = anchor.x - GAP - el.offsetWidth;
    left = Math.max(MARGIN, left);
    const top = Math.min(
      Math.max(MARGIN, anchor.y - 18),
      Math.max(MARGIN, box.clientHeight - el.offsetHeight - MARGIN),
    );
    setPos((p) => (p && p.left === left && p.top === top ? p : { left, top }));
  }, [anchor, shown.length, selection, pending, recruitMode]);

  const upgrade =
    view && selection?.kind === 'vertex' && !pending && !view.winner && !isRobberPhase(view)
      ? upgradeRows(view, selection.id)
      : [];
  const own =
    view && selection?.kind === 'vertex' && !pending && !view.winner && !isRobberPhase(view)
      ? view.structures[selection.id]?.owner === view.me
      : false;
  const robber =
    view && selection?.kind === 'hex' && isRobberPhase(view) && isRobberTarget(view, selection.id)
      ? { hex: selection.id, victims: victimsAtHex(view, selection.id) }
      : null;
  if (!view || !anchor || (shown.length === 0 && upgrade.length === 0 && !robber && !own))
    return null;
  return (
    <div
      ref={setBox}
      className="board-popup"
      role="menu"
      style={{
        left: pos?.left ?? anchor.x + GAP,
        top: pos?.top ?? anchor.y - 18,
        visibility: pos ? 'visible' : 'hidden',
      }}
      onPointerDown={(e) => e.stopPropagation()}
    >
      {robber && <RobberButtons hex={robber.hex} victims={robber.victims} busy={inFlight > 0} />}
      {own && selection?.kind === 'vertex' && (
        <RecruitMenu key={selection.id} vertex={selection.id} openAtStart={recruitMode} />
      )}
      {upgrade.length > 0 && <UpgradeButton rows={upgrade} busy={inFlight > 0} />}
      {shown.map((a, i) => (
        <PopupButton key={`${a.command.type}-${i}`} action={a} busy={inFlight > 0} />
      ))}
    </div>
  );
}

/** The actions worth a popup: the ones for a clicked vertex or edge (units and stacks keep their panel). */
function popupActions(
  view: ReturnType<typeof useSession.getState>['view'],
  selection: Selection,
  placing: boolean,
) {
  if (!view || !selection || placing || view.winner) return [];
  if (selection.kind !== 'vertex' && selection.kind !== 'edge') return [];
  if (isRobberPhase(view)) return [];
  // recruiting stays in the structure panel; upgrades get their own single button above
  return actionsFor(view, selection).filter(
    (a) => a.command.type !== 'recruit' && !a.command.type.startsWith('upgrade:'),
  );
}

const COST_KEY = {
  'build:road': 'road',
  'build:settlement': 'settlement',
} as const;

/** A compact button: what it builds, with the materials it costs small next to it (no numbers). */
function PopupButton({ action, busy }: { action: LegalAction; busy: boolean }) {
  const send = useGame((s) => s.send);
  const key = COST_KEY[action.command.type as keyof typeof COST_KEY];
  const cost = key ? balance.costs[key] : undefined;
  const mats = cost ? RESOURCES.filter((r) => (cost[r] ?? 0) > 0) : [];
  const text = tr(action.label);
  return (
    <button
      className="popup-btn"
      role="menuitem"
      disabled={!action.enabled || busy}
      aria-label={text}
      title={action.enabled ? text : `${text}: ${action.reason ? tr(action.reason) : ''}`}
      onClick={() =>
        void send(action.command).then((ack) => {
          if (ack.ok) useGame.getState().select(null);
        })
      }
    >
      <span className="popup-name">{key ? t(`menu.${key}`) : text}</span>
      {mats.length > 0 && (
        <span className="popup-mats" aria-hidden>
          {mats.map((r) => (
            <span key={r}>{RES_EMOJI[r]}</span>
          ))}
        </span>
      )}
    </button>
  );
}

/** One "Upgrade" action with the price in emojis; a settlement opens the archetype cards. */
function UpgradeButton({ rows, busy }: { rows: ReturnType<typeof upgradeRows>; busy: boolean }) {
  const send = useGame((s) => s.send);
  const [choosing, setChoosing] = useState(false);
  const first = rows[0];
  if (!first) return null;
  const pickVillage = first.command.type === 'upgrade:village';
  const usable = rows.some((r) => r.enabled);
  const reason = rows.find((r) => !r.enabled && r.reason && !r.reason.includes('coast'))?.reason;
  const target = pickVillage ? t('menu.village') : t(`menu.${first.id}`);
  const done = () => useGame.getState().select(null);
  return (
    <>
      <button
        className="popup-btn"
        role="menuitem"
        disabled={!usable || busy}
        title={usable ? first.perk : reason}
        onClick={() => {
          if (pickVillage) setChoosing(true);
          else void send(first.command).then((ack) => ack.ok && done());
        }}
      >
        <span className="popup-name">
          ⬆ {t('menu.upgrade')} → {target}
        </span>
        <span className="popup-mats">{costEmoji(first.cost)}</span>
      </button>
      {choosing &&
        createPortal(
          <ArchetypeDialog
            rows={rows}
            onClose={() => {
              setChoosing(false);
              done();
            }}
          />,
          document.body,
        )}
    </>
  );
}

/** Robber phase: click a land hex, then pick "move here" (or whom to steal from) right there. */
function RobberButtons({
  hex,
  victims,
  busy,
}: {
  hex: string;
  victims: ReturnType<typeof victimsAtHex>;
  busy: boolean;
}) {
  const send = useGame((s) => s.send);
  const go = (victim?: string) =>
    void send({ type: 'robber:move', hex, ...(victim ? { victim } : {}) }).then((ack) => {
      if (ack.ok) useGame.getState().select(null);
    });
  if (victims.length === 0) {
    return (
      <button className="popup-btn" role="menuitem" disabled={busy} onClick={() => go()}>
        <span className="popup-name">{t('act.moveHere')}</span>
      </button>
    );
  }
  return (
    <>
      {victims.map((p) => (
        <button
          key={p.id}
          className="popup-btn"
          role="menuitem"
          disabled={busy}
          onClick={() => go(p.id)}
        >
          <span className="popup-name">
            {t('act.moveHere')} · {p.name}
          </span>
          <span className="popup-mats">{t('robber.victimCards', { n: p.cardCount })}</span>
        </button>
      ))}
    </>
  );
}

/**
 * Recruit button of a building. Pressed (or opened right away by the Recruit action) it lists only
 * what this building can train: more with every level, ships at a port.
 */
function RecruitMenu({ vertex, openAtStart }: { vertex: string; openAtStart: boolean }) {
  const view = useSession((s) => s.view);
  const send = useGame((s) => s.send);
  const inFlight = useGame((s) => s.inFlight);
  const [open, setOpen] = useState(openAtStart);
  const [count, setCount] = useState(1);
  if (!view) return null;
  const rows = recruitRows(view, vertex, count).filter((r) => !r.locked);
  if (!open) {
    return (
      <button className="popup-btn" role="menuitem" onClick={() => setOpen(true)}>
        <span className="popup-name">{t('recruit.open')}</span>
      </button>
    );
  }
  const colour = view.players.find((p) => p.id === view.me)?.colour ?? '#4b6584';
  return (
    <div className="popup-recruit">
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
      {rows.length === 0 && <p className="small muted">{t('recruit.none')}</p>}
      {rows.map((row) => (
        <HoverTip
          key={row.unit}
          text={
            row.reason ? `${t(`unit.role.${row.unit}`)} ${row.reason}` : t(`unit.role.${row.unit}`)
          }
        >
          <button
            className="popup-btn recruit-card"
            role="menuitem"
            disabled={!row.enabled || inFlight > 0}
            onClick={() =>
              void send({ type: 'recruit', vertex, unit: row.unit, count }).then((ack) => {
                if (ack.ok) useGame.getState().select(null);
              })
            }
          >
            <UnitIcon type={row.unit} colour={colour} />
            <span className="recruit-main">
              <span className="popup-name">{unitName(row.unit)}</span>
              <span className="recruit-cost">{costEmoji(row.cost)}</span>
            </span>
            <span className="recruit-stats">
              {recruitStats(row.unit).map(([k, v]) => (
                <span key={k}>
                  {k} <strong>{v}</strong>
                </span>
              ))}
            </span>
          </button>
        </HoverTip>
      ))}
    </div>
  );
}

const recruitStats = (unit: Parameters<typeof unitName>[0]): Array<[string, number]> => {
  const u = balance.units[unit];
  return [
    ['ATK', u.atk],
    ['DEF', u.def],
    ['MP', u.mp],
  ];
};
