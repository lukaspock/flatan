// Wraps something and shows an explanation box when the mouse is over it (or it has keyboard focus).
// Same bubble as InfoTip (position: fixed, so scrolling side panels never clip it).
import { useId, useRef, useState, type ReactNode } from 'react';

import { TipBubble } from './TipBubble';

const WIDTH = 248;

export function HoverTip({ text, children }: { text: string; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top?: number; bottom?: number } | null>(null);
  const id = useId();

  const show = () => {
    const r = box.current?.getBoundingClientRect();
    if (!r) return;
    const left = Math.min(
      Math.max(8, r.left + r.width / 2 - WIDTH / 2),
      window.innerWidth - WIDTH - 8,
    );
    setPos(
      r.bottom + 180 > window.innerHeight
        ? { left, bottom: window.innerHeight - r.top + 8 }
        : { left, top: r.bottom + 8 },
    );
  };

  return (
    <div
      ref={box}
      className="hover-tip"
      onMouseEnter={show}
      onMouseLeave={() => setPos(null)}
      onFocus={show}
      onBlur={() => setPos(null)}
      aria-describedby={pos ? id : undefined}
    >
      {children}
      {pos && (
        <TipBubble id={id} style={{ ...pos, width: WIDTH }}>
          {text}
        </TipBubble>
      )}
    </div>
  );
}
