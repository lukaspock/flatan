import './banner.css';
import { t } from '../i18n';
import { useNet } from '../store/net';

export function ConnectionBanner() {
  const status = useNet((s) => s.status);
  if (status === 'connected') return null;
  const text = status === 'connecting' ? t('net.connecting') : t('net.lost');
  return (
    <div className="banner" role="alert">
      {text}
    </div>
  );
}
