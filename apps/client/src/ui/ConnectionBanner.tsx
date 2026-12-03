import './banner.css';
import { t } from '../i18n';
import { useNet } from '../store/net';
import { useSession } from '../store/session';

export function ConnectionBanner() {
  const status = useNet((s) => s.status);
  const offline = useSession((s) => s.offline); // the tutorial needs no server
  if (status === 'connected' || offline) return null;
  const text = status === 'connecting' ? t('net.connecting') : t('net.lost');
  return (
    <div className="banner" role="alert">
      {text}
    </div>
  );
}
