// Lobby: name, create room, join by code, invite link, player list with colours.
import { MAX_NAME_LENGTH, PLAYER_COLOURS, type RoomInfo } from '@catan/shared';
import { useState } from 'react';
import { t } from '../i18n';
import { createRoom, joinRoom, leaveRoom, startGame } from '../net/socket';
import { loadName, saveName, useSession } from '../store/session';
import { toastError, toastInfo } from '../store/toasts';

/** Shapes next to colours so players are distinguishable without colour vision (Plan 12.3). */
const SHAPES = ['●', '■', '▲', '◆', '★', '✚', '⬟', '⬢'];
export const shapeFor = (colour: string) =>
  SHAPES[Math.max(0, PLAYER_COLOURS.indexOf(colour as never))];

const codeFromUrl = () =>
  new URLSearchParams(window.location.search).get('room')?.toUpperCase() ?? '';

export function Lobby() {
  const room = useSession((s) => s.room);
  return (
    <main className="screen lobby">
      <h1>{t('app.title')}</h1>
      {room ? <RoomView room={room} /> : <EntryForm />}
    </main>
  );
}

function EntryForm() {
  const [name, setName] = useState(loadName());
  const [code, setCode] = useState(codeFromUrl());
  const [maxPlayers, setMaxPlayers] = useState(4);
  const [busy, setBusy] = useState(false);

  const withName = async (action: () => Promise<unknown>) => {
    const trimmed = name.trim();
    if (!trimmed) return toastError(t('lobby.needName'));
    saveName(trimmed);
    setBusy(true);
    await action();
    setBusy(false);
  };

  const onCreate = () => withName(() => createRoom(name.trim(), { maxPlayers }));
  const onJoin = () => {
    if (code.trim().length !== 6) return toastError(t('lobby.needCode'));
    return withName(() => joinRoom(code.trim().toUpperCase(), name.trim()));
  };

  return (
    <section className="card">
      <label>
        {t('lobby.name')}
        <input
          value={name}
          maxLength={MAX_NAME_LENGTH}
          placeholder={t('lobby.namePlaceholder')}
          onChange={(e) => setName(e.target.value)}
        />
      </label>

      <div className="row">
        <label>
          {t('lobby.maxPlayers')}
          <select value={maxPlayers} onChange={(e) => setMaxPlayers(Number(e.target.value))}>
            {[2, 3, 4, 5, 6, 7, 8].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
        <button className="primary" disabled={busy} onClick={onCreate}>
          {t('lobby.create')}
        </button>
      </div>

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
        Room <span className="code">{room.code}</span>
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
