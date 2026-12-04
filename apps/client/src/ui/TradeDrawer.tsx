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
import { leaveGhostRef } from './useLeaveGhost';

const clean = (bag: Bag): Bag =>
  Object.fromEntries(RESOURCES.filter((r) => (bag[r] ?? 0) > 0).map((r) => [r, bag[r]]));

export function OfferCard({ offer, compact = false }: { offer: TradeOffer; compact?: boolean }) {
  const view = useSession((s) => s.view);
  const { send, inFlight } = useGame();
  if (!view) return null;
  const from = playerById(view, offer.from);
  const mine = offer.from === view.me;
  const meant = !offer.to || offer.to.includes(view.me);
  const canAccept = !mine && meant && affordable(view, offer.get);
  return (
    <div className={`offer ${compact ? 'offer-compact' : ''}`} data-testid="offer">
      <div className="offer-text">
        {from && <Marker colour={from.colour} name={from.name} size="sm" />}
        <span>
          <strong>{t('trade.openFrom', { name: mine ? t('ui.you') : (from?.name ?? '?') })}</strong>{' '}
          {describeBag(offer.give)} {t('trade.wants')} {describeBag(offer.get)}
          {offer.to && (
            <em className="muted small">
              {' '}
              {t('trade.onlyFor', {
                names: offer.to
                  .map((id) => (id === view.me ? t('ui.you') : (playerById(view, id)?.name ?? '?')))
                  .join(', '),
              })}
            </em>
          )}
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
  const o = view?.tradeOffer;
  if (!view || !o || drawer === 'trade') return null;
  if (o.to && o.from !== view.me && !o.to.includes(view.me)) return null; // not for me
  return (
    <div className="offer-banner" ref={leaveGhostRef}>
      <OfferCard offer={o} compact />
    </div>
  );
}

/** One small card per resource, side by side, with +/- under it. `step` is how much one click
 * adds (the bank wants multiples of its ratio). */
function CardPicker({
  bag,
  onChange,
  max,
  step = 1,
  testId,
}: {
  bag: Bag;
  onChange: (b: Bag) => void;
  max?: Bag;
  step?: number;
  testId: string;
}) {
  const change = (r: Res, d: number) => {
    const next = Math.max(0, (bag[r] ?? 0) + d * step);
    if (max && next > (max[r] ?? 0)) return;
    onChange({ ...bag, [r]: next });
  };
  return (
    <ul className="trade-cards" data-testid={testId}>
      {RESOURCES.map((r) => {
        const n = bag[r] ?? 0;
        return (
          <li key={r} className={`res res-${r} trade-card ${n === 0 ? 'zero' : ''}`}>
            {n > 0 && <span className="res-count">{n}</span>}
            <span className="res-emoji" aria-hidden>
              {resLabel(r).split(' ')[0]}
            </span>
            <span className="res-name">{resName(r)}</span>
            <span className="pick-controls">
              <button
                aria-label={`${resName(r)} -`}
                disabled={n === 0}
                onClick={() => change(r, -1)}
              >
                -
              </button>
              <output aria-label={`${resName(r)}: ${n}`}>{n}</output>
              <button
                aria-label={`${resName(r)} +`}
                disabled={max !== undefined && n + step > (max[r] ?? 0)}
                onClick={() => change(r, 1)}
              >
                +
              </button>
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/** Why the bank would refuse this pair right now (undefined = fine). Mirrors the server rule. */
function bankProblem(give: Bag, get: Bag, ratio: number): string | undefined {
  const g = clean(give);
  const w = clean(get);
  const giveTotal = RESOURCES.reduce((n, r) => n + (g[r] ?? 0), 0);
  const getTotal = RESOURCES.reduce((n, r) => n + (w[r] ?? 0), 0);
  if (giveTotal === 0 || getTotal === 0) return t('trade.emptyOffer');
  if (RESOURCES.some((r) => (g[r] ?? 0) > 0 && (w[r] ?? 0) > 0)) return t('trade.sameRes');
  if (RESOURCES.some((r) => (g[r] ?? 0) % ratio !== 0)) return t('trade.multiples', { n: ratio });
  const allowed = giveTotal / ratio;
  if (getTotal !== allowed) return t('trade.bankCount', { n: ratio, count: allowed });
  return undefined;
}

function TradePanel() {
  const view = useSession((s) => s.view);
  const { send, inFlight } = useGame();
  // multiselect: 'bank', 'all' (everybody) or one or more player ids
  const [targets, setTargets] = useState<string[]>(['bank']);
  const [give, setGive] = useState<Bag>({});
  const [get, setGet] = useState<Bag>({});
  if (!view) return null;

  const ratio = bankRatioFor(view);
  const bank = targets[0] === 'bank';
  const others = targets.filter((x) => x !== 'bank' && x !== 'all');
  const myOffer = view.tradeOffer?.from === view.me;
  const problem = bank
    ? bankProblem(give, get, ratio)
    : Object.keys(clean(give)).length === 0 || Object.keys(clean(get)).length === 0
      ? t('trade.emptyOffer')
      : undefined;

  const toggle = (id: string) => {
    setGive({}); // the bank counts in multiples of its ratio: start clean when the mode changes
    setGet({});
    setTargets((cur) => {
      if (id === 'bank' || id === 'all') return [id];
      const rest = cur.filter((x) => x !== 'bank' && x !== 'all');
      const next = rest.includes(id) ? rest.filter((x) => x !== id) : [...rest, id];
      return next.length > 0 ? next : ['all'];
    });
  };
  const done = () => {
    setGive({});
    setGet({});
  };

  return (
    <div className="trade-tab">
      <h3>{t('trade.with')}</h3>
      <div className="trade-target" role="group" aria-label={t('trade.with')}>
        <button
          aria-pressed={targets[0] === 'all'}
          className={targets[0] === 'all' ? 'is-active' : ''}
          onClick={() => toggle('all')}
        >
          {t('trade.toAll')}
        </button>
        {view.players
          .filter((p) => p.id !== view.me)
          .map((p) => (
            <button
              key={p.id}
              aria-pressed={others.includes(p.id)}
              className={others.includes(p.id) ? 'is-active' : ''}
              onClick={() => toggle(p.id)}
            >
              <Marker colour={p.colour} name={p.name} size="sm" /> {p.name}
            </button>
          ))}
        <button
          aria-pressed={bank}
          className={bank ? 'is-active' : ''}
          onClick={() => toggle('bank')}
        >
          {t('trade.bank')}
        </button>
      </div>
      {bank ? (
        <p className="hint" data-testid="bank-ratio">
          {ratio < 4 ? t('trade.ratioPort', { n: ratio }) : t('trade.ratio', { n: ratio })}
        </p>
      ) : (
        <>
          {view.tradeOffer ? (
            <OfferCard offer={view.tradeOffer} />
          ) : (
            <p className="hint">{t('trade.noOffer')}</p>
          )}
          {myOffer && <p className="hint">{t('trade.yours')}</p>}
        </>
      )}
      <h3>{t('trade.give')}</h3>
      <CardPicker
        testId="give"
        bag={give}
        onChange={setGive}
        max={view.hand}
        step={bank ? ratio : 1}
      />
      <h3>{t('trade.get')}</h3>
      <CardPicker testId="get" bag={get} onChange={setGet} />
      {problem && <p className="hint">{problem}</p>}
      <button
        className="primary"
        disabled={!!problem || inFlight > 0}
        onClick={() =>
          void send(
            bank
              ? { type: 'trade:bank', give: clean(give), get: clean(get) }
              : {
                  type: 'trade:offer',
                  give: clean(give),
                  get: clean(get),
                  ...(others.length > 0 ? { to: others } : {}),
                },
          ).then((ack) => {
            if (ack.ok) done();
          })
        }
      >
        {bank ? t('trade.doBank') : others.length > 0 ? t('trade.offerSelected') : t('trade.offer')}
      </button>
    </div>
  );
}

export function TradeDrawer() {
  const view = useSession((s) => s.view);
  const { drawer, setDrawer } = useGame();
  if (!view || drawer !== 'trade') return null;
  return (
    <aside ref={leaveGhostRef} className="drawer" role="dialog" aria-label={t('trade.title')}>
      <div className="drawer-head">
        <h2>{t('trade.title')}</h2>
        <button onClick={() => setDrawer(null)}>{t('ui.close')}</button>
      </div>
      <TradePanel />
    </aside>
  );
}
