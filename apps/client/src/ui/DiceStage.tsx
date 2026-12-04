// Mario-Party-style dice: in the roll phase the active player sees a big "Roll dice" button in the
// middle of the board (it rolls by itself after AUTO_ROLL_SECONDS); once the dice are thrown, both
// dice are shown big in the middle for everybody, then fade away.
import { useEffect, useRef, useState } from 'react';
import { useGame } from '../store/game';
import { useSession } from '../store/session';
import { useTutorial } from '../tutorial/store';
import { canRoll } from './derive';
import { t } from './text';
import { leaveGhostRef } from './useLeaveGhost';

export const AUTO_ROLL_SECONDS = 5;
const SHOW_MS = 3100;
const PIPS = ['', '⚀', '⚁', '⚂', '⚃', '⚄', '⚅'];

type Roll = { dice: [number, number]; total: number };

export function DiceStage() {
  const view = useSession((s) => s.view);
  const send = useGame((s) => s.send);
  const inFlight = useGame((s) => s.inFlight);
  const tutorial = useTutorial((s) => s.active);
  const [shown, setShown] = useState<Roll | null>(null);
  const prevPhase = useRef<string | null>(null);

  const rollable = !!view && canRoll(view);

  // show the result once the phase leaves "roll" (everybody sees it, not only the roller)
  const phase = view?.turn.phase ?? null;
  const last = view?.turn.lastRoll;
  useEffect(() => {
    const was = prevPhase.current;
    prevPhase.current = phase;
    if (was === 'roll' && phase !== 'roll' && last) {
      setShown({ dice: [last.dice[0], last.dice[1]], total: last.total });
      const id = window.setTimeout(() => setShown(null), SHOW_MS);
      return () => window.clearTimeout(id);
    }
  }, [phase, last]);

  if (!view) return null;

  if (rollable) {
    return (
      <div ref={leaveGhostRef} className="dice-stage" role="group" aria-label={t('act.roll')}>
        <div className="dice-big dice-idle" aria-hidden>
          <span>{PIPS[5]}</span>
          <span>{PIPS[2]}</span>
        </div>
        <button
          className="primary dice-roll"
          disabled={inFlight > 0}
          title={t('tip.roll')}
          onClick={() => void send({ type: 'turn:roll' })}
        >
          {t('act.roll')} <kbd>R</kbd>
        </button>
        {!tutorial && <AutoRoll />}
      </div>
    );
  }

  if (shown) {
    return (
      <div className="dice-stage dice-result" role="status" aria-live="polite">
        <div className="dice-big" aria-hidden>
          <Tumble final={shown.dice[0]} />
          <Tumble final={shown.dice[1]} delay={1} />
        </div>
        <strong className="dice-total">{shown.total}</strong>
      </div>
    );
  }
  return null;
}

/** Counts down and throws the dice by itself; mounted only while the roll is due. */
function AutoRoll() {
  const [left, setLeft] = useState(AUTO_ROLL_SECONDS);
  useEffect(() => {
    const end = Date.now() + AUTO_ROLL_SECONDS * 1000;
    const id = window.setInterval(() => {
      const s = Math.max(0, Math.ceil((end - Date.now()) / 1000));
      setLeft(s);
      if (s <= 0) {
        window.clearInterval(id);
        void useGame.getState().send({ type: 'turn:roll' });
      }
    }, 200);
    return () => window.clearInterval(id);
  }, []);
  return <span className="dice-count">{t('dice.auto', { s: left })}</span>;
}

/** A die that tumbles through random faces, slows down and lands on the real one. */
function Tumble({ final, delay = 0 }: { final: number; delay?: number }) {
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  const [face, setFace] = useState(() => (reduced ? final : 1 + Math.floor(Math.random() * 6)));
  useEffect(() => {
    if (reduced) return;
    let n = 0;
    let timer = 0;
    const step = () => {
      n += 1;
      const wait = 55 + n * 14; // slows down towards the end
      if (wait > 190) {
        setFace(final);
        return;
      }
      setFace(1 + Math.floor(Math.random() * 6));
      timer = window.setTimeout(step, wait);
    };
    timer = window.setTimeout(step, delay * 120);
    return () => window.clearTimeout(timer);
  }, [final, delay, reduced]);
  return <span className={face === final ? 'die die-landed' : 'die die-tumble'}>{PIPS[face]}</span>;
}
