// Trade drawer: bank trade with the ratio from the view, player offers (create / accept / cancel)
// and the global open offer. OfferCard is also used by OfferBanner so everybody sees open offers.
import { RESOURCES, type Bag, type Res, type TradeOffer } from '@catan/shared';
import { useState } from 'react';
import { useGame } from '../store/game';
import { useSession } from '../store/session';
import {
  acceptCommand,
  affordable,
  bankRatioFor,
  describeBag,
  playerById,
  resLabel,
  resName,
} from './derive';
import { Marker } from './Marker';
import { t } from './text';

const clean = (bag: Bag): Bag =>
  Object.fromEntries(RESOURCES.filter((r) => (bag[r] ?? 0) > 0).map((r) => [r, bag[r]]));

export function OfferCard({ offer, compact = false }: { offer: TradeOffer; compact?: boolean }) {
  const view = useSession((s) => s.view);
  const { send, inFlight } = useGame();
  if (!view) return null;
  const from = playerById(view, offer.from);
  const mine = offer.from === view.me;
  const canAccept = !mine && affordable(view, offer.get);
  return (
    <div className={`offer ${compact ? 'offer-compact' : ''}`} data-testid="offer">
      <div className="offer-text">
        {from && <Marker colour={from.colour} name={from.name} size="sm" />}
        <span>
          <strong>{t('trade.openFrom', { name: mine ? t('ui.you') : (from?.name ?? '?') })}</strong>{' '}
          {describeBag(offer.give)} {t('trade.wants')} {describeBag(offer.get)}
        </span>
      </div>
      {mine ? (
        <button disabled={inFlight > 0} onClick={() => void send({ type: 'trade:cancel' })}>
          {t('trade.cancel')}
        </button>
      ) : (
        <button
          className="primary"
          disabled={!canAccept || inFlight > 0}
          title={canAccept ? undefined : t('trade.cantAfford')}
          onClick={() => void send(acceptCommand(view))}
        >
          {t('trade.accept')}
        </button>
      )}
    </div>
  );
}

/** Open offer shown above the board whenever the drawer is closed. */
export function OfferBanner() {
  const view = useSession((s) => s.view);
  const drawer = useGame((s) => s.drawer);
  if (!view?.tradeOffer || drawer === 'trade') return null;
  return (
    <div className="offer-banner">
      <OfferCard offer={view.tradeOffer} compact />
    </div>
  );
}

function ResourceSelect({
  value,
  onChange,
  label,
}: {
  value: Res;
  onChange: (r: Res) => void;
  label: string;
}) {
  return (
    <label>
      {label}
      <select value={value} onChange={(e) => onChange(e.target.value as Res)}>
        {RESOURCES.map((r) => (
          <option key={r} value={r}>
            {resLabel(r)}
          </option>
        ))}
      </select>
    </label>
  );
}

function BankTab() {
  const view = useSession((s) => s.view);
  const { send, inFlight } = useGame();
  const [give, setGive] = useState<Res>('wood');
  const [get, setGet] = useState<Res>('ore');
  const [times, setTimes] = useState(1);
  if (!view) return null;

  const ratio = bankRatioFor(view);
  const pay = ratio * times;
  const same = give === get;
  const short = (view.hand[give] ?? 0) < pay;
  const problem = same ? t('trade.sameRes') : short ? t('trade.cantAfford') : undefined;
  const hasPort = ratio < 4;

  return (
    <div className="trade-tab">
      <p className="hint" data-testid="bank-ratio">
        {hasPort ? t('trade.ratioPort', { n: ratio }) : t('trade.ratio', { n: ratio })}
      </p>
      <div className="row">
        <ResourceSelect label={t('trade.give')} value={give} onChange={setGive} />
        <ResourceSelect label={t('trade.get')} value={get} onChange={setGet} />
        <label>
          {t('trade.times')}
          <input
            type="number"
            min={1}
            max={20}
            value={times}
            onChange={(e) => setTimes(Math.max(1, Math.min(20, Number(e.target.value) || 1)))}
          />
        </label>
      </div>
      <p>
        {pay} {resLabel(give)} {'→'} {times} {resLabel(get)}
      </p>
      {problem && <p className="hint">{problem}</p>}
      <button
        className="primary"
        disabled={!!problem || inFlight > 0}
        onClick={() =>
          void send({ type: 'trade:bank', give: { [give]: pay }, get: { [get]: times } })
        }
      >
        {t('trade.doBank')}
      </button>
    </div>
  );
}

function Stepper({ bag, onChange, max }: { bag: Bag; onChange: (b: Bag) => void; max?: Bag }) {
  const step = (r: Res, d: number) => {
    const next = Math.max(0, (bag[r] ?? 0) + d);
    if (max && next > (max[r] ?? 0)) return;
    onChange({ ...bag, [r]: next });
  };
  return (
    <ul className="stepper">
      {RESOURCES.map((r) => (
        <li key={r}>
          <span>{resLabel(r)}</span>
          <button aria-label={`${resName(r)} -`} onClick={() => step(r, -1)}>
            -
          </button>
          <output>{bag[r] ?? 0}</output>
          <button aria-label={`${resName(r)} +`} onClick={() => step(r, 1)}>
            +
          </button>
        </li>
      ))}
    </ul>
  );
}

function PlayersTab() {
  const view = useSession((s) => s.view);
  const { send, inFlight } = useGame();
  const [give, setGive] = useState<Bag>({});
  const [get, setGet] = useState<Bag>({});
  if (!view) return null;
  const empty = Object.keys(clean(give)).length === 0 || Object.keys(clean(get)).length === 0;
  const myOffer = view.tradeOffer?.from === view.me;

  return (
    <div className="trade-tab">
      {view.tradeOffer ? (
        <OfferCard offer={view.tradeOffer} />
      ) : (
        <p className="hint">{t('trade.noOffer')}</p>
      )}
      {myOffer && <p className="hint">{t('trade.yours')}</p>}
      <h3>{t('trade.give')}</h3>
      <Stepper bag={give} onChange={setGive} max={view.hand} />
      <h3>{t('trade.get')}</h3>
      <Stepper bag={get} onChange={setGet} />
      {empty && <p className="hint">{t('trade.emptyOffer')}</p>}
      <button
        className="primary"
        disabled={empty || inFlight > 0}
        onClick={() => void send({ type: 'trade:offer', give: clean(give), get: clean(get) })}
      >
        {t('trade.offer')}
      </button>
    </div>
  );
}

export function TradeDrawer() {
  const view = useSession((s) => s.view);
  const { drawer, setDrawer } = useGame();
  const [tab, setTab] = useState<'bank' | 'players'>('bank');
  if (!view || drawer !== 'trade') return null;
  return (
    <aside className="drawer" role="dialog" aria-label={t('trade.title')}>
      <div className="drawer-head">
        <h2>{t('trade.title')}</h2>
        <button onClick={() => setDrawer(null)}>{t('ui.close')}</button>
      </div>
      <div className="tabs" role="tablist">
        {(['bank', 'players'] as const).map((id) => (
          <button
            key={id}
            role="tab"
            aria-selected={tab === id}
            className={tab === id ? 'is-active' : ''}
            onClick={() => setTab(id)}
          >
            {t(`trade.${id}`)}
          </button>
        ))}
      </div>
      {tab === 'bank' ? <BankTab /> : <PlayersTab />}
    </aside>
  );
}
