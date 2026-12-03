import { useEffect, useState } from 'react';
import './banner.css';
import { t } from '../i18n';
import { useNet } from '../store/net';
import { useSession } from '../store/session';

/** After this many seconds without a connection we assume the (free) server is waking up. */
const WAKING_AFTER_S = 3;

/** Seconds since the connection was last up (0 while connected). */
function useSecondsOffline(connected: boolean): number {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    if (connected) return;
    const started = Date.now();
    const timer = setInterval(() => setSeconds(Math.floor((Date.now() - started) / 1000)), 1000);
    return () => {
      clearInterval(timer);
      setSeconds(0);
    };
  }, [connected]);
  return seconds;
}

export function ConnectionBanner() {
  const status = useNet((s) => s.status);
  const offline = useSession((s) => s.offline); // the tutorial needs no server
  const seconds = useSecondsOffline(status === 'connected');
  if (status === 'connected' || offline) return null;

  // Long first connection: a friendly card with a spinner instead of a thin error line.
  if (status === 'connecting' && seconds >= WAKING_AFTER_S) {
    return (
      <div className="wakeup" role="status" aria-live="polite">
        <div className="wakeup-card">
          <div className="wakeup-spinner" aria-hidden="true" />
          <strong>{t('net.waking')}</strong>
          <p>{t('net.wakingHint', { s: seconds })}</p>
        </div>
      </div>
    );
  }
  const text = status === 'connecting' ? t('net.connecting') : t('net.lost');
  return (
    <div className="banner" role="alert">
      {text}
    </div>
  );
}
