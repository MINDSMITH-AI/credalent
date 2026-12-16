// The skills review queue (AIV-P1-558): a skill the assistant proposed from a job description, which an operator
// approves, merges into an existing skill (it becomes an alias) or rejects. Pure: no database, no clock.
import { z } from 'zod';
import { SKILL_CATEGORIES, type SkillCategory } from './skills.ts';

/** Where a proposal came from. Evidence-sourced proposals arrive with AIV-P1-562; candidate text is never stored here. */
export const PROPOSAL_SOURCES = ['job_description'] as const;
export const PROPOSAL_STATUSES = ['pending', 'approved', 'merged', 'rejected'] as const;
export type ProposalStatus = (typeof PROPOSAL_STATUSES)[number];

/** The most of the job description a proposal keeps: the span that backs the name, nothing more. */
export const EXCERPT_MAX = 400;

export type SkillProposal = {
  readonly id: string;
  readonly name: string;
  readonly categoryGuess: SkillCategory | null;
  readonly source: (typeof PROPOSAL_SOURCES)[number];
  readonly excerpt: string;
  /** The existing skills the name is nearest to, found when it was proposed. */
  readonly nearest: readonly { readonly key: string; readonly name: string }[];
  readonly status: ProposalStatus;
  readonly proposedAt: Date;
  readonly decidedAt: Date | null;
  readonly decidedReason: string | null;
  readonly decidedSkill: string | null;
};

/** One proposal as the intake takes it: the assistant's output, checked, never a skill. */
export const newProposalSchema = z.strictObject({
  name: z.string().trim().min(2).max(120),
  categoryGuess: z.enum(SKILL_CATEGORIES).nullable(),
  excerpt: z
    .string()
    .trim()
    .min(1)
    .transform((e) => (e.length > EXCERPT_MAX ? `${e.slice(0, EXCERPT_MAX - 1)}…` : e)),
});
export type NewProposalInput = z.input<typeof newProposalSchema>;

const reason = z.string().trim().min(10).max(500);
const id = z.uuid();

/** Reject a proposal: the operator's reason, at least 10 characters. */
export const rejectProposalSchema = z.strictObject({ id, reason });
export type RejectProposalInput = z.infer<typeof rejectProposalSchema>;

/** Why a decision on the queue was refused. Never the proposed text. */
export class ProposalError extends Error {
  readonly code: 'not_found' | 'not_pending' | 'skill_not_found';
  constructor(code: ProposalError['code']) {
    super(`Skill proposal: ${code}`);
    this.name = 'ProposalError';
    this.code = code;
  }
}
