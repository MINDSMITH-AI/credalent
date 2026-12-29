// An owner's appeal of a moderation decision (AIV-P5-062). Pure: no React, no I/O (ADR-003).
import { appealSchema, type OwnListingDecision } from '@credalent/jobs';
import { z } from 'zod';

export const appealIdsSchema = z.strictObject({ jobId: z.uuid(), decisionId: z.uuid() });
export type AppealIds = z.infer<typeof appealIdsSchema>;

/** What the action takes: the decision and the explanation, checked again on the server. */
export const sendAppealSchema = appealSchema.extend(appealIdsSchema.shape);

/** The decision as the page shows it, its days already written in the workspace's time zone. */
export type AppealPage = AppealIds & {
  decision: OwnListingDecision['decision'];
  decidedOn: string;
  reason: string;
  until: string;
  passed: boolean;
  appeal: {
    sentOn: string;
    explanation: string;
    outcome: OwnListingDecision['outcome'];
    outcomeReason: string | null;
  } | null;
};

/** Why an appeal was not taken: refused for good, or worth trying again. */
export type AppealProblem = 'already_appealed' | 'appeal_window' | 'failed';
export type SendAppealResult = { ok: true } | { ok: false; error: AppealProblem };

export type AppealFormView = {
  explanation: string;
  onExplanationChange: (explanation: string) => void;
  /** The explanation is blank, once the owner pressed Send. */
  blank: boolean;
  problem: AppealProblem | null;
  pending: boolean;
  onSubmit: () => void;
};
