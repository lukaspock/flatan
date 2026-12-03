// Small (i) button: hover or focus shows the text, click pins it open (click again, Esc or a click
// elsewhere closes it). The bubble is position: fixed so scrolling side panels never clip it.
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { t } from './text';

const WIDTH = 248;

export function InfoTip({
  text,
  children,
  label,
}: {
  text?: string;
  children?: ReactNode;
  label?: string;
}) {
  const [hover, setHover] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [pos, setPos] = useState<{ left: number; top?: number; bottom?: number } | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const id = useId();
  const open = hover || pinned;

  useLayoutEffect(() => {
    if (!open || !btn.current) return;
    const r = btn.current.getBoundingClientRect();
    const left = Math.min(
      Math.max(8, r.left + r.width / 2 - WIDTH / 2),
      window.innerWidth - WIDTH - 8,
    );
    setPos(
      r.bottom + 180 > window.innerHeight
        ? { left, bottom: window.innerHeight - r.top + 8 }
        : { left, top: r.bottom + 8 },
    );
  }, [open]);

  useEffect(() => {
    if (!pinned) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setPinned(false);
      }
    };
    const onDown = (e: PointerEvent) => {
      if (!btn.current?.parentElement?.contains(e.target as Node)) setPinned(false);
    };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('pointerdown', onDown);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('pointerdown', onDown);
    };
  }, [pinned]);

  return (
    <span className="info" onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}>
      <button
        ref={btn}
        type="button"
        className="info-btn"
        aria-label={label ?? t('ui.info')}
        aria-expanded={open}
        aria-describedby={open ? id : undefined}
        onFocus={() => setHover(true)}
        onBlur={() => setHover(false)}
        onClick={() => setPinned((p) => !p)}
      >
        i
      </button>
      {open && pos && (
        <span
          role="tooltip"
          id={id}
          className={`info-pop ${pinned ? 'is-pinned' : ''}`}
          style={{ ...pos, width: WIDTH }}
        >
          {children ?? text}
        </span>
      )}
    </span>
  );
}
