// Pop-up announcements for fights: shown over the board when new combat events arrive in the log.
// They fade after a few seconds (or on click); the full text stays in the event log.
import type { LogEntry } from '@catan/shared';
import { useEffect, useRef, useState } from 'react';
import { useSession } from '../store/session';
import { combatOutcome, isCombatToast, type CombatOutcome } from './combat';
import { t } from './text';
import { leaveGhostRef } from './useLeaveGhost';
import { translateServerText as tr } from '../i18n.serverText';

interface Item {
  id: number;
  text: string;
  outcome: CombatOutcome;
}

const SHOW_MS = 9000;

export function CombatToasts() {
  const view = useSession((s) => s.view);
  const [items, setItems] = useState<Item[]>([]);
  // start from what is already in the log: only NEW fights are announced
  const lastSeen = useRef<number | null>(null);

  useEffect(() => {
    if (!view) return;
    const newest = view.log.reduce((m, e) => Math.max(m, e.id), 0);
    if (lastSeen.current === null) {
      lastSeen.current = newest;
      return;
    }
    const fresh: LogEntry[] = view.log.filter(
      (e) => e.id > (lastSeen.current ?? 0) && isCombatToast(e),
    );
    lastSeen.current = Math.max(lastSeen.current, newest);
    if (fresh.length === 0) return;
    const added = fresh.map((e) => ({ id: e.id, text: e.text, outcome: combatOutcome(e, view) }));
    setItems((cur) => [...cur, ...added].slice(-3));
    for (const item of added) {
      setTimeout(() => setItems((cur) => cur.filter((x) => x.id !== item.id)), SHOW_MS);
    }
  }, [view]);

  if (items.length === 0) return null;
  return (
    <div className="combat-toasts" aria-live="polite">
      {items.map((item) => (
        <button
          key={item.id}
          ref={leaveGhostRef}
          className={`combat-toast combat-${item.outcome}`}
          title={t('ui.close')}
          onClick={() => setItems((cur) => cur.filter((x) => x.id !== item.id))}
        >
          <strong>{t(`combat.${item.outcome}`)}</strong>
          <span>{tr(item.text)}</span>
        </button>
      ))}
    </div>
  );
}
