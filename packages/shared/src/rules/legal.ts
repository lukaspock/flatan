// legalActions(view, selection): which commands the UI should offer for the current selection.
// Used by the client for highlighting and tooltips; the server still re-validates everything.
// STUB: returns no actions until the rules modules exist.
import type { Command } from '../protocol';
import type { PlayerView } from '../view';

export type Selection = { kind: 'vertex' | 'edge' | 'hex' | 'stack'; id: string } | null;

export interface LegalAction {
  command: Command;
  label: string;
  enabled: boolean;
  /** Plain-language reason shown in a tooltip when `enabled` is false. */
  reason?: string;
}

export function legalActions(_view: PlayerView, _selection: Selection): LegalAction[] {
  return [];
}
