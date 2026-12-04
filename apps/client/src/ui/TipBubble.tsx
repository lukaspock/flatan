// The little dark box of InfoTip / HoverTip. Its own component so it can fade out when it goes.
import { useRef, type CSSProperties, type ReactNode } from 'react';
import { useLeaveGhost } from './useLeaveGhost';

export function TipBubble({
  id,
  className = '',
  style,
  children,
}: {
  id: string;
  className?: string;
  style: CSSProperties;
  children: ReactNode;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  useLeaveGhost(ref);
  return (
    <span ref={ref} role="tooltip" id={id} className={`info-pop ${className}`} style={style}>
      {children}
    </span>
  );
}
