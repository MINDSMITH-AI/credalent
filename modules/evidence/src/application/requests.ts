import type { AsksFor } from '../domain/credentials.ts';
import { recordFallback } from '@credalent/ai';
import type { Tx } from '@credalent/db';
import {
  ForbiddenError,
  type Action,
  type InWorkspace,
  type JobResource,
  type WorkspaceContext,
} from '@credalent/workspaces';
import { assertJobOpen } from '@credalent/jobs';
import { auditReasonSchema, type NewEntry } from '@credalent/audit';
import { EvidenceError } from '../domain/evidence.ts';
import type { FactAsk } from '../domain/questions.ts';
import {
  asksAboutWork,
  canMove,
  DEFAULT_FOLLOW_UP,
  claimGroups,
  inAskOrder,
  competencyAsk,
  competencyAsks,
  askedSkills,
  type AskedSkill,
  linkItem,
  openClaims,
  PORTAL_TOKEN_DAYS,
  REISSUABLE,
  requestState,
  type FollowUpPolicy,
  type DeliveryFailure,
  type ListedProfileItem,
  type OpenClaim,
  type RequestChannel,
  type RequestState,
  type RequestStatus,
  type SkillAsk,
  type SkillAskRecord,
  withSkillAsks,
} from '../domain/request.ts';
import type { CandidateJob, EvidenceStore } from './evidence.ts';
import type { LinkReadStore } from './linkRead.ts';
import type { MappingStore } from './mapping.ts';
import { listedProfileClaims, type ProfileExpansionStore } from './profileExpansion.ts';
import { candidateAccess, type PeopleInReach } from './reach.ts';
import type { ApprovedRubricPort } from './repositoryRead.ts';

export type EvidenceRequest = {
  id: string;
  workspaceId: string;
  candidateId: string;
  jobId: string;
  requestedBy: string;
  message: string | null;
  status: RequestStatus;
  followUpAfterDays: number;
  followUpMaxCount: number;
  /** Automatic reminders sent so far (AIV-P1-040). */
  followUpsSent: number;
  sentAt: Date | null;
  /** How it was sent: `email` until then. */
  sentChannel: RequestChannel;
  createdAt: Date;
  /** When the worker turned the sent answers into evidence (AIV-P1-042); null or absent before. */
  ingestedAt?: Date | null;
  /** Its latest email was not delivered (AIV-P1-170), and when; null or absent while none failed. */
  deliveryFailure?: DeliveryFailure | null;
  deliveryFailedAt?: Date | null;
  /**
   * The CV-profile repository whose GitHub login the request asks the candidate to confirm (AIV-P1-187), and the login
   * she confirmed on the upload page: her own claim, shown as candidate-confirmed; the authorship cap stays.
   */
  loginSourceId?: string | null;
  confirmedLogin?: string | null;
  /** The parts of the "Practical facts" block it asks (AIV-P2-163): names only; none or absent, no block. */
  factsAsked?: FactAsk[];
};

/** A sent request whose email was not delivered (AIV-P1-170), for My desk: ids, the failure and the message sent. */
export type UndeliveredRequest = {
  requestId: string;
  candidateId: string;
  jobId: string;
  failure: DeliveryFailure;
  failedAt: Date;
  /** The message as the candidate was sent it. */
  message: string;
};

/** EmailNotDelivered.v1 as the evidence module reads it (the notifications module's event, passed in by the worker). */
export type NotDelivered = { messageId: string; causedBy: string; template: string; status: DeliveryFailure };

/** A request with its claim items and, when it asks for one, its listed-profile item (AIV-P1-210). */
export type EvidenceRequestView = EvidenceRequest & { items: OpenClaim[]; listedProfile: ListedProfileItem | null };

/**
 * Where a candidate's open request for a job stands (AIV-P1-105): ids, status, send time and the automatic reminders
 * sent (My desk's "Reminded automatically twice", AIV-P2-017) only.
 */
export type OpenRequestStatus = Pick<EvidenceRequest, 'id' | 'candidateId' | 'status' | 'sentAt' | 'followUpsSent'> &
  RequestStateView;

/** The one status chip's facts (AIV-P2-163): its state, derived with the clock at the read, and when its link stops opening. */
export type RequestStateView = { state: RequestState; expiresAt: Date | null };

/** A job's open request as the store reads it: the row's facts `requestState` derives the chip from. */
type OpenRequestRow = Pick<
  EvidenceRequest,
  'id' | 'candidateId' | 'status' | 'sentAt' | 'followUpsSent' | 'sentChannel' | 'deliveryFailure'
> & { jobId: string; expiresAt: Date | null };

/** A request that waits for an answer, as a hand-over lists it (AIV-P2-213). */
export type OpenRequestOf = Pick<EvidenceRequest, 'id' | 'candidateId' | 'jobId'>;

/** One request item as `evidence.draftRequest` reads it: its claim and, when the mapping named one, what would show it. */
export type DraftSource = { itemId: string; text: string };

/** What the model wrote for a draft (AIV-P1-038): one phrase per item, in the items' order, and two or three examples. */
export type DraftedAsks = { phrases: string[]; examples: string[] };

/**
 * A draft request and its message's parts: `drafted` null when the template stands in (no model, a refusal, a
 * rejected answer) or a message is already saved on the draft, which is then the message.
 */
export type RequestDraft = { request: EvidenceRequestView; drafted: DraftedAsks | null };

/** A sent request and its portal token, returned once (only its SHA-256 is stored). */
export type SentRequest = { request: EvidenceRequestView; portalToken: string };
/** Queues the candidate's email for a sent request, in the send's transaction; the notifications module's message id. */
export type QueueRequestEmail = (sent: SentRequest) => Promise<{ messageId: string }>;
/**
 * One draft a person sends: the message they confirmed, their follow-up choice, and how: its email queued by Credalent,
 * or a link the person copies and sends themselves (AIV-P1-204), which queues nothing. A link request is followed up as
 * an emailed one (AIV-P2-163): `sealReminders`, given when the candidate has an email on file and sending is on, seals
 * its reminder emails with the link in the send's transaction; without it no reminder goes and it turns quiet on the
 * same schedule.
 */
export type RequestSend = {
  requestId: string;
  message: string;
  followUp: boolean;
  /** The person's reason, recorded as the audit note (AIV-P1-517): `auditReasonSchema`, never an email address. */
  reason: string;
  /** The person left the listed-profile item out (AIV-P1-210): it is removed before the send. */
  withoutListedProfile?: boolean;
  /** The assistant and MCP tool the send came through (AIV-P1-235), recorded on its audit entry as `via: connector`. */
  connector?: { client: string; tool: string };
} & (
  | { channel: 'email'; queueEmail: QueueRequestEmail }
  | {
      channel: 'link';
      sealReminders?: QueueRequestEmail;
      /**
       * The link `prepareLink` made for this draft, which the person copied or shared before confirming "I sent it"
       * (AIV-P2-163): it stays the request's link. Absent, a new one is made, as for an email.
       */
      portalToken?: string;
    }
);

/** The outcomes the system records after a person sent the request; "sent" is never one of them. */
export type RequestOutcome = 'opened' | 'answered' | 'quiet';

