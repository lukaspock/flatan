// Modal shell shared by the help windows and the tutorial dialogs: focus moves into the dialog,
// Tab stays inside, Esc closes it and focus returns to whatever opened it.
import { useEffect, useRef, type ReactNode } from 'react';
import { useLeaveGhost } from './useLeaveGhost';

export function Dialog({
  titleId,
  onClose,
  children,
  wide,
  className,
}: {
  titleId: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
  className?: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const backdrop = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    (
      box.current?.querySelector<HTMLElement>('[data-autofocus]') ??
      box.current?.querySelector<HTMLElement>('button.primary, button')
    )?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      } else if (e.key === 'Tab' && box.current) {
        // keep Tab inside the dialog
        const items = [
          ...box.current.querySelectorAll<HTMLElement>('button, [href], input, select'),
        ].filter((el) => !el.hasAttribute('disabled'));
        const first = items[0];
        const last = items[items.length - 1];
        if (!first || !last) return;
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      opener?.focus?.();
    };
  }, [onClose]);
  useLeaveGhost(backdrop);
  return (
    <div ref={backdrop} className="modal-backdrop">
      <div
        ref={box}
        className={`modal help-modal${wide ? ' help-wide' : ''}${className ? ` ${className}` : ''}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        {children}
      </div>
    </div>
  );
}
