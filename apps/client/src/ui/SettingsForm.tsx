// Room settings form (max players, seed, VP target, turn timer, fog, password).
// Used in the lobby when creating a room and, for the host, while waiting for players
// (wired to room:settings). The password can only be set when the room is created.
import { DEFAULT_SETTINGS, settingsSchema, type Settings } from '@catan/shared';
import { t } from './text';

export interface SettingsDraft {
  maxPlayers: number;
  seed: string;
  vpTarget: number;
  turnSeconds: number;
  fog: boolean;
  password: string;
}

export const defaultDraft = (): SettingsDraft => ({
  maxPlayers: DEFAULT_SETTINGS.maxPlayers,
  seed: '',
  vpTarget: DEFAULT_SETTINGS.vpTarget,
  turnSeconds: DEFAULT_SETTINGS.turnSeconds,
  fog: DEFAULT_SETTINGS.fog,
  password: '',
});

export const draftFromSettings = (s: Settings): SettingsDraft => ({
  maxPlayers: s.maxPlayers,
  seed: s.seed === undefined ? '' : String(s.seed),
  vpTarget: s.vpTarget,
  turnSeconds: s.turnSeconds,
  fog: s.fog,
  password: '',
});

/** Validate the draft with the same zod schema the server uses; the error is plain language. */
export function draftToSettings(
  draft: SettingsDraft,
): { ok: true; settings: Settings } | { ok: false; error: string } {
  const seedText = draft.seed.trim();
  let seed: number | undefined;
  if (seedText !== '') {
    if (!/^\d+$/.test(seedText)) return { ok: false, error: t('set.badSeed') };
    seed = Number(seedText);
  }
  const parsed = settingsSchema.safeParse({
    maxPlayers: draft.maxPlayers,
    seed,
    vpTarget: draft.vpTarget,
    turnSeconds: draft.turnSeconds,
    fog: draft.fog,
  });
  if (!parsed.success) {
    const field = parsed.error.issues[0]?.path[0];
    return { ok: false, error: field === 'seed' ? t('set.badSeed') : t('set.badNumber') };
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

export function SettingsForm({ draft, onChange, passwordMode, hasPassword, readOnly }: Props) {
  const set = <K extends keyof SettingsDraft>(key: K, value: SettingsDraft[K]) =>
    onChange({ ...draft, [key]: value });
  const num = (text: string) => (text === '' ? 0 : Number(text));

  return (
    <fieldset className="settings" disabled={readOnly}>
      <legend>{t('set.title')}</legend>
      <div className="settings-grid">
        <label>
          {t('set.maxPlayers')}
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
        <label>
          {t('set.vpTarget')}
          <input
            type="number"
            min={3}
            max={30}
            value={draft.vpTarget}
            onChange={(e) => set('vpTarget', num(e.target.value))}
          />
        </label>
        <label>
          {t('set.turnSeconds')}
          <input
            type="number"
            min={0}
            max={600}
            value={draft.turnSeconds}
            onChange={(e) => set('turnSeconds', num(e.target.value))}
          />
          <span className="small">{t('set.turnHint')}</span>
        </label>
        <label>
          {t('set.seed')}
          <input
            inputMode="numeric"
            value={draft.seed}
            placeholder={t('set.seedHint')}
            onChange={(e) => set('seed', e.target.value)}
          />
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={draft.fog}
            onChange={(e) => set('fog', e.target.checked)}
          />
          {t('set.fog')}
        </label>
        {passwordMode === 'edit' ? (
          <label>
            {t('set.password')}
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