/** The store over one workspace-scoped transaction. Every method filters by `workspaceId`. */
export type RequestStore = {
  /** `expansionId`: the listed-profile item's expansion (AIV-P1-210), or null for none. */
  insert(request: EvidenceRequest, items: OpenClaim[], expansionId: string | null): Promise<void>;
  /**
   * Adds items to a request (a competency ask joining a draft, AIV-P1-455), skipping any competency it already names;
   * how many were added. The caller checks it is still a draft.
   */
  addItems(workspaceId: string, requestId: string, items: OpenClaim[]): Promise<number>;
  /** Sets the skills one claim or ask item asks about (AIV-P1-564). The caller checks the request is a draft. */
  setSkills(workspaceId: string, requestId: string, competencyId: string, skills: SkillAsk[]): Promise<void>;
  /** What the candidates' requests for the job asked about skills, sent or not (`askedSkills` reads it). */
  skillAsks(workspaceId: string, jobId: string, candidateIds: readonly string[]): Promise<SkillAskRecord[]>;
  /** The competencies the candidate said they cannot share evidence for (`listDeclined`). */
  declined(workspaceId: string, candidateId: string, jobId: string): Promise<string[]>;
  /** Clears a draft's saved message, so its preview drafts one naming every item again; false when not a draft. */
  clearMessage(workspaceId: string, requestId: string): Promise<boolean>;
  /** Removes a draft's listed-profile item (AIV-P1-210). */
  removeListedProfile(workspaceId: string, requestId: string): Promise<void>;
  /** `forUpdate` locks the row to the transaction's end (the portal's writes, AIV-P1-041). */
  get(workspaceId: string, requestId: string, forUpdate?: boolean): Promise<EvidenceRequestView | null>;
  /**
   * Moves `from` → `to` only if the status is still `from`; false when it changed meanwhile. `sent` also stores what a
   * person sent: the time, the message as shown and the follow-up count.
   */
  setStatus(
    workspaceId: string,
    requestId: string,
    from: RequestStatus,
    to: RequestStatus,
    sent?: {
      sentAt: Date;
      message: string;
      followUpAfterDays: number;
      followUpMaxCount: number;
      sentChannel: RequestChannel;
    },
  ): Promise<boolean>;
  /** The candidate's open (not closed) request for the job, or null. */
  getOpen(workspaceId: string, candidateId: string, jobId: string): Promise<EvidenceRequestView | null>;
  /** The jobs' open (not closed) requests, without their items. */
  openForJobs(workspaceId: string, jobIds: readonly string[]): Promise<OpenRequestRow[]>;
  /** The requests this member made that wait for an answer: not answered, not closed (AIV-P2-213). */
  waitingOf(workspaceId: string, userId: string): Promise<OpenRequestOf[]>;
  /** Gives such a request to `to` while it is still `from`'s; null when it was answered, closed or moved meanwhile. */
  setRequestedBy(workspaceId: string, requestId: string, from: string, to: string): Promise<OpenRequestOf | null>;
  /** The candidate's first CV-profile repository read held down only by the missing login (AIV-P1-187), or null. */
  loginCappedSource(workspaceId: string, candidateId: string): Promise<string | null>;
  /** Sets (null clears) the login the candidate confirmed on a request that asks for one. */
  setConfirmedLogin(workspaceId: string, requestId: string, login: string | null): Promise<void>;
  /** Stores the id of the request's latest email (AIV-P1-170). */
  setEmailMessage(workspaceId: string, requestId: string, messageId: string): Promise<void>;
  /**
   * Records that the email `messageId` was not delivered, only while it is the request's latest and the request is
   * still `sent` with no failure recorded; false otherwise (an older email, a repeat, a request opened or closed).
   */
  markNotDelivered(
    workspaceId: string,
    requestId: string,
    messageId: string,
    failure: DeliveryFailure,
    at: Date,
  ): Promise<boolean>;
  /** Clears a recorded failure only if one is still recorded (compare-and-set); false when another resend cleared it. */
  clearNotDelivered(workspaceId: string, requestId: string): Promise<boolean>;
  /** The workspace's `sent` requests whose email was not delivered, oldest failure first. */
  listUndelivered(workspaceId: string): Promise<UndeliveredRequest[]>;
  /**
   * Sets a person's wording on the claim or ask items `competencyIds` of a request (AIV-P2-163), never a link item;
   * how many it changed. The caller holds the draft's row.
   */
  setWording(
    workspaceId: string,
    requestId: string,
    competencyIds: readonly string[],
    wording: string,
  ): Promise<number>;
  /** Sets or clears what the items are asked to be shown with (AIV-P1-561), never on a link item; how many changed. */
  setAsksFor(
    workspaceId: string,
    requestId: string,
    competencyIds: readonly string[],
    asksFor: AsksFor | null,
  ): Promise<number>;
  /** Sets which parts of the "Practical facts" block a request asks (AIV-P2-163). The caller holds the draft's row. */
  setFactsAsked(workspaceId: string, requestId: string, asks: readonly FactAsk[]): Promise<void>;
  /** Saves the message on a draft; false when the request is no longer a draft. */
  setMessage(workspaceId: string, requestId: string, message: string): Promise<boolean>;
  /**
   * Records automatic reminder `slot` as sent (AIV-P1-040) only if it is the next one and the request still waits;
   * false otherwise (sent already, answered, closed), so a slot delivered twice sends one reminder.
   */
  markFollowUp(workspaceId: string, requestId: string, slot: number): Promise<boolean>;
  /** When the request's link expires; null for a request never sent. */
  linkExpiry(workspaceId: string, requestId: string): Promise<Date | null>;
  insertToken(
    workspaceId: string,
    requestId: string,
    tokenHash: string,
    expiresAt: Date,
    createdAt: Date,
  ): Promise<void>;
  /** The request's current portal token hash, or null. */
  tokenHash(workspaceId: string, requestId: string): Promise<string | null>;
  /** Replaces the token only if its hash is still `fromHash` (compare-and-set); false when it changed meanwhile. */
  replaceToken(
    workspaceId: string,
    requestId: string,
    fromHash: string,
    toHash: string,
    expiresAt: Date,
    createdAt: Date,
  ): Promise<boolean>;
};

export type RequestPorts = {
  storeFor(tx: Tx): EvidenceStore;
  requestStoreFor(tx: Tx): RequestStore;
  authorize(ctx: WorkspaceContext, action: Action, resource?: JobResource): Promise<void>;
  /** Writes the entry in `ctx.tx`: the last statement before commit (AGENTS.md 3.6). */
  audit(ctx: WorkspaceContext, entry: NewEntry): Promise<void>;
  /** Writes the request's event to the outbox in `tx`, so it commits only with the change. */
  publishRequestEvent(tx: Tx, request: EvidenceRequest, status: 'sent' | RequestOutcome): Promise<void>;
  /** A new random portal token (at least 256 bits, URL-safe) and its SHA-256 hex. */
  newToken(): { token: string; hash: string };
  /** A portal token's SHA-256 hex, as `newToken` gives it. */
  hashToken(token: string): string;
  newId(): string;
  now(): Date;
  /** The workspace's follow-up policy (its settings, `followUpPolicy`), read at the send. */
  followUpSettings(ctx: WorkspaceContext): Promise<FollowUpPolicy>;
  mappingStoreFor(tx: Tx): Pick<MappingStore, 'newest'>;
  profileStoreFor(tx: Tx): Pick<ProfileExpansionStore, 'listForCandidate'>;
  /** The link reads, to check a link item names an unreadable CV link of this candidate (AIV-P1-500). */
  linkStoreFor(tx: Tx): Pick<LinkReadStore, 'find'>;
  /** The candidate's application for the job, as the intake resolver sees it for the member; null when none. */
  candidateJob: CandidateJob;
  /** The people a recruiter in a group reaches (ADR-029 point 11), to leave another job's answers out of a draft. */
  peopleInReach?: PeopleInReach | undefined;
  /** The workspaces contract's `jobsInReach`: the jobs a recruiter in a group sees; null for anyone else. */
  jobsInReach(ctx: WorkspaceContext): Promise<JobResource[] | null>;
  /** Whether a request holds any of the recruiter's own questions (AIV-P2-163): a send needs something to ask. */
  hasQuestions(tx: Tx, workspaceId: string, requestId: string): Promise<boolean>;
  /**
   * The job's approved rubric (the jobs module's read), for competency asks (AIV-P1-455, AIV-P1-466). Absent, no ask is
   * drafted and a request for one competency is refused: fails closed.
   */
  approvedRubric?: ApprovedRubricPort;
  /**
   * The `evidence.draftRequest` call through `@credalent/ai`, with the candidate's identifiers redacted; absent when the
   * app has no AI, and the template is used. Reads the identifiers in `ctx.tx`, then returns the call, which uses no
   * transaction (AIV-P1-169). The call throws on anything but a checked answer.
   */
  draftAsks?: (ctx: WorkspaceContext, candidateId: string) => Promise<(sources: DraftSource[]) => Promise<DraftedAsks>>;
  /** Ids and the error's name only (AGENTS.md 1.2). */
  logDraftFailed(requestId: string, errorType: string): void;
};

