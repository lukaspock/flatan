// Development cards: buy from the secret deck, list my own cards, play them. Cards that need a
// target (hex, road spots, a building) use the normal map selection; the panel then offers the
// confirm button. Only my own cards are in the view: others show as a count in the scoreboard.
import {
  RESOURCES,
  balance,
  type DevCardKind,
  type LandUnit,
  type Res,
  type PlayerView,
} from '@catan/shared';
import { useState } from 'react';
import { useGame } from '../store/game';
import { useSession } from '../store/session';
import { translateServerText as tr } from '../i18n.serverText';
import { describeBag, isMyTurn, isRobberTarget, resName, unitName, victimsAtHex } from './derive';
import { RES_EMOJI } from './emoji';
import { InfoTip } from './InfoTip';
import { dt, type DevKey } from './devText';
import './devcards.css';

const ICON: Record<DevCardKind, string> = {
  knight: '⚔️',
  victoryPoint: '🏆',
  roadBuilding: '🛤️',
  yearOfPlenty: '🎁',
  monopoly: '💰',
  scoutParty: '🔭',
  levy: '🪖',
  seaChart: '🧭',
};
const ORDER: DevCardKind[] = [
  'knight',
  'roadBuilding',
  'yearOfPlenty',
  'monopoly',
  'scoutParty',
  'levy',
  'seaChart',
  'victoryPoint',
];

function cardText(kind: DevCardKind): string {
  return dt(`card.${kind}.text` as DevKey, {
    r: balance.devCards.scoutRadius,
    n: balance.devCards.seaChartMp,
  });
}

/** Cards I hold, grouped by kind. */
export function groupCards(view: PlayerView) {
  const out = new Map<DevCardKind, { n: number; playable: number; reason?: string }>();
  for (const c of view.devCards) {
    const g = out.get(c.kind) ?? { n: 0, playable: 0 };
    g.n++;
    if (c.playable) g.playable++;
    else g.reason ??= c.reason;
    out.set(c.kind, g);
  }
  return ORDER.filter((k) => out.has(k)).map((kind) => ({ kind, ...out.get(kind)! }));
}

