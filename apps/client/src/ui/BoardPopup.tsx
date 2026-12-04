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
import { actionsFor, isRobberPhase } from './derive';
import { ArchetypeDialog, costEmoji } from './StructurePanel';
import { upgradeRows } from './structures';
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
    if (!el || !anchor || !(box instanceof HTMLElement)) return;
    let left = anchor.x + GAP;
    if (left + el.offsetWidth > box.clientWidth - MARGIN) left = anchor.x - GAP - el.offsetWidth;
    left = Math.max(MARGIN, left);
    const top = Math.min(
      Math.max(MARGIN, anchor.y - 18),
      Math.max(MARGIN, box.clientHeight - el.offsetHeight - MARGIN),
    );
    setPos((p) => (p && p.left === left && p.top === top ? p : { left, top }));
  }, [anchor, shown.length, selection, pending]);

  const upgrade =
    view && selection?.kind === 'vertex' && !pending && !view.winner && !isRobberPhase(view)
      ? upgradeRows(view, selection.id)
      : [];
  if (!view || !anchor || (shown.length === 0 && upgrade.length === 0)) return null;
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
