// Event log and chat. Only entries that are present in the view are shown (the server already
// filtered them by fog). Chat messages arrive as log entries of kind "chat".
// The dock lives in the left column and is collapsed by default (the choice is remembered).
import { MAX_CHAT_LENGTH, type LogEntry } from '@catan/shared';
import { useEffect, useRef, useState } from 'react';
import { useGame } from '../store/game';
import { useSession } from '../store/session';
import { combatOutcome, isCombatEntry } from './combat';
import { t } from './text';
import { translateServerText as tr } from '../i18n.serverText';

const isChat = (e: LogEntry) => e.kind === 'chat';
const OPEN_KEY = 'catan.logOpen';

function readOpen(): boolean {
  try {
    return localStorage.getItem(OPEN_KEY) === '1';
  } catch {
    return false;
  }
}

function Lines({ entries, empty }: { entries: LogEntry[]; empty: string }) {
  const end = useRef<HTMLLIElement>(null);
  const view = useSession((s) => s.view);
  useEffect(() => {
    end.current?.scrollIntoView?.({ block: 'end' });
  }, [entries.length]);
  return (
    <ul className="log-lines">
      {entries.length === 0 && <li className="muted">{empty}</li>}
      {entries.map((e) => (
        <li
          key={e.id}
          className={`log-${e.kind}${view && isCombatEntry(e) ? ` log-combat log-${combatOutcome(e, view)}` : ''}`}
        >
          {tr(e.text)}
        </li>
      ))}
      <li ref={end} aria-hidden />
    </ul>
  );
}

export function EventLog() {
  const log = useSession((s) => s.view?.log);
  const entries = (log ?? []).filter((e) => !isChat(e)).slice(-100);
  return <Lines entries={entries} empty={t('log.empty')} />;
}

export function ChatBox() {
  const log = useSession((s) => s.view?.log);
  const send = useGame((s) => s.send);
  const [text, setText] = useState('');
  const entries = (log ?? []).filter(isChat).slice(-100);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed) return;
    const ack = await send({ type: 'chat', text: trimmed });
    if (ack.ok) setText('');
  };

  return (
    <>
      <Lines entries={entries} empty={t('chat.empty')} />
      <form className="chat-form" onSubmit={(e) => void submit(e)}>
        <input
          value={text}
          maxLength={MAX_CHAT_LENGTH}
          placeholder={t('chat.placeholder')}
          aria-label={t('chat.title')}
          onChange={(e) => setText(e.target.value)}
        />
        <button type="submit" disabled={!text.trim()}>
          {t('ui.send')}
        </button>
      </form>
    </>
  );
}

export function LogDock() {
  const [open, setOpen] = useState(readOpen);
  const [tab, setTab] = useState<'log' | 'chat'>('log');
  const log = useSession((s) => s.view?.log);
  const chatCount = (log ?? []).filter(isChat).length;
  const [seen, setSeen] = useState(chatCount); // messages already there when the page opened
  const latest = [...(log ?? [])].reverse().find((e) => !isChat(e));

  const unread = open && tab === 'chat' ? 0 : Math.max(0, chatCount - seen);

  // Reading the chat marks it as seen; done in handlers so no effect is needed.
  const markSeen = () => {
    if (open && tab === 'chat') setSeen(chatCount);
  };
  const setOpenSaved = (next: boolean) => {
    if (!next) markSeen();
    setOpen(next);
    try {
      localStorage.setItem(OPEN_KEY, next ? '1' : '0');
    } catch {
      /* storage blocked: the choice just is not remembered */
    }
  };

  return (
    <section className={`panel logdock ${open ? 'is-open' : 'is-closed'}`}>
      <div className="logdock-head">
        <div className="tabs" role="tablist">
          {(['log', 'chat'] as const).map((id) => (
            <button
              key={id}
              role="tab"
              aria-selected={open && tab === id}
              className={open && tab === id ? 'is-active' : ''}
              onClick={() => {
                markSeen();
                if (id === 'chat') setSeen(chatCount);
                setTab(id);
                setOpenSaved(true);
              }}
            >
              {t(`${id}.title`)}
              {id === 'chat' && unread > 0 && <span className="badge">{unread}</span>}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="icon-btn chevron"
          aria-expanded={open}
          aria-label={open ? t('log.collapse') : t('log.expand')}
          title={open ? t('log.collapse') : t('log.expand')}
          onClick={() => setOpenSaved(!open)}
        />
      </div>
      {open ? (
        tab === 'log' ? (
          <EventLog />
        ) : (
          <ChatBox />
        )
      ) : (
        latest && (
          <button type="button" className="logdock-peek" onClick={() => setOpenSaved(true)}>
            {tr(latest.text)}
          </button>
        )
      )}
    </section>
  );
}
