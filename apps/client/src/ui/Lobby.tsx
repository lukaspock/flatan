// Landing screen: a lively hero with just a name field and two big choices (Create / Join).
// The details of each choice live in a popup, so the first screen stays calm and inviting.
// After that: the room view with invite link, players and settings.
import { MAX_NAME_LENGTH, type RoomInfo } from '@catan/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { t } from '../i18n';
import { joinRoom, leaveRoom, startGame } from '../net/socket';
import { createRoomWithPassword, updateRoomSettings } from '../store/lobby';
import { loadName, saveName, useSession } from '../store/session';
import { toastError, toastInfo } from '../store/toasts';
import { FirstRunOffer } from '../tutorial/FirstRunOffer';
import { useTutorial } from '../tutorial/store';
import { tt } from '../tutorial/text';
import { Dialog } from './Dialog';
import { LangSwitch } from './LangSwitch';
import { initialOf } from './Marker';
import { SettingsForm, defaultDraft, draftFromSettings, draftToSettings } from './SettingsForm';
import { t as ui } from './text';

const codeFromUrl = () =>
  new URLSearchParams(window.location.search).get('room')?.toUpperCase() ?? '';

/** Hex with a sail: the game's little logo. */
function Logo() {
  return (
    <svg className="logo" viewBox="0 0 48 52" width="40" height="44" aria-hidden>
      <path
        d="M24 2 44 13.5v25L24 50 4 38.5v-25z"
        fill="rgba(95,182,171,.16)"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinejoin="round"
      />
      <path d="M24 12v20M24 13c7 3 10 9 10 16H24z" fill="currentColor" opacity=".9" />
      <path d="M13 35c4 3 8 3 11 0s7-3 11 0" fill="none" stroke="currentColor" strokeWidth="2" />
    </svg>
  );
}

/** Full-page backdrop: sky with sun, clouds and birds, layered waves and a boat out at sea. */
function SeaScene() {
  return (
    <div className="scene" aria-hidden>
      <div className="sun" />
      <span className="cloud c1" />
      <span className="cloud c2" />
      <span className="cloud c3" />
      <div className="sea-bg" />
      <span className="bird b1">
        <span>🐦</span>
      </span>
      <span className="bird b2">
        <span>🐦</span>
      </span>
      <div className="wave w1" />
      <span className="boat">⛵</span>
      <span className="boat pirate">
        <span className="pirate-flag">🏴‍☠️</span>
        <span className="pirate-hull">⛵</span>
      </span>
      <div className="wave w2" />
      <div className="wave w3" />
    </div>
  );
}

export function Lobby() {
  const room = useSession((s) => s.room);
  return (
    <main className="screen lobby">
      <SeaScene />
      <div className="lobby-top">
        <span className="brand">
          <Logo />
        </span>
        <div className="lobby-top-tools">
          <LangSwitch />
        </div>
      </div>
      {room ? <RoomView room={room} /> : <EntryForm />}
      {!room && <FirstRunOffer />}
    </main>
  );
}

type Choice = 'create' | 'join' | null;

