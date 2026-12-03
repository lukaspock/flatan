// Language switcher (English / Deutsch), saved in localStorage by the lang store.
import { LANGS, useLang, type Lang } from '../i18n';
import { t } from '../i18n';

export function LangSwitch() {
  const lang = useLang((s) => s.lang);
  const setLang = useLang((s) => s.setLang);
  return (
    <label className="lang-switch">
      <span className="sr-only">{t('lang.label')}</span>
      <select
        value={lang}
        aria-label={t('lang.label')}
        title={t('lang.label')}
        onChange={(e) => setLang(e.target.value as Lang)}
      >
        {LANGS.map((l) => (
          <option key={l} value={l}>
            🌐 {t(`lang.${l}`)}
          </option>
        ))}
      </select>
    </label>
  );
}
