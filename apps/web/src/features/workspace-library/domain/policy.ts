import { NEVER_ASKED, POLICY_KINDS, type EvidencePolicy } from '@credalent/jobs';
import type { Refusal } from './outcome.ts';

// The evidence policy's dialog (AIV-P1-559): which kinds of evidence a workspace asks for by default, and which it never
// asks for. Proprietary code and confidential material are always refused (AIV-P1-561): shown ticked and locked.

export { NEVER_ASKED, POLICY_KINDS };

/** What the dialog shows and calls: the controller's view (`usePolicyController`). */
export type PolicyView = {
  open: boolean;
  policy: EvidencePolicy;
  error: Refusal | null;
  pending: boolean;
  onOpen: () => void;
  onClose: () => void;
  onToggle: (side: 'askByDefault' | 'neverAsk', kind: string, on: boolean) => void;
  onSave: () => Promise<void>;
};

/** "Remove X?": the dialog's view (`useRemoveController`). */
export type RemoveTarget = { kind: 'definition' | 'template'; id: string; name: string };
export type RemoveView = {
  target: RemoveTarget | null;
  error: Refusal | null;
  pending: boolean;
  onAsk: (target: RemoveTarget) => void;
  onCancel: () => void;
  onConfirm: () => Promise<void>;
};

/** A kind can be asked for or refused, not both: choosing it on one side clears it on the other. */
export function toggle(
  policy: EvidencePolicy,
  side: 'askByDefault' | 'neverAsk',
  kind: string,
  on: boolean,
): EvidencePolicy {
  const other = side === 'askByDefault' ? 'neverAsk' : 'askByDefault';
  const add = (list: readonly string[]) => (on ? [...new Set([...list, kind])] : list.filter((k) => k !== kind));
  const next = { ...policy, [side]: add(policy[side]) } as EvidencePolicy;
  return on ? ({ ...next, [other]: policy[other].filter((k) => k !== kind) } as EvidencePolicy) : next;
}

export const isLocked = (kind: string) => (NEVER_ASKED as readonly string[]).includes(kind);
