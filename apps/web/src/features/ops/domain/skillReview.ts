// The skills review queue as the operator's page shows it (AIV-P1-558). Pure (ADR-003). Approving is the Add skill form
// opened on a proposal; merging and rejecting are the two short dialogs below (two fields at most, so dialogs by the Forms rule).
import { addSkillAliasSchema, rejectProposalSchema, type SkillCategory, type SkillProposal } from '@credalent/jobs';
import type { DraftModel, Refusal } from './catalogueEditor.ts';

export type ProposalRow = {
  id: string;
  name: string;
  categoryGuess: SkillCategory | null;
  excerpt: string | null;
  nearest: { key: string; name: string }[];
  proposedAt: Date;
};

export const proposalRows = (proposals: readonly SkillProposal[]): ProposalRow[] =>
  proposals.map((p) => ({
    id: p.id,
    name: p.name,
    categoryGuess: p.categoryGuess,
    excerpt: p.excerpt,
    nearest: [...p.nearest],
    proposedAt: p.proposedAt,
  }));

/** The skills a proposal may be merged into: any offered one (a draft or archived skill is not a home for an alias). */
export const mergeTargets = ({ skillEntries }: DraftModel) =>
  skillEntries
    .filter((s) => s.status !== 'archived' && s.status !== 'draft')
    .map((s) => ({ key: s.key, name: s.name }));

/** The open dialog: which decision, on which proposal, and what the operator has typed. */
export type ReviewDialog = {
  kind: 'merge' | 'reject';
  id: string;
  name: string;
  /** Merge only: the skill the name becomes an alias of. */
  skillKey: string;
  reason: string;
};

/** What the queue shows and does; the controller hook builds it and the component renders it. */
export type ReviewView = {
  rows: ProposalRow[];
  targets: { key: string; name: string }[];
  dialog: ReviewDialog | null;
  error: Refusal | null;
  pending: boolean;
  onOpen: (kind: ReviewDialog['kind'], row: ProposalRow) => void;
  onChange: (patch: Partial<Pick<ReviewDialog, 'skillKey' | 'reason'>>) => void;
  onClose: () => void;
  onSave: () => Promise<void>;
};

/** The decision as the jobs module's schemas take it: the same rule the server applies. */
export const decisionInput = (dialog: ReviewDialog, { version, revision }: DraftModel) =>
  dialog.kind === 'merge'
    ? {
        schema: addSkillAliasSchema,
        input: { version, revision, proposalId: dialog.id, skillKey: dialog.skillKey, reason: dialog.reason.trim() },
      }
    : { schema: rejectProposalSchema, input: { id: dialog.id, reason: dialog.reason.trim() } };
