// The only public surface of @credalent/candidate-accounts (ADR-002). Recruiter-side modules never import it (ADR-009).
import type { EventDefinition } from '@credalent/db/outbox';
import { z } from 'zod';
import type {
  CandidateAccountContext,
  LinkTarget,
  LinkToWorkspaceInput,
  RecordConsentInput,
} from '../application/accounts.ts';
import type { Account, ApplicationTarget, Consent, SignUpInput, WorkspaceLink } from '../domain/account.ts';
import { CANDIDATE_STAGES } from '../domain/stage.ts';

export {
  CandidateAccountError,
  CONSENT_PURPOSES,
  isSignedUp,
  LINK_REASONS,
  PERSONAL_DATA_FIELDS,
} from '../domain/account.ts';
export type {
  Account,
  ApplicationTarget,
  CandidateAccountErrorCode,
  Consent,
  ConsentPurpose,
  LinkReason,
  SignUpInput,
  WorkspaceLink,
} from '../domain/account.ts';
export type {
  CandidateAccountContext,
  LinkTarget,
  LinkToWorkspaceInput,
  RecordConsentInput,
} from '../application/accounts.ts';
export type { LinkMethod } from '../domain/linkCode.ts';
export { inProgress } from '../domain/stage.ts';
export type {
  CheckId,
  CheckStatus,
  CvCheck,
  CvCheckResult,
  CvJob,
  CvJobMatch,
  CvRow,
  CvRowId,
} from '../domain/cv-check/types.ts';
export type { CandidateStage } from '../domain/stage.ts';

/**
 * Everything My applications may show of one application (AIV-P3-012). Strict and complete: no score, rank, pack,
 * workspace, client, recruiter or note. `slug` is null once the job is no longer open.
 */
export const myApplicationSchema = z.strictObject({
  id: z.uuid(),
  title: z.string(),
  /** Null for a job that was never published. */
  descriptor: z.string().nullable(),
  location: z.string().nullable(),
  slug: z.string().nullable(),
  stage: z.enum(CANDIDATE_STAGES),
  round: z.int().nullable(),
  /** The workspace is suspended (AIV-P2-037): the candidate is told the job is paused, and nothing of why. */
  paused: z.boolean(),
  /** The recruiter's evidence request (AIV-P3-013): how many things it asks for and the competencies they show. */
  request: z
    .strictObject({ id: z.uuid(), state: z.enum(['waiting', 'sent']), count: z.int(), names: z.array(z.string()) })
    .nullable(),
});
export type MyApplication = z.infer<typeof myApplicationSchema>;

/**
 * Written to `candidate_accounts.outbox` in the transaction that stamps a consent's withdrawal (application.consent_
 * withdrawn). Opaque ids only, strict: no account id, name or contact detail (AGENTS.md 1.2). The envelope carries the
 * consent's workspace. A consent with no workspace (a CV check) reaches no workspace, so it publishes nothing.
 */
export const ConsentWithdrawnV1 = {
  type: 'ConsentWithdrawn.v1',
  payload: z.strictObject({ consentId: z.uuid(), jobId: z.uuid() }),
} satisfies EventDefinition<{ consentId: string; jobId: string }>;

/**
 * Every call takes the context from `withAccount`, so the account id never comes from client input. Nothing here is
 * sent to a workspace: a workspace receives only what the candidate submits, never the account id or the profile.
 */
