// Lobby: name, create room, join by code, invite link, player list with colours.
import { MAX_NAME_LENGTH, PLAYER_COLOURS, type RoomInfo } from '@catan/shared';
import { useState } from 'react';
import { t } from '../i18n';
import { joinRoom, leaveRoom, startGame } from '../net/socket';
import { createRoomWithPassword, updateRoomSettings } from '../store/lobby';
import { loadName, saveName, useSession } from '../store/session';
import { toastError, toastInfo } from '../store/toasts';
import { FirstRunOffer } from '../tutorial/FirstRunOffer';
import { useTutorial } from '../tutorial/store';
import { tt } from '../tutorial/text';
import { LangSwitch } from './LangSwitch';
import { SettingsForm, defaultDraft, draftFromSettings, draftToSettings } from './SettingsForm';
import { t as ui } from './text';

/** Shapes next to colours so players are distinguishable without colour vision (Plan 12.3). */
const SHAPES = ['●', '■', '▲', '◆', '★', '✚', '⬟', '⬢'];
export const shapeFor = (colour: string) =>
  SHAPES[Math.max(0, PLAYER_COLOURS.indexOf(colour as never))];

const codeFromUrl = () =>
  new URLSearchParams(window.location.search).get('room')?.toUpperCase() ?? '';

export function Lobby() {
  const room = useSession((s) => s.room);
  const startTutorial = useTutorial((s) => s.start);
  return (
    <main className="screen lobby">
      <div className="lobby-top">
        <h1>{t('app.title')}</h1>
        <div className="lobby-top-tools">
          <button type="button" title={tt('tut.menu.hint')} onClick={startTutorial}>
            {tt('tut.menu.button')}
          </button>
          <LangSwitch />
        </div>
      </div>
      {room ? <RoomView room={room} /> : <EntryForm />}
      {!room && <FirstRunOffer />}
    </main>
  );
}

function EntryForm() {
  const [name, setName] = useState(loadName());
  const [code, setCode] = useState(codeFromUrl());
  const [draft, setDraft] = useState(defaultDraft);
  const [joinPassword, setJoinPassword] = useState('');
  const [busy, setBusy] = useState(false);

  const withName = async (action: () => Promise<unknown>) => {
    const trimmed = name.trim();
    if (!trimmed) return toastError(t('lobby.needName'));
    saveName(trimmed);
    setBusy(true);
    await action();
    setBusy(false);
  };

  const onCreate = () => {
    const parsed = draftToSettings(draft);
    if (!parsed.ok) return toastError(parsed.error);
    return withName(() =>
      createRoomWithPassword(name.trim(), parsed.settings, draft.password || undefined),
    );
  };
  const onJoin = () => {
    if (code.trim().length !== 6) return toastError(t('lobby.needCode'));
    return withName(() =>
      joinRoom(code.trim().toUpperCase(), name.trim(), joinPassword || undefined),
    );
  };

  return (
    <section className="card">
      <label>
        {t('lobby.name')}
        <input
          id="lobby-name"
          value={name}
          maxLength={MAX_NAME_LENGTH}
          placeholder={t('lobby.namePlaceholder')}
          onChange={(e) => setName(e.target.value)}
        />
      </label>

      <SettingsForm draft={draft} onChange={setDraft} passwordMode="edit" />
      <button className="primary" disabled={busy} onClick={onCreate}>
        {t('lobby.create')}
      </button>

      <hr />

      <div className="row">
        <label>
          {t('lobby.code')}
          <input
            value={code}
            maxLength={6}
            placeholder={t('lobby.codePlaceholder')}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
          />
        </label>
        <label>
          {ui('set.password')}
          <input
            type="password"
            autoComplete="off"
            maxLength={64}
            value={joinPassword}
            onChange={(e) => setJoinPassword(e.target.value)}
          />
        </label>
        <button disabled={busy} onClick={onJoin}>
          {t('lobby.join')}
        </button>
      </div>
    </section>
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
    <section className="card">
      <h2>
        {t('lobby.room')} <span className="code">{room.code}</span>
      </h2>

      <label>
        {t('lobby.invite')}
        <div className="row">
          <input readOnly value={inviteLink} onFocus={(e) => e.currentTarget.select()} />
          <button onClick={copy}>{t('lobby.copy')}</button>
        </div>
      </label>

      <h3>
        {t('lobby.players')} ({room.players.length}/{room.settings.maxPlayers})
      </h3>
      <ul className="players">
        {room.players.map((p) => (
          <li key={p.id} className={p.connected ? '' : 'offline'}>
            <span className="swatch" style={{ background: p.colour }} aria-hidden>
              {shapeFor(p.colour)}
            </span>
            <span className="pname">{p.name}</span>
            {p.isHost && <span className="tag">{t('lobby.host')}</span>}
            {p.id === myId && <span className="tag">{t('lobby.you')}</span>}
            {!p.connected && <span className="tag">{t('lobby.offline')}</span>}
          </li>
        ))}
      </ul>

      <HostSettings room={room} iAmHost={iAmHost} />

      <div className="row">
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
  // When the server sends new settings (for example after our own save), show them.
  if (room.settings !== syncedTo) {
    setSyncedTo(room.settings);
    setDraft(draftFromSettings(room.settings));
  }

  const save = async () => {
    const parsed = draftToSettings(draft);
    if (!parsed.ok) return toastError(parsed.error);
    const res = await updateRoomSettings(parsed.settings);
    if (res.ok) toastInfo(ui('set.saved'));
  };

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
        <button onClick={() => void save()}>{ui('set.apply')}</button>
      ) : (
        <p className="muted small">{ui('set.readOnly')}</p>
      )}
    </div>
  );
}