function EntryForm() {
  const startTutorial = useTutorial((s) => s.start);
  const nameRef = useRef<HTMLInputElement>(null);
  const [name, setName] = useState(loadName());
  const [choice, setChoice] = useState<Choice>(() =>
    codeFromUrl() && loadName().trim() ? 'join' : null,
  );
  const [shake, setShake] = useState(false);
  const close = useCallback(() => setChoice(null), []);

  const open = (next: Exclude<Choice, null>) => {
    if (!name.trim()) {
      toastError(t('lobby.needName'));
      nameRef.current?.focus();
      setShake(true);
      window.setTimeout(() => setShake(false), 500);
      return;
    }
    saveName(name.trim());
    setChoice(next);
  };

  return (
    <div className="entry">
      <div className="hero">
        <h1>{t('app.title')}</h1>
        <p>{ui('lobby.tagline')}</p>
      </div>

      <label className={`name-field ${shake ? 'shake' : ''}`}>
        {t('lobby.name')}
        <span className="name-input">
          <span className="name-badge" aria-hidden>
            {name.trim() ? initialOf(name) : '?'}
          </span>
          <input
            id="lobby-name"
            ref={nameRef}
            value={name}
            maxLength={MAX_NAME_LENGTH}
            placeholder={t('lobby.namePlaceholder')}
            onChange={(e) => setName(e.target.value)}
          />
        </span>
      </label>

      <div className="tiles">
        <button type="button" className="tile tile-create" onClick={() => open('create')}>
          <span className="tile-icon" aria-hidden>
            ⚓
          </span>
          <span className="tile-title">{t('lobby.create')}</span>
          <span className="tile-sub">{ui('lobby.createSub')}</span>
        </button>
        <button type="button" className="tile tile-join" onClick={() => open('join')}>
          <span className="tile-icon" aria-hidden>
            🧭
          </span>
          <span className="tile-title">{t('lobby.join')}</span>
          <span className="tile-sub">{ui('lobby.joinSub')}</span>
        </button>
      </div>

      <button type="button" className="tutorial-link" onClick={startTutorial}>
        <span aria-hidden>🎓</span> {tt('tut.menu.button')}
        <span className="muted"> · {tt('tut.menu.hint')}</span>
      </button>

      {choice === 'create' && <CreateDialog name={name.trim()} onClose={close} />}
      {choice === 'join' && <JoinDialog name={name.trim()} onClose={close} />}
    </div>
  );
}

function CreateDialog({ name, onClose }: { name: string; onClose: () => void }) {
  const [draft, setDraft] = useState(defaultDraft);
  const [busy, setBusy] = useState(false);

  const onCreate = async () => {
    const parsed = draftToSettings(draft);
    if (!parsed.ok) return toastError(parsed.error);
    setBusy(true);
    await createRoomWithPassword(name, parsed.settings, draft.password || undefined);
    setBusy(false);
  };

  return (
    <Dialog titleId="create-title" onClose={onClose} className="entry-modal">
      <h2 id="create-title">{ui('lobby.createTitle')}</h2>
      <p className="card-lead">{ui('lobby.createLead')}</p>
      <SettingsForm draft={draft} onChange={setDraft} passwordMode="edit" />
      <div className="modal-actions">
        <button type="button" onClick={onClose}>
          {ui('ui.cancel')}
        </button>
        <button type="button" className="primary" disabled={busy} onClick={() => void onCreate()}>
          {ui('lobby.createGo')}
        </button>
      </div>
    </Dialog>
  );
}

function JoinDialog({ name, onClose }: { name: string; onClose: () => void }) {
  const [code, setCode] = useState(codeFromUrl());
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);

  const onJoin = async () => {
    if (code.trim().length !== 6) return toastError(t('lobby.needCode'));
    setBusy(true);
    await joinRoom(code.trim().toUpperCase(), name, password || undefined);
    setBusy(false);
  };

  return (
    <Dialog titleId="join-title" onClose={onClose} className="entry-modal">
      <h2 id="join-title">{ui('lobby.joinTitle')}</h2>
      <p className="card-lead">{ui('lobby.joinLead')}</p>
      <label>
        {t('lobby.code')}
        <input
          className="code-input"
          data-autofocus
          value={code}
          maxLength={6}
          placeholder={t('lobby.codePlaceholder')}
          onChange={(e) => setCode(e.target.value.toUpperCase())}
          onKeyDown={(e) => e.key === 'Enter' && void onJoin()}
        />
      </label>
      <label>
        {ui('set.password')}
        <input
          type="password"
          autoComplete="off"
          maxLength={64}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && void onJoin()}
        />
      </label>
      <div className="modal-actions">
        <button type="button" onClick={onClose}>
          {ui('ui.cancel')}
        </button>
        <button type="button" className="primary" disabled={busy} onClick={() => void onJoin()}>
          {ui('lobby.joinGo')}
        </button>
      </div>
    </Dialog>
  );
}