export interface CandidateAccountsContract {
  /**
   * Runs `work` in a transaction scoped to the identity user's candidate account, creating the account (no workspace
   * id) on first use. `identityUserId` comes from the server-side candidate session only.
   */
  withAccount<T>(identityUserId: string, work: (ctx: CandidateAccountContext) => Promise<T>): Promise<T>;
  getMyAccount(ctx: CandidateAccountContext): Promise<Account>;
  /**
   * Records the full name (trimmed) and work type at sign-up (AIV-P3-007); the account itself already exists from
   * `withAccount`, so the identity user gets no second user or account. Throws `CandidateAccountError` (`full_name` when
   * blank, `already_signed_up` when this account has signed up before; nothing changes).
   */
  signUp(ctx: CandidateAccountContext, input: SignUpInput): Promise<Account>;
  /**
   * Records what the candidate agreed to, with the consent text's version. Throws `CandidateAccountError`
   * (`text_version`, `consent_target`: apply and answer name a workspace and job, a CV check neither).
   */
  recordConsent(ctx: CandidateAccountContext, input: RecordConsentInput): Promise<Consent>;
  /**
   * Stamps the withdrawal time; the row is kept. Throws `CandidateAccountError` (`consent_not_found`,
   * `already_withdrawn`).
   */
  withdrawConsent(ctx: CandidateAccountContext, consentId: string): Promise<Consent>;
  /**
   * Links the account to the workspace's candidate record. Throws `CandidateAccountError('consent_required')`, linking
   * nothing, unless the consent is this account's, open, for that workspace, and for the reason's purpose
   * (`applied` → `apply_to_job`). Linking the same candidate by the same consent again returns the existing link.
   * `workspaceId` and `workspaceCandidateId` must be the server-side result of the apply or answer flow in the same
   * request, never client input: the consent check binds the workspace and the purpose, not the job or the candidate
   * record, so AIV-P3-008 must not rely on it to tie a link to one job. The caller audits what
   * the workspace received in its own transaction (AIV-P3-008); an answered request's link is audited by the link's id,
   * never the account id (AIV-P1-409, `linkAnsweredRequest`, ADR-009). The consent row records who, when and which text.
   */
  linkToWorkspace(ctx: CandidateAccountContext, input: LinkToWorkspaceInput): Promise<WorkspaceLink>;
  /**
   * Turns every application a guest sent with `verifiedEmail`, before applying needed an account (AIV-P3-016), into this account's consent (as given then) and workspace
   * link; a second call finds none. `verifiedEmail` is the identity user's own, which identity stores only once
   * verified (ADR-009 point 4), never a typed one. The workspace learns nothing.
   */
  linkGuestApplications(
    ctx: CandidateAccountContext,
    verifiedEmail: string,
  ): Promise<{ workspaceId: string; workspaceCandidateId: string }[]>;
  /**
   * The jobs this account shared an application with: each open consent's job with the candidate record that consent's
   * own link names (My applications, AIV-P3-012). Opaque ids, for the server only.
   */
  listMyApplicationTargets(ctx: CandidateAccountContext): Promise<ApplicationTarget[]>;
  /** Every workspace link, oldest first (erasure, AIV-P3-014): one per application, so a candidate record can repeat. */
  listMyWorkspaceLinks(ctx: CandidateAccountContext): Promise<WorkspaceLink[]>;
  /**
   * Erases the account, its profile, consents, links and link codes (AIV-P3-014), last: after every linked workspace's
   * erasure has started (`deleteMyAccount`). The identity user and anything recruiter-side stay (ADR-009).
   */
  eraseMyAccount(ctx: CandidateAccountContext): Promise<void>;
  /**
   * Stores a link waiting for a code (AIV-P1-409) and returns the code, which the caller emails to the address on file
   * and never shows or logs; only its salted hash is kept, for 15 minutes. `target` is the answered request, never
   * client input.
   */
  issueLinkCode(ctx: CandidateAccountContext, target: LinkTarget): Promise<{ id: string; code: string }>;
  /**
   * Which workspace a typed code's link is in, or `wrong` (one more try counted against every live code of the account;
   * the fifth spends them) or `expired` (older than 15 minutes, used, tried out, or none waiting). Changes no link.
   */
  checkLinkCode(ctx: CandidateAccountContext, code: string): Promise<{ workspaceId: string } | 'wrong' | 'expired'>;
  /**
   * Spends the code for its link in `workspaceId` and returns what to link, or null when it no longer redeems. Call in
   * that workspace's transaction, so the link and its audit entry commit with it.
   */
  useLinkCode(ctx: CandidateAccountContext, code: string, workspaceId: string): Promise<LinkTarget | null>;
}
