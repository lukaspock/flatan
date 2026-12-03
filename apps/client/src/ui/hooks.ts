import { useEffect, useState } from 'react';
import { useGame } from '../store/game';
import { useSession } from '../store/session';
import { canEndTurn, canRoll } from './derive';
import { attackKeyStep, canMoveStack } from './moves';

/** Re-renders every `ms` milliseconds and returns the current time. */
export function useNow(ms = 500): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(id);
  }, [ms]);
  return now;
}

/** Whole seconds left until `endsAt` (epoch ms), or null when there is no timer. */
export function useCountdown(endsAt: number | undefined): number | null {
  const now = useNow(500);
  if (endsAt === undefined) return null;
  return Math.max(0, Math.ceil((endsAt - now) / 1000));
}

export function formatClock(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.tagName === 'INPUT' ||
    target.tagName === 'TEXTAREA' ||
    target.tagName === 'SELECT' ||
    target.isContentEditable);

/**
 * R = roll, E = end turn, M = move mode, A = attack (pick target / confirm), Esc = step back.
 * Ignored while typing and when the action is not legal.
 */
export function useShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const game = useGame.getState();
      if (e.key === 'Escape') {
        game.cancel();
        return;
      }
      if (isTyping(e.target)) return;
      const view = useSession.getState().view;
      if (!view) return;
      const key = e.key.toLowerCase();
      if (key === 'r' && canRoll(view)) {
        e.preventDefault();
        void game.send({ type: 'turn:roll' });
      } else if (key === 'e' && canEndTurn(view)) {
        e.preventDefault();
        void game.send({ type: 'turn:end' });
      } else if (key === 'm' && canMoveStack(view, game.selection)) {
        e.preventDefault();
        game.setMode(game.mode === 'move' ? null : 'move');
      } else if (key === 'a') {
        const step = attackKeyStep(view, game.selection, game);
        if (step.kind === 'none') return;
        e.preventDefault();
        if (step.kind === 'command') {
          game.setTarget(null);
          void game.send(step.command);
        } else if (step.kind === 'target') {
          game.setMode('attack');
          game.setTarget(step.vertex);
        } else game.setMode(game.mode === 'attack' ? null : 'attack');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}
