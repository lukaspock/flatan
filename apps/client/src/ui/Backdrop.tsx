// Dimmed full-screen layer for the simple modals; fades out when it goes (see useLeaveGhost).
import { useRef, type ReactNode } from 'react';
import { useLeaveGhost } from './useLeaveGhost';

export function Backdrop({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useLeaveGhost(ref);
  return (
    <div ref={ref} className="modal-backdrop">
      {children}
    </div>
  );
}
