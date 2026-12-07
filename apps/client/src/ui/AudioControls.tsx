// Small speaker button (bottom left): music and effects on/off plus volume. Saved in localStorage.
import { useState } from 'react';
import { prefs, setPref } from '../audio';
import { useLang } from '../i18n';

const LABELS = {
  en: { title: 'Sound', music: 'Music', sfx: 'Effects' },
  de: { title: 'Ton', music: 'Musik', sfx: 'Effekte' },
} as const;

export function AudioControls() {
  const lang = useLang((s) => s.lang);
  const l = LABELS[lang === 'de' ? 'de' : 'en'];
  const [open, setOpen] = useState(false);
  const [, bump] = useState(0);
  const set = <K extends keyof typeof prefs>(key: K, value: (typeof prefs)[K]) => {
    setPref(key, value);
    bump((n) => n + 1);
  };
  return (
    <div className="audio-widget">
      <button
        type="button"
        className="audio-btn"
        title={l.title}
        aria-label={l.title}
        onClick={() => setOpen(!open)}
      >
        {prefs.sfxOn || prefs.musicOn ? '🔊' : '🔇'}
      </button>
      {open && (
        <div className="audio-pop">
          <label>
            <input
              type="checkbox"
              checked={prefs.musicOn}
              onChange={(e) => set('musicOn', e.target.checked)}
            />
            🎵 {l.music}
            <input
              type="range"
              min="0"
              max="1"
              step="0.05"
              value={prefs.musicVol}
              aria-label={l.music}
              onChange={(e) => set('musicVol', Number(e.target.value))}
            />
          </label>
          <label>
            <input
              type="checkbox"
              checked={prefs.sfxOn}
              onChange={(e) => set('sfxOn', e.target.checked)}
            />
            🔔 {l.sfx}
            <input
              type="range"
              min="0"
              max="1"
              step="0.05"
              value={prefs.sfxVol}
              aria-label={l.sfx}
              onChange={(e) => set('sfxVol', Number(e.target.value))}
            />
          </label>
        </div>
      )}
    </div>
  );
}