export function DevCards() {
  const view = useSession((s) => s.view);
  const { selection, send, inFlight } = useGame();
  const [active, setActive] = useState<DevCardKind | null>(null);
  const [edges, setEdges] = useState<string[]>([]);
  const [picked, setPicked] = useState<Res[]>([]);
  const [unit, setUnit] = useState<LandUnit>('infantry');
  if (!view) return null;

  const busy = inFlight > 0;
  const mine = isMyTurn(view);
  const inPlay = view.turn.phase === 'main';
  const cost = balance.devCards.cost;
  const affordable = RESOURCES.every((r) => (view.hand[r] ?? 0) >= (cost[r] ?? 0));
  const canBuy = mine && inPlay && affordable && view.devDeckCount > 0 && !busy;
  const buyHint = !mine
    ? undefined
    : !inPlay
      ? undefined
      : view.devDeckCount === 0
        ? undefined
        : !affordable
          ? describeBag(cost)
          : undefined;
  const groups = groupCards(view);

  const reset = () => {
    setActive(null);
    setEdges([]);
    setPicked([]);
  };
  const play = (command: Parameters<typeof send>[0]) =>
    void send(command).then((ack) => {
      if (ack.ok) reset();
    });

  const start = (kind: DevCardKind) => {
    reset();
    if (kind === 'seaChart') play({ type: 'card:play', card: 'seaChart' });
    else setActive(kind);
  };

  const hexSel = selection?.kind === 'hex' ? selection.id : undefined;
  const edgeSel = selection?.kind === 'edge' ? selection.id : undefined;
  const vertexSel =
    selection?.kind === 'vertex' && view.structures[selection.id]?.owner === view.me
      ? selection.id
      : undefined;

  let form: React.ReactNode = null;
  if (active === 'knight') {
    const target = hexSel && isRobberTarget(view, hexSel) ? hexSel : undefined;
    const victims = target ? victimsAtHex(view, target) : [];
    form = !target ? (
      <p className="hint">{dt('dev.pickHexLand')}</p>
    ) : victims.length <= 1 ? (
      <button
        className="primary"
        disabled={busy}
        onClick={() => play({ type: 'card:play', card: 'knight', hex: target })}
      >
        {dt('dev.moveHere')}
      </button>
    ) : (
      <>
        <p className="hint">{dt('dev.victims')}</p>
        {victims.map((p) => (
          <button
            key={p.id}
            disabled={busy}
            onClick={() => play({ type: 'card:play', card: 'knight', hex: target, victim: p.id })}
          >
            {p.name} ({dt('dev.cards', { n: p.cardCount })})
          </button>
        ))}
      </>
    );
  } else if (active === 'scoutParty') {
    const target = hexSel && view.explored[hexSel] ? hexSel : undefined;
    form = !target ? (
      <p className="hint">{dt('dev.pickHex')}</p>
    ) : (
      <button
        className="primary"
        disabled={busy}
        onClick={() => play({ type: 'card:play', card: 'scoutParty', hex: target })}
      >
        {dt('dev.scoutHere')}
      </button>
    );
  } else if (active === 'roadBuilding') {
    form = (
      <>
        <p className="hint">{dt('dev.roads', { n: edges.length })}</p>
        {edges.length < 2 && (
          <>
            {!edgeSel && <p className="hint">{dt('dev.pickEdge')}</p>}
            <button
              disabled={!edgeSel || edges.includes(edgeSel) || busy}
              onClick={() => edgeSel && setEdges([...edges, edgeSel])}
            >
              {dt('dev.addRoad')}
            </button>
          </>
        )}
        <button
          className="primary"
          disabled={edges.length === 0 || busy}
          onClick={() => play({ type: 'card:play', card: 'roadBuilding', edges })}
        >
          {dt('dev.buildRoads')}
        </button>
      </>
    );
  } else if (active === 'yearOfPlenty') {
    const need = balance.devCards.plentyCount;
    form = (
      <>
        <p className="hint">
          {dt('dev.plenty', { picked: picked.map((r) => RES_EMOJI[r]).join(' ') || '–' })}
        </p>
        <div className="dev-row">
          {RESOURCES.map((r) => (
            <button
              key={r}
              disabled={picked.length >= need}
              onClick={() => setPicked([...picked, r])}
              title={resName(r)}
            >
              {RES_EMOJI[r]}
            </button>
          ))}
          <button disabled={picked.length === 0} onClick={() => setPicked([])}>
            ↺
          </button>
        </div>
        <button
          className="primary"
          disabled={picked.length !== need || busy}
          onClick={() => play({ type: 'card:play', card: 'yearOfPlenty', resources: picked })}
        >
          {dt('dev.confirm')}
        </button>
      </>
    );
  } else if (active === 'monopoly') {
    form = (
      <>
        <p className="hint">{dt('dev.pickRes')}</p>
        <div className="dev-row">
          {RESOURCES.map((r) => (
            <button
              key={r}
              disabled={busy}
              onClick={() => play({ type: 'card:play', card: 'monopoly', resource: r })}
              title={resName(r)}
            >
              {RES_EMOJI[r]} {resName(r)}
            </button>
          ))}
        </div>
      </>
    );
  } else if (active === 'levy') {
    const kind = vertexSel ? view.structures[vertexSel]?.kind : undefined;
    const units: LandUnit[] =
      kind === 'city' || kind === 'capital'
        ? ['scout', 'infantry', 'archer', 'cavalry', 'siege']
        : ['scout', 'infantry', 'archer'];
    const chosen = units.includes(unit) ? unit : 'infantry';
    form = !vertexSel ? (
      <p className="hint">{dt('dev.pickVertex')}</p>
    ) : (
      <>
        <p className="hint">{dt('dev.pickUnit')}</p>
        <div className="dev-row">
          {units.map((u) => (
            <button key={u} className={u === chosen ? 'is-on' : ''} onClick={() => setUnit(u)}>
              {unitName(u)}
            </button>
          ))}
        </div>
        <button
          className="primary"
          disabled={busy}
          onClick={() => play({ type: 'card:play', card: 'levy', vertex: vertexSel, unit: chosen })}
        >
          {dt('dev.callUp')}
        </button>
      </>
    );
  }

  return (
    <section className="menu-group devcards" aria-label={dt('dev.title')}>
      <header className="group-head">
        <h3>{dt('dev.title')}</h3>
        <InfoTip text={dt('dev.tip')} />
      </header>

      <div className="buy">
        <button
          disabled={!canBuy}
          title={buyHint}
          onClick={() => void send({ type: 'card:buy' })}
          data-testid="buy-card"
        >
          {dt('dev.buy')}
        </button>
        <span className="cost-chips" aria-hidden>
          {RESOURCES.filter((r) => (cost[r] ?? 0) > 0).map((r) => (
            <span key={r} className={`chip res-${r}`}>
              <span className="chip-emoji">{RES_EMOJI[r]}</span>
              {cost[r]}
            </span>
          ))}
        </span>
      </div>
      <p className="muted small">{dt('dev.left', { n: view.devDeckCount })}</p>

      {groups.length === 0 ? (
        <p className="hint">{dt('dev.none')}</p>
      ) : (
        <ul className="dev-list">
          {groups.map((g) => (
            <li key={g.kind} className={`dev-card ${g.kind === 'victoryPoint' ? 'is-vp' : ''}`}>
              <span className="dev-icon" aria-hidden>
                {ICON[g.kind]}
              </span>
              <span className="dev-name">
                {dt(`card.${g.kind}` as DevKey)}
                {g.n > 1 ? ` ×${g.n}` : ''}
              </span>
              {g.kind === 'victoryPoint' ? (
                <span />
              ) : (
                <button
                  disabled={g.playable === 0 || busy || active === g.kind}
                  title={g.playable === 0 && g.reason ? tr(g.reason) : undefined}
                  onClick={() => start(g.kind)}
                  data-testid={`play-${g.kind}`}
                >
                  {dt('dev.play')}
                </button>
              )}
              <span className="dev-text">{cardText(g.kind)}</span>
            </li>
          ))}
        </ul>
      )}
      {view.hiddenVp > 0 && (
        <p className="muted small">{dt('dev.hiddenVp', { n: view.hiddenVp })}</p>
      )}

      {active && form && (
        <div className="dev-form">
          <strong>{dt(`card.${active}` as DevKey)}</strong>
          {form}
          <button className="link" onClick={reset}>
            {dt('dev.cancel')}
          </button>
        </div>
      )}
    </section>
  );
}
