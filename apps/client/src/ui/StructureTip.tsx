// Corner card shown while the mouse is over a building: what it is and what its archetype does.
import { useGame } from '../store/game';
import { useSession } from '../store/session';
import { ARCHETYPE_ICON, archetypeNow, levelLine } from './structures';
import { playerById } from './derive';
import { t } from './text';

export function StructureTip() {
  const view = useSession((s) => s.view);
  const hover = useGame((s) => s.hover);
  if (!view || hover?.kind !== 'vertex') return null;
  const s = view.structures[hover.id];
  if (!s) return null;
  const owner = playerById(view, s.owner)?.name ?? '?';
  return (
    <div className="structure-tip" role="status" data-testid="structure-tip">
      <strong>
        {t(`menu.${s.kind}`)}
        {s.archetype ? ` · ${ARCHETYPE_ICON[s.archetype]} ${t(`archetype.${s.archetype}`)}` : ''}
      </strong>
      <span className="muted small">{owner}</span>
      <span>{levelLine(s.kind)}</span>
      {s.archetype && <span>{archetypeNow(s.archetype, s.kind)}</span>}
    </div>
  );
}
