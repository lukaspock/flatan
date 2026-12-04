import { t } from '../i18n';
import { useToasts } from '../store/toasts';
import { leaveGhostRef } from './useLeaveGhost';

export function Toasts() {
  const { toasts, dismiss } = useToasts();
  return (
    <div className="toasts" aria-live="polite">
      {toasts.map((toast) => (
        <button
          key={toast.id}
          ref={leaveGhostRef}
          className={`toast toast-${toast.kind}`}
          onClick={() => dismiss(toast.id)}
          title={t('toast.dismiss')}
        >
          {toast.text}
        </button>
      ))}
    </div>
  );
}
