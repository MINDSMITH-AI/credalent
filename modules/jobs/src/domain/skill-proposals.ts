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

/** A rejected name is not proposed again for this many days. */
export const REJECTED_QUIET_DAYS = 90;

// Conservative: an email, a URL or a run of 7+ digits (spaces, dashes, dots, brackets allowed) is a contact detail.
const CONTACT = /\S+@\S+|https?:\/\/|www\.|(?:\+?\d[\s().-]?){7,}/i;
/** Whether text holds an email address, a URL or a phone number: such an excerpt is never kept. */
export const hasContactDetail = (text: string): boolean => CONTACT.test(text);

export type SkillProposal = {
  readonly id: string;
  readonly name: string;
  readonly categoryGuess: SkillCategory | null;
  readonly source: (typeof PROPOSAL_SOURCES)[number];
  /** Null when it held a contact detail at intake, and once the proposal is decided (ADR-013 amendment). */
  readonly excerpt: string | null;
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
    .transform((e) =>
      !e || hasContactDetail(e) ? null : e.length > EXCERPT_MAX ? `${e.slice(0, EXCERPT_MAX - 1)}…` : e,
    ),
});
export type NewProposalInput = z.input<typeof newProposalSchema>;

const reason = z.string().trim().min(10).max(500);
const id = z.uuid();

/** Reject a proposal: the operator's reason, at least 10 characters. */
export const rejectProposalSchema = z.strictObject({ id, reason });
export type RejectProposalInput = z.infer<typeof rejectProposalSchema>;

/** Why a decision on the queue was refused. Never the proposed text. */
export class ProposalError extends Error {
  readonly code: 'not_found' | 'not_pending';
  constructor(code: ProposalError['code']) {
    super(`Skill proposal: ${code}`);
    this.name = 'ProposalError';
    this.code = code;
  }
}
