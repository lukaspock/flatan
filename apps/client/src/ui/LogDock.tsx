// Event log and chat. Only entries that are present in the view are shown (the server already
// filtered them by fog). Chat messages arrive as log entries of kind "chat".
import { MAX_CHAT_LENGTH, type LogEntry } from '@catan/shared';
import { useEffect, useRef, useState } from 'react';
import { useGame } from '../store/game';
import { useSession } from '../store/session';
import { combatOutcome, isCombatEntry } from './combat';
import { t } from './text';
import { translateServerText as tr } from '../i18n.serverText';

const isChat = (e: LogEntry) => e.kind === 'chat';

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
  const [tab, setTab] = useState<'log' | 'chat'>('log');
  return (
    <section className="panel logdock">
      <div className="tabs" role="tablist">
        {(['log', 'chat'] as const).map((id) => (
          <button
            key={id}
            role="tab"
            aria-selected={tab === id}
            className={tab === id ? 'is-active' : ''}
            onClick={() => setTab(id)}
          >
            {t(`${id}.title`)}
          </button>
        ))}
      </div>
      {tab === 'log' ? <EventLog /> : <ChatBox />}
    </section>
  );
}
