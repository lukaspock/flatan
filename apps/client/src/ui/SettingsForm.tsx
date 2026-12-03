// Room settings form (max players, VP target, turn timer, fog, password). The map seed is
// deliberately not shown anywhere: the server picks it and keeps it secret (it would reveal the dice).
// Used in the lobby when creating a room and, for the host, while waiting for players
// (wired to room:settings). The password can only be set when the room is created.
import { DEFAULT_SETTINGS, settingsSchema, type Settings } from '@catan/shared';
import { useId } from 'react';
import { t } from './text';

export interface SettingsDraft {
  maxPlayers: number;
  vpTarget: number;
  turnSeconds: number;
  fog: boolean;
  password: string;
}

export const defaultDraft = (): SettingsDraft => ({
  maxPlayers: DEFAULT_SETTINGS.maxPlayers,
  vpTarget: DEFAULT_SETTINGS.vpTarget,
  turnSeconds: DEFAULT_SETTINGS.turnSeconds,
  fog: DEFAULT_SETTINGS.fog,
  password: '',
});

export const draftFromSettings = (s: Settings): SettingsDraft => ({
  maxPlayers: s.maxPlayers,
  vpTarget: s.vpTarget,
  turnSeconds: s.turnSeconds,
  fog: s.fog,
  password: '',
});

/** Validate the draft with the same zod schema the server uses; the error is plain language. */
export function draftToSettings(
  draft: SettingsDraft,
): { ok: true; settings: Settings } | { ok: false; error: string } {
  const parsed = settingsSchema.safeParse({
    maxPlayers: draft.maxPlayers,
    vpTarget: draft.vpTarget,
    turnSeconds: draft.turnSeconds,
    fog: draft.fog,
  });
  if (!parsed.success) {
    return { ok: false, error: t('set.badNumber') };
  }
  return { ok: true, settings: parsed.data };
}

interface Props {
  draft: SettingsDraft;
  onChange: (next: SettingsDraft) => void;
  /** Show the password field (create mode) or the "has password" note (host edit mode). */
  passwordMode: 'edit' | 'readonly';
  hasPassword?: boolean;
  readOnly?: boolean;
}

/** Number input with our own − / + buttons (the browser's tiny spinners are hidden in CSS). */
function NumberField({
  label,
  hint,
  value,
  min,
  max,
  onChange,
}: {
  label: string;
  hint?: string;
  value: number;
  min: number;
  max: number;
  onChange: (n: number) => void;
}) {
  const id = useId();
  const clamp = (n: number) => Math.min(max, Math.max(min, n));
  const step = (d: number) => onChange(clamp(value + d));
  return (
    <div className="field">
      <span className="field-label" id={id}>
        {label}
      </span>
      <div className="stepper-input">
        <button
          type="button"
          tabIndex={-1}
          aria-label={`${label} −`}
          disabled={value <= min}
          onClick={() => step(-1)}
        >
          −
        </button>
        <input
          type="number"
          inputMode="numeric"
          aria-labelledby={id}
          min={min}
          max={max}
          value={value}
          onChange={(e) => onChange(e.target.value === '' ? 0 : Number(e.target.value))}
        />
        <button
          type="button"
          tabIndex={-1}
          aria-label={`${label} +`}
          disabled={value >= max}
          onClick={() => step(1)}
        >
          +
        </button>
      </div>
      {hint && <span className="field-hint">{hint}</span>}
    </div>
  );
}

export function SettingsForm({ draft, onChange, passwordMode, hasPassword, readOnly }: Props) {
  const set = <K extends keyof SettingsDraft>(key: K, value: SettingsDraft[K]) =>
    onChange({ ...draft, [key]: value });

  return (
    <fieldset className="settings" disabled={readOnly}>
      <legend>{t('set.title')}</legend>
      <div className="settings-grid">
        <label className="field">
          <span className="field-label">{t('set.maxPlayers')}</span>
          <select
            value={draft.maxPlayers}
            onChange={(e) => set('maxPlayers', Number(e.target.value))}
          >
            {[2, 3, 4, 5, 6, 7, 8].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <NumberField
          label={t('set.vpTarget')}
          value={draft.vpTarget}
          min={3}
          max={30}
          onChange={(n) => set('vpTarget', n)}
        />
        <NumberField
          label={t('set.turnSeconds')}
          hint={t('set.turnHint')}
          value={draft.turnSeconds}
          min={0}
          max={600}
          onChange={(n) => set('turnSeconds', n)}
        />
        <label className="check-field">
          <input
            type="checkbox"
            checked={draft.fog}
            onChange={(e) => set('fog', e.target.checked)}
          />
          <span className="check-box" aria-hidden />
          {t('set.fog')}
        </label>
        {passwordMode === 'edit' ? (
          <label className="field wide">
            <span className="field-label">{t('set.password')}</span>
            <input
              type="password"
              autoComplete="new-password"
              maxLength={64}
              value={draft.password}
              placeholder={t('set.passwordHint')}
              onChange={(e) => set('password', e.target.value)}
            />
          </label>
        ) : (
          hasPassword && <p className="muted small">{t('set.hasPassword')}</p>
        )}
      </div>
    </fieldset>
  );
}