const DAY_MS = 86_400_000;

/**
 * How a use case keyed by a request id authorises (ADR-029 point 11): anyone but a recruiter in a group as before, with
 * no job; a recruiter in a group on the stored request's job, so a write on a job they only look at is refused.
 */
export const requestAccess =
  (p: Pick<RequestPorts, 'authorize' | 'requestStoreFor' | 'jobsInReach'>) =>
  async (ctx: WorkspaceContext, action: Action, requestId: string): Promise<void> => {
    const jobs = await p.jobsInReach(ctx);
    if (!jobs) return p.authorize(ctx, action);
    const stored = await p.requestStoreFor(ctx.tx).get(ctx.workspaceId, requestId);
    const job = stored && jobs.find((j) => j.jobId === stored.jobId);
    // SAFETY: a request on a job outside their reach, and no such request, are refused alike.
    if (!job) throw new ForbiddenError();
    await p.authorize(ctx, action, job);
  };
const expiry = (from: Date) => new Date(from.getTime() + PORTAL_TOKEN_DAYS * DAY_MS);

// shortcut: requests are open to admins and recruiters (`candidate.create`), as evidence recording is; hiring owners
// and interviewers reach them through an application's job once the inbox screens use them (AIV-P1-021).
export function requestUseCases(ports: RequestPorts) {
  const { storeFor, requestStoreFor, authorize, audit, publishRequestEvent, newToken, hashToken, newId, now } = ports;
  const {
    mappingStoreFor,
    profileStoreFor,
    draftAsks,
    logDraftFailed,
    followUpSettings,
    approvedRubric,
    candidateJob,
    linkStoreFor,
    hasQuestions,
  } = ports;

  const onRequest = requestAccess(ports);
  const access = candidateAccess(ports);
  /** The candidate's items for the job; for a recruiter in a group, none that entered through a job they do not see. */
  const itemsFor = async (ctx: WorkspaceContext, candidateId: string, jobId: string) => {
    const hidden = await access.otherJobSources(ctx, [candidateId]);
    return (await storeFor(ctx.tx).list(ctx.workspaceId, { candidateId }, jobId)).filter(
      (i) => !hidden.has(i.sourceId),
    );
  };

  const loadDraft = async (ctx: WorkspaceContext, requestId: string) => {
    const found = await load(ctx, requestId);
    if (found.status !== 'draft') throw new EvidenceError('request_status');
    return found;
  };

  const load = async (ctx: WorkspaceContext, requestId: string) => {
    const found = await requestStoreFor(ctx.tx).get(ctx.workspaceId, requestId);
    if (!found) throw new EvidenceError('request_not_found');
    return found;
  };

  /** What a send may ask, checked by the send and before "Copy link" makes a link the person could send (AIV-P2-163). */
  const assertAsks = async (
    ctx: WorkspaceContext,
    requestId: string,
    request: Awaited<ReturnType<typeof load>>,
    held: boolean | undefined,
  ) => {
    // Someone held (AIV-P2-160), or not assessed yet through a duplicate merge, may get only what scores nothing: the
    // recruiter's questions and the "Practical facts" block (AIV-P2-163).
    // SAFETY: mutation check: dropped this refusal -> evidence-request-facts.test.ts "a request asking about the work is refused at the send for someone held" failed
    if (held && asksAboutWork(request)) throw new EvidenceError('not_assessed');
    // Nothing to ask (the listed profile left out of a request with nothing else, an empty questions-only draft).
    if (
      !asksAboutWork(request) &&
      !request.factsAsked?.length &&
      !(await hasQuestions(ctx.tx, ctx.workspaceId, requestId))
    )
      throw new EvidenceError('nothing_to_request');
  };

  const sendAll = async (ctx: WorkspaceContext, sends: RequestSend[]): Promise<SentRequest[]> => {
    // SAFETY: a recruiter in a group is checked on every request's job before anything is written.
    if (ctx.reach) for (const { requestId } of sends) await onRequest(ctx, 'candidate.create', requestId);
    else await authorize(ctx, 'candidate.create');
    const requests = requestStoreFor(ctx.tx);
    // The policy the preview stated (AIV-P1-107): the workspace's at the send, not the draft's default.
    // An admin's change between preview and send applies the new policy; the stored row and audit say which.
    const policy = await followUpSettings(ctx);
    const done: { sent: SentRequest; entry: NewEntry }[] = [];
    // Every reason is checked before anything is written (AIV-P1-517).
    const checked = sends.map((send) => ({ ...send, reason: auditReasonSchema.parse(send.reason) }));
    for (const send of checked) {
      const { requestId, message, followUp, channel, reason } = send;
      let found = await load(ctx, requestId);
      // A closed job sends nothing (AIV-P1-478): its drafts stay drafts.
      // shortcut: the job is read, not held, so a send can commit while the job closes: the close then reads the request
      // again and closes it (`closeOne`), but its queued email still leaves, as one queued just before a close does: the
      // message carries no job for the worker's re-check. Hold the job (`holdOpen`) through the candidate job resolver if
      // pilots close jobs while sending.
      const candidateOn = await candidateJob(ctx, found.candidateId, found.jobId);
      assertJobOpen(candidateOn);
      const hadListedProfile = found.listedProfile !== null;
      if (!canMove(found.status, 'sent', 'user')) throw new EvidenceError('request_status');
      // Checked on the request as it would go: without the listed profile when the person left it out.
      const outgoing = send.withoutListedProfile ? { ...found, listedProfile: null } : found;
      await assertAsks(ctx, requestId, outgoing, candidateOn?.held);
      if (send.withoutListedProfile && found.listedProfile) {
        await requests.removeListedProfile(ctx.workspaceId, requestId);
        found = outgoing;
      }
      const sentAt = now();
      // A link `prepareLink` made for this draft is the one the person copied: it stays, with its days from the send.
      // Any other send makes a new link, which replaces a prepared one (the person chose email after all).
      const prepared = await requests.tokenHash(ctx.workspaceId, requestId);
      const kept = send.channel === 'link' ? send.portalToken : undefined;
      const { token, hash } = kept === undefined ? newToken() : { token: kept, hash: hashToken(kept) };
      // SAFETY: a kept link must be this draft's current one: a link replaced since it was copied is never sealed.
      if (kept !== undefined && prepared !== hash) throw new EvidenceError('request_status');
      // A link request is followed up too (AIV-P2-163): its slots remind by email when one is sealed, else go quiet.
      const followUpMaxCount = followUp ? policy.maxCount : 0;
      const sent = { sentAt, message, followUpAfterDays: policy.afterDays, followUpMaxCount, sentChannel: channel };
      // Compare-and-set from draft: of two racing sends only one moves the row, so only one email or link is made.
      if (!(await requests.setStatus(ctx.workspaceId, requestId, 'draft', 'sent', sent)))
        throw new EvidenceError('request_status');
      if (prepared === null) await requests.insertToken(ctx.workspaceId, requestId, hash, expiry(sentAt), sentAt);
      else if (!(await requests.replaceToken(ctx.workspaceId, requestId, prepared, hash, expiry(sentAt), sentAt)))
        throw new EvidenceError('request_status');
      const request = { ...found, status: 'sent' as const, ...sent };
      await publishRequestEvent(ctx.tx, request, 'sent');
      // SAFETY: "sent" by email only with its email queued in the same transaction; a failure rolls the send back.
      if (send.channel === 'email') {
        const { messageId } = await send.queueEmail({ request, portalToken: token });
        await requests.setEmailMessage(ctx.workspaceId, requestId, messageId);
      } else if (followUpMaxCount > 0) await send.sealReminders?.({ request, portalToken: token });
      done.push({
        sent: { request, portalToken: token },
        entry: {
          action: 'evidence_request.sent',
          subject: { type: 'evidence_request', id: requestId },
          note: reason,
          before: { status: found.status },
          after: {
            status: 'sent',
            // The job's audit trail finds the request by its job (AIV-P1-476).
            jobId: found.jobId,
            candidateId: found.candidateId,
            followUpAfterDays: policy.afterDays,
            followUpMaxCount,
            channel,
            // The link items by source id (AIV-P1-500): opaque ids, never the address.
            ...(found.items.some((i) => i.sourceId) && {
              linkSources: found.items.flatMap((i) => (i.sourceId ? [i.sourceId] : [])).join(','),
            }),
            // Whether the listed-profile item went out or the person left it out (AIV-P1-210).
            ...(hadListedProfile && { listedProfile: found.listedProfile !== null }),
            ...(send.connector && { via: 'connector', client: send.connector.client, tool: send.connector.tool }),
          },
        },
      });
    }
    for (const { entry } of done) await audit(ctx, entry);
    return done.map(({ sent }) => sent);
  };

  /** For a recruiter in a group, the jobs they see by id (ADR-029 point 11); null for anyone else. */
  const reachOf = async (ctx: WorkspaceContext) => {
    const jobs = await ports.jobsInReach(ctx);
    // Keyed in lower case: a job id may be asked in any case, and the stored one is lower.
    return jobs && new Map(jobs.map((job) => [job.jobId.toLowerCase(), job]));
  };

  const openRequestsOf = async (
    ctx: WorkspaceContext,
    jobIds: readonly string[],
  ): Promise<Map<string, OpenRequestStatus[]>> => {
    // Workspace-wide roles, so no job's scope needs checking, but for a recruiter in a group (ADR-029 point 11), who
    // reads the requests of the jobs they see only.
    const mine = await reachOf(ctx);
    if (!mine) await authorize(ctx, 'evidence_request.view');
    const seen = mine ? jobIds.filter((id) => mine.has(id.toLowerCase())) : jobIds;
    for (const id of mine ? seen : []) await authorize(ctx, 'evidence_request.view', mine?.get(id.toLowerCase()));
    const byJob = new Map<string, OpenRequestStatus[]>();
    const at = now();
    for (const { jobId, sentChannel, deliveryFailure, ...open } of await requestStoreFor(ctx.tx).openForJobs(
      ctx.workspaceId,
      seen,
    )) {
      const state = requestState({ status: open.status, sentChannel, deliveryFailure }, open.expiresAt, at);
      byJob.set(jobId, [...(byJob.get(jobId) ?? []), { ...open, state }]);
    }
    return byJob;
  };

  const newRequest = (ctx: WorkspaceContext, candidateId: string, jobId: string, loginSourceId: string | null) =>
    ({
      id: newId(),
      workspaceId: ctx.workspaceId,
      candidateId,
      jobId,
      requestedBy: ctx.userId,
      message: null,
      status: 'draft',
      followUpAfterDays: DEFAULT_FOLLOW_UP.afterDays,
      followUpMaxCount: DEFAULT_FOLLOW_UP.maxCount,
      followUpsSent: 0,
      sentAt: null,
      sentChannel: 'email',
      createdAt: now(),
      loginSourceId,
    }) satisfies EvidenceRequest;

  /**
   * Closes one request, authorised and audited. The move is compare-and-set on the status just read, so a request that
   * changed meanwhile is read again. `keepAnswered` (a job closing) leaves an answered or closed one as it is: an
   * answer that arrives during the close stays unread, never closed (AIV-P1-786).
   */
  const closeOne = async (ctx: WorkspaceContext, requestId: string, keepAnswered: boolean) => {
    // A recruiter in a group is checked on the stored request's job (ADR-029 point 11): one outside their reach, or
    // no such request, is refused alike.
    const mine = await reachOf(ctx);
    const stored = mine && (await requestStoreFor(ctx.tx).get(ctx.workspaceId, requestId));
    await authorize(ctx, 'candidate.create', (stored && mine?.get(stored.jobId.toLowerCase())) ?? undefined);
    for (;;) {
      const found = await load(ctx, requestId);
      // SAFETY: mutation check: removed this return -> client-share.test.ts "answer that arrives during a close" failed
      if (keepAnswered && (found.status === 'answered' || found.status === 'closed')) return;
      if (!canMove(found.status, 'closed', 'user')) throw new EvidenceError('request_status');
      if (await requestStoreFor(ctx.tx).setStatus(ctx.workspaceId, requestId, found.status, 'closed')) {
        await audit(ctx, {
          action: 'evidence_request.closed',
          subject: { type: 'evidence_request', id: requestId },
          before: { status: found.status },
          after: { status: 'closed', jobId: found.jobId, candidateId: found.candidateId },
        });
        return;
      }
      if (!keepAnswered) throw new EvidenceError('request_status');
    }
  };

  /**
   * A draft with nothing about the work in it (AIV-P2-163), for the recruiter's own questions and the "Practical facts"
   * block: the candidate's open request when there is one, else a new empty draft. Nothing in it scores, so it is open
   * to someone held (AIV-P2-160); the send refuses it until it asks something.
   */
  const questionsOnlyDraft = async (ctx: WorkspaceContext, candidateId: string, jobId: string, onJob: boolean) => {
    // SAFETY: only for a candidate on the job, as for asks: another workspace's id drafts nothing (AGENTS.md 1.3, 1.4).
    if (!onJob) throw new EvidenceError('not_found');
    const requests = requestStoreFor(ctx.tx);
    const open = await requests.getOpen(ctx.workspaceId, candidateId, jobId);
    if (open) return open;
    const request = newRequest(ctx, candidateId, jobId, null);
    await requests.insert(request, [], null);
    await audit(ctx, {
      action: 'evidence_request.created',
      subject: { type: 'evidence_request', id: request.id },
      after: { candidateId, jobId, items: 0, questionsOnly: true },
    });
    return { ...request, items: [], listedProfile: null };
  };

  return {
    /**
     * A draft naming the candidate's open claims for the job or, with none, a competency ask for each competency of the
     * approved rubric nothing on file speaks to (AIV-P1-466); when their CV lists a GitHub profile Credalent could not
     * read, one listed-profile item (AIV-P1-210); with the default follow-up policy. With `competencyId` (a matrix cell,
     * AIV-P1-455) it asks for that competency unless an open claim already does, and joins the candidate's open draft
     * for the job (audited `evidence_request.edited`; nothing changes, nor is audited, when it already asks about it); a
     * request already sent is returned unchanged. With `linkSourceId` (AIV-P1-500) it adds the link item for a CV link
     * that could not be read, the same way (one per source per request); `link_not_requestable` for any other source.
     * With `skillId` (AIV-P1-564) it asks to be shown that required skill, as `competencyId` asks for a competency:
     * `skill_asked` when it was already asked of them.
     * With `questionsOnly` (AIV-P2-163) it returns the open request, or makes an empty draft for the recruiter's own
     * questions and the "Practical facts" block, also for someone held. Throws `not_assessed` for someone held otherwise
     * (AIV-P2-160), `EvidenceError('not_on_rubric')` for a competency not on the
     * approved rubric, `nothing_to_request` "Nothing rests on a claim for this job" and creates nothing when there is
     * nothing to ask, and `open_request` when the candidate already has an open request for the job.
     */
    async createDraftRequest(
      ctx: WorkspaceContext,
      input: {
        candidateId: string;
        jobId: string;
        competencyId?: string;
        linkSourceId?: string;
        /** `platform:key` or `workspace:key`, a required skill of the approved rubric. */
        skillId?: string;
        questionsOnly?: true;
      },
    ): Promise<EvidenceRequestView> {
      // The candidate's application for the job (the intake resolver): a job-scoped member is checked on it.
      const job = await candidateJob(ctx, input.candidateId, input.jobId);
      await authorize(ctx, 'candidate.create', job ?? undefined);
      // A closed job asks nobody for anything (AIV-P1-478).
      assertJobOpen(job);
      if (input.questionsOnly) return questionsOnlyDraft(ctx, input.candidateId, input.jobId, job !== null);
      // The draft asks about what the work does not show, so the assessment comes first (AIV-P2-160).
      // SAFETY: mutation check: dropped this refusal -> held-applications.test.ts "Interview and evidence request" failed
      if (job?.held) throw new EvidenceError('not_assessed');
      const rubric = (await approvedRubric?.(ctx.tx, ctx.workspaceId, input.jobId)) ?? null;
      // SAFETY: the ask text is the approved rubric's line for a competency on it, never anything the client sent.
      const asked =
        input.competencyId === undefined ? null : rubric?.competencies.find((c) => c.id === input.competencyId);
      if (asked === undefined) throw new EvidenceError('not_on_rubric');
      // SAFETY: the skill's words are the approved rubric's own, never anything the client sent.
      const skill =
        input.skillId === undefined ? null : rubric?.skills?.find((s) => `${s.source}:${s.skillKey}` === input.skillId);
      if (skill === undefined) throw new EvidenceError('not_on_rubric');
      // SAFETY: a link item names a CV link of this candidate that could not be read, never any other source (AIV-P1-500).
      const linkSource =
        input.linkSourceId === undefined ? null : await linkStoreFor(ctx.tx).find(ctx.workspaceId, input.linkSourceId);
      if (input.linkSourceId !== undefined) {
        const read = linkSource?.read;
        if (read?.candidateId !== input.candidateId || read.via !== 'cv' || read.status !== 'not_reachable')
          throw new EvidenceError('link_not_requestable');
      }
      const links = linkSource ? [linkItem(linkSource.read.sourceId, linkSource.read.url)] : [];
      const stored = await itemsFor(ctx, input.candidateId, input.jobId);
      const claims = openClaims(input.jobId, stored);
      const asks =
        linkSource || skill
          ? []
          : asked
            ? claims.some((c) => c.competencyId === asked.id)
              ? []
              : [competencyAsk(asked)]
            : competencyAsks(input.jobId, rubric?.competencies ?? [], stored, claims);
      if (asked || linkSource || skill) {
        if (!job) throw new EvidenceError('not_found');
        if (skill) {
          // SAFETY: a skill already asked of them is never asked again (AIV-P1-564).
          const before = askedSkills(
            await requestStoreFor(ctx.tx).skillAsks(ctx.workspaceId, input.jobId, [input.candidateId]),
          );
          if (before.some((a) => a.skillId === input.skillId)) throw new EvidenceError('skill_asked');
        }
        const open = await requestStoreFor(ctx.tx).getOpen(ctx.workspaceId, input.candidateId, input.jobId);
        if (open && skill) {
          if (open.status !== 'draft') return open;
          const next = withSkillAsks(open.items, [skill], rubric?.competencies ?? []);
          const changed = next.filter((i) => !open.items.includes(i));
          if (changed.length === 0) return open;
          const store = requestStoreFor(ctx.tx);
          for (const item of changed)
            if (open.items.some((i) => i.competencyId === item.competencyId))
              await store.setSkills(ctx.workspaceId, open.id, item.competencyId, item.skills ?? []);
            else await store.addItems(ctx.workspaceId, open.id, [item]);
          const cleared = open.message !== null && (await store.clearMessage(ctx.workspaceId, open.id));
          await audit(ctx, {
            action: 'evidence_request.edited',
            subject: { type: 'evidence_request', id: open.id },
            after: { status: 'draft', skills: 1, ...(cleared && { messageCleared: true }) },
          });
          return { ...open, ...(cleared && { message: null }), items: next };
        }
        if (open) {
          // The same competency or link is never asked twice in one request.
          const added = [...asks, ...links].filter((a) => !open.items.some((i) => i.competencyId === a.competencyId));
          if (open.status !== 'draft' || added.length === 0) return open;
          const store = requestStoreFor(ctx.tx);
          // A second click racing the first adds nothing and audits nothing.
          if ((await store.addItems(ctx.workspaceId, open.id, added)) === 0) return open;
          // A message a person saved names only the items it had: drop it, so the preview drafts one naming the ask too.
          const cleared = open.message !== null && (await store.clearMessage(ctx.workspaceId, open.id));
          await audit(ctx, {
            action: 'evidence_request.edited',
            subject: { type: 'evidence_request', id: open.id },
            // Counts only, never the ask's text (AGENTS.md 1.2).
            after: {
              status: 'draft',
              ...(links.length > 0 ? { links: added.length } : { asks: added.length }),
              ...(cleared && { messageCleared: true }),
            },
          });
          return { ...open, ...(cleared && { message: null }), items: [...open.items, ...added] };
        }
      }
      // SAFETY: asks name the job's rubric, so only for a candidate on that job: an id from another workspace, or of
      // someone never on the job, drafts nothing (AGENTS.md 1.3, 1.4). Claims need no such check: they are her items.
      if ((asks.length > 0 || links.length > 0 || skill) && !job) throw new EvidenceError('not_found');
      // A request for one skill asks that skill alone: nothing else she did not choose.
      const items = skill ? withSkillAsks([], [skill], rubric?.competencies ?? []) : [...claims, ...asks, ...links];
      // At most one per request (the table's key): the first by login.
      const [listed] = listedProfileClaims(
        await profileStoreFor(ctx.tx).listForCandidate(ctx.workspaceId, input.candidateId),
      );
      const requests = requestStoreFor(ctx.tx);
      // A repository the authorship cap holds down only for want of a login (AIV-P1-187): ask her to confirm it.
      const loginSourceId = await requests.loginCappedSource(ctx.workspaceId, input.candidateId);
      if (items.length === 0 && !listed && !loginSourceId) throw new EvidenceError('nothing_to_request');
      const listedProfile = listed ? { expansionId: listed.id, login: listed.login } : null;
      const request = newRequest(ctx, input.candidateId, input.jobId, loginSourceId);
      await requests.insert(request, items, listedProfile?.expansionId ?? null);
      await audit(ctx, {
        action: 'evidence_request.created',
        subject: { type: 'evidence_request', id: request.id },
        after: {
          candidateId: request.candidateId,
          jobId: request.jobId,
          items: items.length,
          ...(asks.length > 0 && { asks: asks.length }),
          ...(skill && { skills: 1 }),
          ...(links.length > 0 && { links: links.length }),
          ...(listedProfile && { listedProfile: true }),
          // That it asks, never the login (AGENTS.md 1.2).
          ...(loginSourceId && { confirmLogin: true }),
        },
      });
      return { ...request, items, listedProfile };
    },

    /**
     * The drafts of one confirmed preview (AIV-P2-119, AIV-P1-564): one request per candidate, naming exactly the
     * competencies and skills given, in one transaction, every audit entry last. A competency with an open claim is
     * asked by that claim, else by the rubric's "Evidence expected" line. Skipped, with why: someone held
     * (`not_assessed`), with an open request, or with nothing left to ask (every skill asked already). A candidate not
     * on the job, a closed job or a competency or skill off the approved rubric refuses the whole call. Sends nothing.
     * Admins and recruiters.
     */
    async createDraftRequests(
      ctx: WorkspaceContext,
      jobId: string,
      targets: readonly { candidateId: string; competencyIds: readonly string[]; skillIds: readonly string[] }[],
    ): Promise<{
      drafted: string[];
      skipped: { candidateId: string; reason: 'not_assessed' | 'open_request' | 'nothing_to_request' }[];
    }> {
      const [first] = targets;
      const scope = first ? await candidateJob(ctx, first.candidateId, jobId) : null;
      // SAFETY: mutation check: removed this authorize -> evidence-gap-requests.test.ts "Hiring owners cannot draft" failed
      await authorize(ctx, 'candidate.create', scope ?? undefined);
      const rubric = (await approvedRubric?.(ctx.tx, ctx.workspaceId, jobId)) ?? null;
      const requests = requestStoreFor(ctx.tx);
      const before = askedSkills(
        await requests.skillAsks(
          ctx.workspaceId,
          jobId,
          targets.map((t) => t.candidateId),
        ),
      );
      const drafted: string[] = [];
      const skipped: { candidateId: string; reason: 'not_assessed' | 'open_request' | 'nothing_to_request' }[] = [];
      const entries: NewEntry[] = [];
      for (const { candidateId, competencyIds, skillIds } of targets) {
        const job = await candidateJob(ctx, candidateId, jobId);
        // SAFETY: only for a candidate on this job (AGENTS.md 1.3, 1.4): another workspace's id drafts nothing.
        if (!job) throw new EvidenceError('not_found');
        assertJobOpen(job);
        const named = (rubric?.competencies ?? []).filter((c) => competencyIds.includes(c.id));
        const skills = (rubric?.skills ?? []).filter((s) => skillIds.includes(`${s.source}:${s.skillKey}`));
        // SAFETY: the words are the approved rubric's own; an id it does not have is refused, never drafted.
        if (named.length !== new Set(competencyIds).size || skills.length !== new Set(skillIds).size)
          throw new EvidenceError('not_on_rubric');
        const skip = (reason: (typeof skipped)[number]['reason']) => skipped.push({ candidateId, reason });
        if (job.held) {
          skip('not_assessed');
          continue;
        }
        if (await requests.getOpen(ctx.workspaceId, candidateId, jobId)) {
          skip('open_request');
          continue;
        }
        const stored = await itemsFor(ctx, candidateId, jobId);
        const claims = openClaims(jobId, stored).filter((c) => competencyIds.includes(c.competencyId));
        const asks = named.filter((c) => !claims.some((x) => x.competencyId === c.id)).map(competencyAsk);
        // SAFETY: mutation check: dropped this filter -> evidence-gap-requests.test.ts "No repeat asks" failed
        const fresh = skills.filter(
          (s) => !before.some((a) => a.candidateId === candidateId && a.skillId === `${s.source}:${s.skillKey}`),
        );
        const items = withSkillAsks([...claims, ...asks], fresh, rubric?.competencies ?? []);
        if (items.length === 0) {
          skip('nothing_to_request');
          continue;
        }
        const request = newRequest(ctx, candidateId, jobId, null);
        await requests.insert(request, items, null);
        drafted.push(candidateId);
        entries.push({
          action: 'evidence_request.created',
          subject: { type: 'evidence_request', id: request.id },
          after: {
            candidateId,
            jobId,
            items: items.length,
            ...(asks.length > 0 && { asks: asks.length }),
            ...(fresh.length > 0 && { skills: fresh.length }),
          },
        });
      }
      for (const entry of entries) await audit(ctx, entry);
      return { drafted, skipped };
    },

    /**
     * The skills already asked of these candidates for the job (AIV-P1-564), with when: what is never asked again and
     * what a gap's state reads "Requested" from. For whoever may see them on the job (`candidate.view`).
     */
    async listSkillAsks(ctx: WorkspaceContext, jobId: string, candidateIds: readonly string[]): Promise<AskedSkill[]> {
      const [first] = candidateIds;
      const scope = first ? await candidateJob(ctx, first, jobId) : null;
      await authorize(ctx, 'candidate.view', scope ?? undefined);
      return askedSkills(await requestStoreFor(ctx.tx).skillAsks(ctx.workspaceId, jobId, candidateIds));
    },

    /**
     * The competencies the candidate said they cannot share evidence for on this job (AIV-P1-783), by their latest answer
     * on each, with nothing given beside it. Never a mark against them. Every role granted the job, as their answers are.
     */
    async listDeclined(ctx: WorkspaceContext, candidateId: string, jobId: string): Promise<string[]> {
      await authorize(ctx, 'candidate.view', (await candidateJob(ctx, candidateId, jobId)) ?? undefined);
      return requestStoreFor(ctx.tx).declined(ctx.workspaceId, candidateId, jobId);
    },

    /**
     * A person sends the draft with the message they confirmed (stored as sent) and their follow-up choice (`false`:
     * none, AIV-P1-040 reads it): it becomes "sent", a portal token is issued (stored hashed, valid 30 days) and
     * returned once, `EvidenceRequestSent.v1` is written, and `queueEmail` queues the candidate's email in `ctx.tx`.
     * They commit together: when queuing throws, nothing is saved and the request stays a draft, "Not sent", to send
     * again (AIV-P2-063). Throws `EvidenceError('request_status')` for anything but a draft, so a second send of the
     * same request (a double click, a retry) sends nothing.
     */
    async sendRequest(
      ctx: WorkspaceContext,
      requestId: string,
      choice: { message: string; followUp: boolean; reason: string },
      queueEmail: QueueRequestEmail,
    ): Promise<SentRequest> {
      const [sent] = await sendAll(ctx, [{ requestId, ...choice, channel: 'email', queueEmail }]);
      // Unreachable: sendAll returns one result per send or throws; this only narrows the type.
      if (!sent) throw new EvidenceError('request_status');
      return sent;
    },

    /**
     * Several drafts sent in one transaction, each as `sendRequest` does, all or none: every audit entry is written
     * after every other write, the last statements before commit (AGENTS.md 3.6).
     */
    sendRequests: (ctx: WorkspaceContext, sends: RequestSend[]): Promise<SentRequest[]> => sendAll(ctx, sends),

    /**
     * "Copy link" and "Share on WhatsApp" on a draft (AIV-P2-163): its portal link, returned once (only its SHA-256 is
     * stored), for the person to send themselves. The draft stays a draft, so the link opens nothing (the portal opens
     * only a sent request) until the person confirms "I sent it", which sends it by `sendRequests` with this token; a
     * second call replaces the link. Nothing is sent, queued or audited: the send is. Admins and recruiters. Throws
     * `EvidenceError('request_status')` unless a draft, `not_assessed` when it asks a held person about the work,
     * `nothing_to_request` when it asks nothing, and refuses a closed job.
     */
    async prepareLink(ctx: WorkspaceContext, requestId: string): Promise<SentRequest> {
      await onRequest(ctx, 'candidate.create', requestId);
      const found = await loadDraft(ctx, requestId);
      // As the send checks them, so a link the person shares can be sent.
      const candidateOn = await candidateJob(ctx, found.candidateId, found.jobId);
      assertJobOpen(candidateOn);
      await assertAsks(ctx, requestId, found, candidateOn?.held);
      const requests = requestStoreFor(ctx.tx);
      const current = await requests.tokenHash(ctx.workspaceId, requestId);
      const at = now();
      const { token, hash } = newToken();
      if (current === null) await requests.insertToken(ctx.workspaceId, requestId, hash, expiry(at), at);
      else if (!(await requests.replaceToken(ctx.workspaceId, requestId, current, hash, expiry(at), at)))
        throw new EvidenceError('request_status');
      return { request: found, portalToken: token };
    },

    /**
     * "Make a new link" (AIV-P1-204): a link request still waiting for the candidate gets a new portal token, valid 30
     * days, returned once (only its SHA-256 is stored); the old link opens nothing from then on. Audited
     * (`evidence_request.link_reissued`) last. Throws `EvidenceError('request_status')` for an emailed request, one no
     * longer waiting, or when another reissue replaced the token first (a double click issues one link). Reminders still
     * to come are sealed again with the new link through `sealReminders` (AIV-P2-163), as the send sealed them.
     */
    async reissuePortalLink(
      ctx: WorkspaceContext,
      requestId: string,
      sealReminders?: QueueRequestEmail,
    ): Promise<SentRequest> {
      await onRequest(ctx, 'candidate.create', requestId);
      // Not locked: a lock would queue a double click's two reissues one after the other, and the second would read
      // the first's new hash and issue a second link. A close or answer racing it leaves a link that opens nothing.
      const found = await load(ctx, requestId);
      const requests = requestStoreFor(ctx.tx);
      const at = now();
      // An emailed request too once its link has expired (AIV-P2-163): the person sends the new link themselves.
      const expired = requestState(found, await requests.linkExpiry(ctx.workspaceId, requestId), at) === 'expired';
      if (!REISSUABLE.includes(found.status) || (found.sentChannel !== 'link' && !expired))
        throw new EvidenceError('request_status');
      const current = await requests.tokenHash(ctx.workspaceId, requestId);
      const { token, hash } = newToken();
      if (current === null || !(await requests.replaceToken(ctx.workspaceId, requestId, current, hash, expiry(at), at)))
        throw new EvidenceError('request_status');
      if (found.followUpsSent < found.followUpMaxCount) await sealReminders?.({ request: found, portalToken: token });
      await audit(ctx, {
        action: 'evidence_request.link_reissued',
        subject: { type: 'evidence_request', id: requestId },
        after: { status: found.status, channel: found.sentChannel },
      });
      return { request: found, portalToken: token };
    },

    /** The workspace's sent requests whose email was not delivered (AIV-P1-170), oldest first. Admins and recruiters. */
    async listUndeliveredRequests(ctx: WorkspaceContext): Promise<UndeliveredRequest[]> {
      // A recruiter in a group reads those of the jobs they work on (ADR-029 point 11), not a refusal: the bell and My
      // desk ask this for everyone.
      const mine = await reachOf(ctx);
      if (!mine) await authorize(ctx, 'candidate.create');
      const rows = await requestStoreFor(ctx.tx).listUndelivered(ctx.workspaceId);
      return mine
        ? rows.filter((r) => mine.has(r.jobId.toLowerCase()) && !ctx.reach?.lookJobIds.includes(r.jobId))
        : rows;
    },

    /**
     * "Send again" on My desk (AIV-P1-170), only from a person's confirm: a sent request whose email was not delivered
     * gets a new email with the message it was sent with and a new portal link (the old one opens nothing), returned
     * once; the failure is cleared and the new email's id stored. Audited (`evidence_request.resent`) last. Throws
     * `EvidenceError('request_status')` for any other request, or when a racing resend cleared the failure first.
     */
    async resendRequest(ctx: WorkspaceContext, requestId: string, queueEmail: QueueRequestEmail): Promise<SentRequest> {
      await onRequest(ctx, 'candidate.create', requestId);
      const found = await load(ctx, requestId);
      if (found.status !== 'sent' || found.sentChannel !== 'email' || !found.deliveryFailedAt || found.message === null)
        throw new EvidenceError('request_status');
      const requests = requestStoreFor(ctx.tx);
      // SAFETY: compare-and-set on the recorded failure: of two racing resends (a double click) only one sends.
      if (!(await requests.clearNotDelivered(ctx.workspaceId, requestId))) throw new EvidenceError('request_status');
      const current = await requests.tokenHash(ctx.workspaceId, requestId);
      const at = now();
      const { token, hash } = newToken();
      if (current === null || !(await requests.replaceToken(ctx.workspaceId, requestId, current, hash, expiry(at), at)))
        throw new EvidenceError('request_status');
      const request = { ...found, deliveryFailure: null, deliveryFailedAt: null };
      const { messageId } = await queueEmail({ request, portalToken: token });
      await requests.setEmailMessage(ctx.workspaceId, requestId, messageId);
      await audit(ctx, {
        action: 'evidence_request.resent',
        subject: { type: 'evidence_request', id: requestId },
        before: { status: 'not_delivered', failure: found.deliveryFailure ?? null },
        after: { status: 'sent' },
      });
      return { request, portalToken: token };
    },

    /** A person closes the request. Audited. Throws `EvidenceError('request_status')` when it is already closed. */
    async closeRequest(ctx: WorkspaceContext, requestId: string): Promise<void> {
      await closeOne(ctx, requestId, false);
    },

    /** Admins (`member.invite`, AIV-P2-213): the requests this member made that wait for an answer, drafts included. */
    async listOpenRequestsOf(ctx: WorkspaceContext, userId: string): Promise<OpenRequestOf[]> {
      await authorize(ctx, 'member.invite');
      return requestStoreFor(ctx.tx).waitingOf(ctx.workspaceId, userId);
    },

    /**
     * Admins (AIV-P2-213): `to` becomes who asked, so the answer reaches them. The candidate is told nothing and their
     * link stays; `alongside` changes who their reminders come from, before the audit entry. Throws `request_status` when it was answered or closed meanwhile, or is not `from`'s.
     * The caller checks that `to` may hold it (the workspaces contract's `whoMayHold`): this module knows no members.
     */
    async handOverRequest(
      ctx: WorkspaceContext,
      requestId: string,
      who: { from: string; to: string },
      alongside?: () => Promise<void>,
    ): Promise<void> {
      await authorize(ctx, 'member.invite');
      const moved = await requestStoreFor(ctx.tx).setRequestedBy(ctx.workspaceId, requestId, who.from, who.to);
      if (!moved) throw new EvidenceError('request_status');
      await alongside?.();
      await audit(ctx, {
        action: 'evidence_request.handed_over',
        subject: { type: 'evidence_request', id: requestId },
        before: { requestedBy: who.from },
        after: { requestedBy: who.to, jobId: moved.jobId, candidateId: moved.candidateId },
      });
    },

    /** The candidate's open request for the job, whatever its status but closed, or null. Admins and recruiters. */
    async getOpenRequest(
      ctx: WorkspaceContext,
      candidateId: string,
      jobId: string,
    ): Promise<(EvidenceRequestView & RequestStateView) | null> {
      // A recruiter in a group names the job they see (ADR-029 point 11): a read, so also one they only look at.
      const mine = await reachOf(ctx);
      if (mine) await authorize(ctx, 'evidence_request.view', mine.get(jobId.toLowerCase()));
      else await authorize(ctx, 'candidate.create');
      const requests = requestStoreFor(ctx.tx);
      const found = await requests.getOpen(ctx.workspaceId, candidateId, jobId);
      if (!found) return null;
      const expiresAt = await requests.linkExpiry(ctx.workspaceId, found.id);
      return { ...found, expiresAt, state: requestState(found, expiresAt, now()) };
    },

    /**
     * The status chip's state alone for the candidate's open request on the job (AIV-P2-163), or null: for everyone on
     * the job but interviewers, as the job's evidence by competency is (`evidence.matrix`), so a hiring owner sees where
     * the request stands, never its message, items or answers.
     */
    async getRequestState(ctx: WorkspaceContext, candidateId: string, jobId: string): Promise<RequestState | null> {
      await authorize(ctx, 'evidence.matrix', (await candidateJob(ctx, candidateId, jobId)) ?? undefined);
      const requests = requestStoreFor(ctx.tx);
      const found = await requests.getOpen(ctx.workspaceId, candidateId, jobId);
      return found && requestState(found, await requests.linkExpiry(ctx.workspaceId, found.id), now());
    },

    async listOpenRequests(ctx: WorkspaceContext, jobId: string) {
      // The one job's, whatever the case of the id asked: the map is keyed by the stored id.
      const [open = []] = (await openRequestsOf(ctx, [jobId])).values();
      return open;
    },

    listOpenRequestsForJobs: openRequestsOf,

    /**
     * What closing a job ends (AIV-P1-478): every open request but the answered ones, which wait for a person to read
     * them, so a close never marks an unread answer as done (AIV-P1-786). Each close authorises and audits itself.
     */
    async closeUnansweredRequests(ctx: WorkspaceContext, jobId: string): Promise<void> {
      const [open = []] = (await openRequestsOf(ctx, [jobId])).values();
      for (const { id } of open) await closeOne(ctx, id, true);
    },

    /**
     * The parts of a draft's message (AIV-P1-038): the model's phrase for each item and its examples, from the items
     * and, for each, the mapping's "What would change this" for its competency (AIV-P1-027). Nothing else about the
     * candidate reaches the model. `drafted` is null, and the caller shows its template, when a message is already saved
     * on the draft or the model is unavailable, refuses or answers off the contract. Nothing is saved or sent. `again`
     * ("Try again", AIV-P1-783) asks the model also over a saved message, which stays saved until a person's edit.
     * Throws `EvidenceError('request_status')` unless a draft. The draft and what the model reads are read, and the
     * member authorised, in one `inWorkspace` step; the model is asked after it, with no transaction open (AIV-P1-169).
     */
    async draftRequestMessage(inWorkspace: InWorkspace, requestId: string, again = false): Promise<RequestDraft> {
      const { request, sources, ask } = await inWorkspace(async (ctx) => {
        await onRequest(ctx, 'candidate.create', requestId);
        const found = await loadDraft(ctx, requestId);
        // A competency ask is phrased by the template, never the model (AIV-P1-455): only claims reach it.
        const claimed = found.items.filter((i) => i.itemId !== null);
        // A request asking only for the listed profile has no claim to phrase: its template asks for the repository.
        if ((found.message !== null && !again) || !draftAsks || claimed.length === 0)
          return { request: found, sources: [], ask: null };
        const mapping = await mappingStoreFor(ctx.tx).newest(ctx.workspaceId, found.candidateId, found.jobId);
        // One source per claim sentence (AIV-P1-172): a claim on two competencies is asked once.
        // Heaviest competency first, as every list of the request shows them (AIV-P1-689).
        const rubric = await approvedRubric?.(ctx.tx, ctx.workspaceId, found.jobId);
        const read = claimGroups(inAskOrder(claimed, rubric?.competencies ?? [])).flatMap(
          ({ itemId, claim, competencyIds }) => {
            const shows = competencyIds.flatMap(
              (id) => mapping?.changes.find((c) => c.competencyId === id && c.text)?.text ?? [],
            );
            return itemId === null
              ? []
              : [{ itemId, text: [claim, ...shows.map((text) => `Evidence that would show it: ${text}`)].join('\n') }];
          },
        );
        return { request: found, sources: read, ask: await draftAsks(ctx, found.candidateId) };
      });
      if (!ask) return { request, drafted: null };
      try {
        // SAFETY: no transaction of ours is open here: a slow model holds no pooled connection (AIV-P1-169). An
        // `inWorkspace` that reuses an open transaction (request_evidence, AIV-P1-235) keeps its own open, by its shortcut.
        return { request, drafted: await ask(sources) };
      } catch (error) {
        logDraftFailed(requestId, error instanceof Error ? error.name : 'unknown');
        // The template stands in for the drafted message (AIV-P1-125).
        await recordFallback('evidence.draftRequest', request.workspaceId, request.jobId);
        return { request, drafted: null };
      }
    },

    /**
     * A person's edit of a draft's message, saved on the draft; nothing is sent. Audited with the actor and time, never
     * the text. Throws `EvidenceError('request_status')` unless a draft.
     */
    async saveRequestMessage(
      ctx: WorkspaceContext,
      requestId: string,
      message: string,
      connector?: { client: string; tool: string },
    ): Promise<void> {
      await onRequest(ctx, 'candidate.create', requestId);
      await loadDraft(ctx, requestId);
      if (!(await requestStoreFor(ctx.tx).setMessage(ctx.workspaceId, requestId, message)))
        throw new EvidenceError('request_status');
      await audit(ctx, {
        action: 'evidence_request.edited',
        subject: { type: 'evidence_request', id: requestId },
        // From the assistant (AIV-P1-235) the message is the one its preview showed, not the person's own edit.
        after: {
          status: 'draft',
          ...(connector && { via: 'connector', client: connector.client, tool: connector.tool }),
        },
      });
    },

    /** The request with its items, or null when the workspace has none. Admins and recruiters. */
    async getRequest(ctx: WorkspaceContext, requestId: string): Promise<EvidenceRequestView | null> {
      await onRequest(ctx, 'candidate.view', requestId);
      return requestStoreFor(ctx.tx).get(ctx.workspaceId, requestId);
    },
  };
}