function RoomView({ room }: { room: RoomInfo }) {
  const myId = useSession((s) => s.identity?.playerId);
  const inviteLink = `${window.location.origin}/?room=${room.code}`;
  const iAmHost = room.hostId === myId;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(inviteLink);
      toastInfo(t('lobby.copied'));
    } catch {
      toastError(t('lobby.copyFailed')); // clipboard needs https; plain http on a LAN can fail
    }
  };

  return (
    <section className="card room">
      <div className="room-head">
        <div>
          <span className="label">{t('lobby.room')}</span>
          <span className="code">{room.code}</span>
        </div>
      </div>

      <div className="room-grid">
        <div className="stack-fields">
          <h3>
            {t('lobby.players')} ({room.players.length}/{room.settings.maxPlayers})
          </h3>
          <ul className="players">
            {room.players.map((p) => (
              <li key={p.id} className={p.connected ? '' : 'offline'}>
                <span className="swatch" style={{ background: p.colour }} aria-hidden>
                  {initialOf(p.name)}
                </span>
                <span className="pname">{p.name}</span>
                {p.isHost && <span className="tag">{t('lobby.host')}</span>}
                {p.id === myId && <span className="tag">{t('lobby.you')}</span>}
                {!p.connected && <span className="tag">{t('lobby.offline')}</span>}
              </li>
            ))}
          </ul>
        </div>

        <div className="stack-fields">
          <label>
            {t('lobby.invite')}
            <div className="row">
              <input readOnly value={inviteLink} onFocus={(e) => e.currentTarget.select()} />
              <button onClick={copy}>{t('lobby.copy')}</button>
            </div>
          </label>
          <details className="settings-details" open>
            <summary>{ui('set.title')}</summary>
            <HostSettings room={room} iAmHost={iAmHost} />
          </details>
        </div>
      </div>

      <div className="room-actions">
        {iAmHost ? (
          <button className="primary" onClick={() => void startGame()}>
            {t('lobby.start')}
          </button>
        ) : (
          <p className="muted">{t('lobby.waitHost')}</p>
        )}
        <button onClick={() => void leaveRoom()}>{t('lobby.leave')}</button>
      </div>
    </section>
  );
}

function HostSettings({ room, iAmHost }: { room: RoomInfo; iAmHost: boolean }) {
  const [draft, setDraft] = useState(() => draftFromSettings(room.settings));
  const [syncedTo, setSyncedTo] = useState(room.settings);
  const [saved, setSaved] = useState(false);
  // When the server sends new settings (for example after our own save), show them.
  if (room.settings !== syncedTo) {
    setSyncedTo(room.settings);
    setDraft(draftFromSettings(room.settings));
  }

  // Host changes are saved automatically a moment after the last edit (no Save button).
  useEffect(() => {
    if (!iAmHost) return;
    const parsed = draftToSettings(draft);
    if (!parsed.ok) return;
    const cur = room.settings;
    const next = parsed.settings;
    if (
      next.maxPlayers === cur.maxPlayers &&
      next.vpTarget === cur.vpTarget &&
      next.turnSeconds === cur.turnSeconds &&
      next.fog === cur.fog
    )
      return;
    const timer = window.setTimeout(() => {
      void updateRoomSettings(next).then((res) => {
        if (res.ok) {
          setSaved(true);
          window.setTimeout(() => setSaved(false), 1600);
        }
      });
    }, 500);
    return () => window.clearTimeout(timer);
  }, [draft, iAmHost, room.settings]);

  return (
    <div className="settings-block">
      <SettingsForm
        draft={draft}
        onChange={setDraft}
        passwordMode="readonly"
        hasPassword={room.hasPassword}
        readOnly={!iAmHost}
      />
      {iAmHost ? (
        <p className={`autosave small ${saved ? 'is-on' : ''}`} aria-live="polite">
          {saved ? ui('set.saved') : ui('set.auto')}
        </p>
      ) : (
        <p className="muted small">{ui('set.readOnly')}</p>
      )}
    </div>
  );
}
