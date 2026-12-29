// The moderation queue (AIV-P5-026, #530). Pure: no React, no I/O (ADR-003).
import {
  appealDecisionSchema,
  moderationDecisionSchema,
  shownFlagsSchema,
  type AppealableDecision,
  type AppealOutcome,
  type ListingFlag,
  type ModerationDecision,
} from '@credalent/jobs';
import { z } from 'zod';

/** The queue's filter tabs. Portfolios were dropped (owner, 28 Dec 2026), and with them their addresses and reports. */
export const MODERATION_FILTERS = ['all', 'listings', 'appeals'] as const;
export type ModerationFilter = (typeof MODERATION_FILTERS)[number];

/** A flagged listing as the page shows it: public words and opaque ids, never its owner. */
export type QueueItem = {
  workspaceId: string;
  workspaceName: string;
  jobId: string;
  title: string;
  flags: ListingFlag[];
};

/** The finding's sentence for the photo and age rules together, apart, or none (the payment rule has its own). */
export const findingKey = (flags: ListingFlag[]): 'photoAge' | 'photo' | 'age' | null => {
  const photo = flags.some((f) => f.rule === 'photo');
  const age = flags.some((f) => f.rule === 'age');
  return photo && age ? 'photoAge' : photo ? 'photo' : age ? 'age' : null;
};

/** The listing a decision names and the flags its card showed; the decision itself is the jobs module's schema. */
export const listingIdsSchema = z.strictObject({ workspaceId: z.uuid(), jobId: z.uuid(), shown: shownFlagsSchema });

export type DecideListingRequest = z.infer<typeof listingIdsSchema> & z.input<typeof moderationDecisionSchema>;

/** Which required fields are blank for the chosen decision; "No problem" needs neither. */
export function decisionErrors(decision: ModerationDecision | null, message: string, reason: string) {
  const needs = decision === 'fix_asked' || decision === 'removed';
  return { decision: decision === null, message: needs && !message.trim(), reason: needs && !reason.trim() };
}

/** The request for the chosen decision: message and reason only where the decision carries them. */
export function decisionRequest(
  { workspaceId, jobId, flags }: Pick<QueueItem, 'workspaceId' | 'jobId' | 'flags'>,
  decision: ModerationDecision,
  message: string,
  reason: string,
): DecideListingRequest {
  // The ids and the flags shown alone: the server refuses any other key (a queue item's title).
  const ids = { workspaceId, jobId, shown: flags };
  return decision === 'no_problem' ? { ...ids, decision } : { ...ids, decision, message, reason };
}

/** One listing's decision card: the chosen decision, the owner's message and reason, and the preview. */
export type ListingDecisionView = {
  decision: ModerationDecision | null;
  onDecisionChange: (decision: ModerationDecision) => void;
  message: string;
  onMessageChange: (message: string) => void;
  reason: string;
  onReasonChange: (reason: string) => void;
  /** The blank required fields, shown once the operator asked to review. */
  errors: ReturnType<typeof decisionErrors>;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => Promise<void>;
};

/** An owner's appeal as the page shows it (AIV-P5-062): never who appealed or who decided. */
export type AppealItem = QueueItem & {
  decisionId: string;
  decision: AppealableDecision;
  reason: string;
  explanation: string;
  /** The days as the operator reads them, formatted on the server. */
  decidedOn: string;
  appealedOn: string;
  /** This operator made the first decision and another one can decide the appeal. */
  leaveToAnother: boolean;
};

/** The appeal a decision names and the flags its card showed; the outcome itself is the jobs module's schema. */
export const appealIdsSchema = listingIdsSchema.extend({ decisionId: z.uuid() });
export type DecideAppealRequest = z.infer<typeof appealIdsSchema> & z.input<typeof appealDecisionSchema>;

/** One appeal's card: the outcome, the reason the owner is sent, and the preview. */
export type AppealDecisionView = {
  outcome: AppealOutcome | null;
  onOutcomeChange: (outcome: AppealOutcome) => void;
  reason: string;
  onReasonChange: (reason: string) => void;
  /** The blank required fields, shown once the operator asked to review. */
  errors: { outcome: boolean; reason: boolean };
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => Promise<void>;
};