export type OutcomePorts = Pick<RequestPorts, 'requestStoreFor' | 'publishRequestEvent'>;

/**
 * What happened after a person sent the request, recorded by the system (the follow-up worker, AIV-P1-040; the portal,
 * AIV-P1-041): opened, answered or quiet, with its event. It runs in the caller's workspace-scoped transaction with no
 * member, like the repository read job. A move the system may not make, "sent" above all, throws
 * `EvidenceError('request_status')` and changes nothing.
 */
// shortcut: the portal's outcomes (opened, answered) are not audited; the follow-up worker audits "quiet" itself
// (application/followUps.ts). Audit them with actor `candidate` when the portal's history is shown.
export async function recordRequestOutcome(
  { requestStoreFor, publishRequestEvent }: OutcomePorts,
  tx: Tx,
  workspaceId: string,
  requestId: string,
  outcome: RequestOutcome,
): Promise<void> {
  const requests = requestStoreFor(tx);
  const found = await requests.get(workspaceId, requestId);
  if (!found) throw new EvidenceError('request_not_found');
  if (
    !canMove(found.status, outcome, 'system') ||
    !(await requests.setStatus(workspaceId, requestId, found.status, outcome))
  )
    throw new EvidenceError('request_status');
  await publishRequestEvent(tx, { ...found, status: outcome }, outcome);
}

/**
 * On EmailNotDelivered.v1 (AIV-P1-170), as the system in the event's workspace transaction: an evidence request's own
 * latest email that was not delivered is recorded on the request, whose status stays `sent`. Any other template, an
 * older email of the request or a repeat changes nothing. True when it was recorded.
 */
export async function recordNotDelivered(
  { requestStoreFor }: Pick<RequestPorts, 'requestStoreFor'>,
  tx: Tx,
  workspaceId: string,
  event: NotDelivered,
  at: Date,
): Promise<boolean> {
  if (event.template !== 'evidence-request') return false;
  return requestStoreFor(tx).markNotDelivered(workspaceId, event.causedBy, event.messageId, event.status, at);
}
