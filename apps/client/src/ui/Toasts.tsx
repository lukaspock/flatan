import { useToasts } from '../store/toasts';

export function Toasts() {
  const { toasts, dismiss } = useToasts();
  return (
    <div className="toasts" aria-live="polite">
      {toasts.map((toast) => (
        <button
          key={toast.id}
          className={`toast toast-${toast.kind}`}
          onClick={() => dismiss(toast.id)}
          title="Click to dismiss"
        >
          {toast.text}
        </button>
      ))}
    </div>
  );
}
