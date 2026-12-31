'use server';

import { CandidateError } from '@credalent/candidates';
import {
  claimGroups,
  EvidenceError,
  type EvidenceRequestView,
  factAsksSchema,
  type RequestStateView,
  inAskOrder,
  portalPath,
  questionsSchema,
  REISSUABLE,
  type RequestSend,
} from '@credalent/evidence';
import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { log } from '@credalent/observability';
import { ForbiddenError, type WorkspaceContext } from '@credalent/workspaces';
import { revalidatePath } from 'next/cache';
import { forbidden, notFound, unstable_rethrow } from 'next/navigation';
import { getEvidence } from '@/server/evidence';
import { getApprovedRubricReads, getJobs } from '@/server/jobs';
import { requestEmail } from '@/server/evidenceRequestEmail';
import { getNotifications, senderFor } from '@/server/notifications';
import { getCandidates } from '@/server/people';
import { jobWorkedOn } from '@/server/reachJob';
import { inActiveWorkspace, workspaceAction, workspaceSteps } from '@/server/workspace';
import {
  openInput,
  prepareInput,
  reissueInput,
  requestItems,
  resendInput,
  saveInput,
  sendInput,
  sendsTemplateUnedited,
  templateAsk,
  type MessageText,
  type OpenOutcome,
  type PrepareOutcome,
  redraftInput,
  type RedraftOutcome,
  type ReissueOutcome,
  type ResendOutcome,
  type SaveOutcome,
  type SendInput,
  type SendOutcome,
} from '../domain/request.ts';
import { saveFactsInput, type SaveFactsOutcome } from '../domain/facts.ts';
import {
  questionError,
  saveQuestionsInput,
  saveWordingInput,
  saveAskInput,
  type SaveAskOutcome,
  type SaveQuestionsOutcome,
  type SaveWordingOutcome,
} from '../domain/questions.ts';

const failed = (area: string, error: unknown) =>
  // The name only: an error's detail could repeat a claim or the message (AGENTS.md 1.2).
  log.warn({ area: 'evidence-requests', 'error.type': error instanceof Error ? error.name : 'unknown' }, area);

/**
 * "Request evidence" (AIV-P1-038): the candidate's open request for the job, or a new draft naming only their open
 * claims and, when their CV lists a GitHub profile Credalent could not read, a listed-profile item (AIV-P1-210), with
 * its message drafted by the model (or the template). The evidence module authorises it (admins and
 * recruiters; anyone else gets the 403 page) and audits a new draft. Nothing is sent or queued: sending is a person's
 * confirm (AIV-P1-039).
 */
// The draft commits (with its audit entry last) before the model is asked, in a transaction of its own; the draft is
// then read in another, and the model asked with none open, so a slow model holds no pooled connection (AIV-P1-169).
export async function openEvidenceRequest(input: unknown): Promise<OpenOutcome> {
  const parsed = openInput.safeParse(input);
  if (!parsed.success) notFound();
  const { candidateId, jobId, competencyId, linkSourceId, skillId, questionsOnly } = parsed.data;
  try {
    const evidence = getEvidence();
    const opened = await inActiveWorkspace(async (ctx) => {
      // As the send decides it: no email on her record or one merged into it means a copied link (AIV-P1-286,
      // AIV-P1-296). Read first, so a new draft's audit entry stays the last statement (AGENTS.md 3.6).
      const noEmail = !(await getCandidates().contactEmails(ctx, candidateId))[0];
      const open = await evidence.getOpenRequest(ctx, candidateId, jobId);
      // A sent request comes back as it is, with its status chip (AIV-P1-455, AIV-P2-163). One competency's ask, or one
      // unreadable CV link's item (AIV-P1-500), joins the open draft, or starts one.
      const request: EvidenceRequestView & Partial<RequestStateView> =
        open && open.status !== 'draft'
          ? open
          : competencyId || linkSourceId || skillId || questionsOnly
            ? await evidence.createDraftRequest(ctx, {
                candidateId,
                jobId,
                ...(competencyId && { competencyId }),
                ...(linkSourceId && { linkSourceId }),
                ...(skillId && { skillId }),
                // Only questions and the practical facts (AIV-P2-163): the open request, or an empty draft.
                ...(questionsOnly && { questionsOnly }),
              })
            : (open ?? (await evidence.createDraftRequest(ctx, { candidateId, jobId })));
      return { noEmail, request };
    });
    if (!opened) forbidden();
    const { status, sentChannel, id: requestId, state } = opened.value.request;
    if (status !== 'draft')
      // A link still waiting for the candidate can be replaced (AIV-P1-204), and an emailed one's once it expired
      // (AIV-P2-163); anything else was sent already.
      return state && REISSUABLE.includes(status) && (sentChannel === 'link' || state === 'expired')
        ? { status: 'linkSent', requestId, state }
        : { status: 'alreadySent' };
    const { request, drafted } = await evidence.draftRequestMessage(workspaceSteps(), requestId);
    // The asks' names and order (AIV-P1-455), from the approved rubric, and the draft's own questions (AIV-P2-163): read
    // only now the evidence module has authorised the job.
    const read = await inActiveWorkspace(async (ctx) => ({
      rubric: (await getApprovedRubricReads().approvedRubric(ctx.tx, ctx.workspaceId, jobId))?.competencies ?? [],
      questions: await evidence.listRequestQuestions(ctx, requestId),
    }));
    const rubric = read?.value.rubric ?? [];
    const ordered = inAskOrder(request.items, rubric);
    const { claims, asks, links } = requestItems(ordered, rubric);
    // Each claim or ask as the upload page shows it, keyed as the page keys it (its first competency).
    const items = claimGroups(ordered).flatMap(
      ({ competencyIds, itemId, claim, sourceId, wording, asksFor, skills }) =>
        sourceId === null
          ? [
              {
                key: competencyIds[0] as string,
                kind: itemId === null ? ('ask' as const) : ('claim' as const),
                name: rubric.find((c) => c.id === competencyIds[0])?.name ?? null,
                text: wording ?? claim,
                ...(skills && { skills: skills.map((s) => s.name) }),
                worded: wording !== null,
                ...(asksFor && { asksFor }),
              },
            ]
          : [],
    );
    const listedProfile = request.listedProfile !== null;
    const confirmLogin = !!request.loginSourceId;
    return {
      status: 'ready',
      draft: {
        requestId: request.id,
        saved: request.message,
        claims,
        asks,
        links,
        drafted,
        listedProfile,
        confirmLogin,
        noEmail: opened.value.noEmail,
        items,
        questions: read?.value.questions ?? [],
        competencies: rubric.map((c) => ({ id: c.id, name: c.name })),
        facts: request.factsAsked ?? [],
      },
    };
  } catch (error) {
    unstable_rethrow(error);
    if (error instanceof ForbiddenError) forbidden();
    if (error instanceof EvidenceError && error.code === 'nothing_to_request') return { status: 'nothing' };
    if (error instanceof EvidenceError && error.code === 'not_assessed') return { status: 'notAssessed' };
    // Asked meanwhile (AIV-P1-564): never asked twice.
    if (error instanceof EvidenceError && error.code === 'skill_asked') return { status: 'alreadySent' };
    // A candidate not on this job for the member (another workspace's id, or a job not granted): the 403 page.
    if (error instanceof EvidenceError && error.code === 'not_found') forbidden();
    // A competency not on the job's approved rubric: "That did not go through. Nothing was sent." (AIV-P1-455).
    failed('evidence request draft failed', error);
    return { status: 'failed' };
  }
}

/**
 * "Try again" (AIV-P1-783) where the model did not draft a message: it is asked once more, over the same draft. The
 * evidence module authorises it; nothing is saved or sent. Admins and recruiters; anyone else gets the 403 page.
 */
export async function redraftEvidenceRequest(input: unknown): Promise<RedraftOutcome> {
  const parsed = redraftInput.safeParse(input);
  if (!parsed.success) return { drafted: null };
  try {
    const { drafted } = await getEvidence().draftRequestMessage(workspaceSteps(), parsed.data.requestId, true);
    return { drafted };
  } catch (error) {
    unstable_rethrow(error);
    if (error instanceof ForbiddenError) forbidden();
    failed('evidence request redraft failed', error);
    return { drafted: null };
  }
}

/** A person's edit of the draft's message, saved on the draft and audited by the evidence module; nothing is sent. */
export async function saveEvidenceRequestMessage(input: unknown): Promise<SaveOutcome> {
  const parsed = saveInput.safeParse(input);
  if (!parsed.success) return { ok: false };
  try {
    const result = await inActiveWorkspace((ctx) =>
      getEvidence().saveRequestMessage(ctx, parsed.data.requestId, parsed.data.message),
    );
    if (!result) forbidden();
    return { ok: true };
  } catch (error) {
    unstable_rethrow(error);
    if (error instanceof ForbiddenError) forbidden();
    failed('evidence request edit failed', error);
    return { ok: false };
  }
}

/**
 * A person's questions for a draft (AIV-P2-163), the whole list in its order: checked here against the evidence module's
 * schema, so a refusal names its rule, and again by the module, which also checks a work sample's competency against
 * the approved rubric and audits the change (ids only). Nothing is sent. Admins and recruiters; anyone else gets the 403
 * page and nothing is stored.
 */
export async function saveEvidenceRequestQuestions(input: unknown): Promise<SaveQuestionsOutcome> {
  const parsed = saveQuestionsInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: 'failed' };
  const questions = questionsSchema.safeParse(parsed.data.questions);
  // The first rule broken, by its code: never the value (AGENTS.md 1.2).
  if (!questions.success) return { ok: false, error: questionError(questions.error.issues[0]?.message) };
  try {
    const result = await inActiveWorkspace((ctx) =>
      getEvidence().saveRequestQuestions(ctx, parsed.data.requestId, questions.data),
    );
    if (!result) forbidden();
    return { ok: true, questions: questions.data };
  } catch (error) {
    unstable_rethrow(error);
    if (error instanceof ForbiddenError) forbidden();
    if (error instanceof EvidenceError && error.code === 'not_on_rubric') return { ok: false, error: 'not_on_rubric' };
    if (error instanceof EvidenceError && error.code === 'request_status') return { ok: false, error: 'alreadySent' };
    failed('evidence request questions not saved', error);
    return { ok: false, error: 'failed' };
  }
}

/**
 * A person's wording of one claim or ask on a draft (AIV-P2-163), shown on the upload page in place of its text;
 * audited by the evidence module with the item ids only. Nothing is sent. Admins and recruiters; anyone else gets the
 * 403 page.
 */
export async function saveEvidenceRequestItemWording(input: unknown): Promise<SaveWordingOutcome> {
  const parsed = saveWordingInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: 'wording' };
  const { requestId, competencyId, wording } = parsed.data;
  try {
    const result = await inActiveWorkspace((ctx) =>
      getEvidence().saveRequestItemWording(ctx, requestId, competencyId, wording),
    );
    if (!result) forbidden();
    return { ok: true, wording: wording.trim() };
  } catch (error) {
    unstable_rethrow(error);
    if (error instanceof ForbiddenError) forbidden();
    if (error instanceof EvidenceError && error.code === 'item_wording') return { ok: false, error: 'wording' };
    if (error instanceof EvidenceError && error.code === 'request_status') return { ok: false, error: 'alreadySent' };
    failed('evidence request item wording not saved', error);
    return { ok: false, error: 'failed' };
  }
}

/**
 * The "Practical facts" block on a draft (AIV-P2-163): which facts the candidate is asked, saved on the draft and audited
 * by the evidence module (the parts' names, never a value). Nothing is sent. Admins and recruiters; anyone else gets the
 * 403 page and nothing is stored.
 */
export async function saveEvidenceRequestFacts(input: unknown): Promise<SaveFactsOutcome> {
  const parsed = saveFactsInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: 'failed' };
  try {
    const result = await inActiveWorkspace((ctx) =>
      getEvidence().saveRequestFacts(ctx, parsed.data.requestId, parsed.data.facts),
    );
    if (!result) forbidden();
    return { ok: true, facts: factAsksSchema.parse(parsed.data.facts) };
  } catch (error) {
    unstable_rethrow(error);
    if (error instanceof ForbiddenError) forbidden();
    if (error instanceof EvidenceError && error.code === 'request_status') return { ok: false, error: 'alreadySent' };
    failed('evidence request facts not saved', error);
    return { ok: false, error: 'failed' };
  }
}

/**
 * The job of a stored request, which an action keyed by the request's id names to the policy for a recruiter in a
 * group (ADR-029 point 11): the evidence module reads it only for a request on a job they reach (403 otherwise), and
 * an unknown id is 403 for them too. Anyone else names no job, as before.
 */
async function jobOfRequest(ctx: WorkspaceContext, { requestId }: { requestId: string }) {
  if (!ctx.reach) return undefined;
  const request = await getEvidence().getRequest(ctx, requestId);
  if (!request) throw new ForbiddenError();
  return jobWorkedOn(ctx, request);
}

/** Thrown inside the send's transaction, so a refusal of any one request rolls back every request sent before it. */
class Refused extends Error {
  // The message is the status alone; a `noEmail` refusal carries its opaque request id, never a name (AGENTS.md 1.2).
  readonly result: Exclude<SendOutcome, { status: 'sent' }>;
  constructor(result: Refused['result']) {
    super(result.status);
    this.result = result;
  }
}

const send = workspaceAction(
  'candidate.create',
  async (ctx, { requests, followUp, reason: note }: SendInput): Promise<SendOutcome> => {
    const email = getNotifications();
    // The same strings the preview composed the template from, so the server sees what the person saw.
    const t = await getTranslations(defaultLocale, defaultTimeZone);
    const text: MessageText = (key, values) => t(`evidenceRequests.message.${key}`, values);
    const sender = await senderFor(ctx);
    const sends: RequestSend[] = [];
    for (const { requestId, message, withoutListedProfile = false, portalToken } of requests) {
      const request = await getEvidence().getRequest(ctx, requestId);
      if (!request) throw new Refused({ status: 'failed' });
      if (request.status !== 'draft') throw new Refused({ status: 'alreadySent' });
      const job = await getJobs().getJob(ctx, request.jobId);
      const person = await getCandidates().getPerson(ctx, request.candidateId);
      if (!job || !person) throw new Refused({ status: 'failed' });
      // SAFETY: the template quotes each claim as recorded (recruiter wording, maybe interview notes): never sent as it stands.
      // Claims only: a competency ask is the rubric's words, stated plainly (AIV-P1-455), as the preview built it.
      const { claims } = requestItems(request.items, []);
      if (sendsTemplateUnedited(message, templateAsk(text, job.title, claims)))
        throw new Refused({ status: 'unedited' });
      // shortcut: the first email on record (hers, then a merged record's, AIV-P1-296); let the recruiter choose when a
      // pilot candidate has several.
      const [to] = await getCandidates().contactEmails(ctx, person.id);
      const queue = (hold: boolean) =>
        email && to
          ? requestEmail(
              ctx,
              email,
              sender,
              { address: to, candidateId: person.id, jobTitle: job.title, message },
              hold,
            )
          : undefined;
      const choice = { requestId, message, followUp, reason: note, withoutListedProfile };
      if (portalToken !== undefined) {
        // "I sent it" (AIV-P2-163): the person sent the link they copied or shared. Credalent emails nothing now; with
        // sending on and an address on file its reminders are sealed with that link (`held`), so they reach her.
        const sealReminders = followUp ? queue(true) : undefined;
        sends.push({ ...choice, channel: 'link', portalToken, ...(sealReminders && { sealReminders }) });
        continue;
      }
      // Credalent emails it only with sending on (OUTBOUND, AIV-P1-165) and an address on file; else the person sends
      // the link themselves, which the preview offered instead.
      const queueEmail = queue(false);
      if (!email) throw new Refused({ status: 'failed' });
      if (!queueEmail) throw new Refused({ status: 'noEmail', requestId });
      sends.push({ ...choice, channel: 'email', queueEmail });
    }
    // One call, so every audit entry comes after every request's writes (AGENTS.md 3.6).
    await getEvidence().sendRequests(ctx, sends);
    return { status: 'sent', count: requests.length };
  },
  {
    input: sendInput,
    // A recruiter in a group names the first request's stored job (ADR-029 point 11); the evidence module checks each.
    resource: async (ctx, { requests: [first] }) => (first ? jobOfRequest(ctx, first) : undefined),
  },
);

/**
 * "Send request" / "Send N requests" (AIV-P1-039), only from a person's confirm in the preview (AGENTS.md 1.5): each
 * draft is sent with the message shown, its email queued through the outbox in the same transaction, and audited by the
 * evidence module. All or none: one refusal sends nothing, and a queue that fails saves nothing, so the request reads
 * "Not sent" and "Try again" sends it (AIV-P2-163). A draft already sent (a double click, a retry) is never sent again.
 * Admins and recruiters; anyone else gets the 403 page and nothing is queued. "I sent it" (AIV-P2-163) sends a request
 * by the link the person copied or shared (`portalToken`), and nothing is emailed.
 */
export async function sendEvidenceRequests(input: SendInput): Promise<SendOutcome> {
  try {
    const outcome = await send(input);
    // The page behind the preview shows the request waiting at once (AIV-P1-689).
    revalidatePath('/app', 'layout');
    return outcome;
  } catch (error) {
    unstable_rethrow(error);
    if (error instanceof Refused) return error.result;
    if (error instanceof ForbiddenError) forbidden();
    // Two sends racing for one draft: the second finds it sent and sends nothing.
    if (error instanceof EvidenceError && error.code === 'request_status') return { status: 'alreadySent' };
    if (error instanceof EvidenceError && error.code === 'not_assessed') return { status: 'notAssessed' };
    // A questions-only draft with no question and no practical facts asks nothing (AIV-P2-163).
    if (error instanceof EvidenceError && error.code === 'nothing_to_request') return { status: 'nothing' };
    failed('evidence request send failed', error);
    return { status: 'failed' };
  }
}

const prepare = workspaceAction(
  'candidate.create',
  async (ctx, { requestId }: { requestId: string }): Promise<PrepareOutcome> => {
    const { portalToken } = await getEvidence().prepareLink(ctx, requestId);
    // The token leaves the server once, in this answer to the person who asked; never logged (AGENTS.md 1.2).
    return { status: 'prepared', path: portalPath(portalToken), token: portalToken };
  },
  { input: prepareInput, resource: jobOfRequest },
);

/**
 * "Copy link" and "Share on WhatsApp" (AIV-P2-163): the draft's upload-page link, for the person to send themselves.
 * Nothing is sent: the draft stays a draft and its link opens nothing until the person confirms "I sent it"
 * (`sendEvidenceRequests` with the token); asking again replaces the link. Admins and recruiters; anyone else gets the
 * 403 page.
 */
export async function prepareEvidenceRequestLink(input: { requestId: string }): Promise<PrepareOutcome> {
  try {
    return await prepare(input);
  } catch (error) {
    unstable_rethrow(error);
    if (error instanceof ForbiddenError) forbidden();
    if (error instanceof EvidenceError && error.code === 'request_status') return { status: 'alreadySent' };
    if (error instanceof EvidenceError && error.code === 'not_assessed') return { status: 'notAssessed' };
    // A questions-only draft with no question and no practical facts: no link to a page that asks nothing.
    if (error instanceof EvidenceError && error.code === 'nothing_to_request') return { status: 'nothing' };
    failed('evidence request link not made', error);
    return { status: 'failed' };
  }
}

const reissue = workspaceAction(
  'candidate.create',
  async (ctx, { requestId }: { requestId: string }): Promise<ReissueOutcome> => {
    const email = getNotifications();
    const request = await getEvidence().getRequest(ctx, requestId);
    if (!request) return { status: 'failed' };
    const job = await getJobs().getJob(ctx, request.jobId);
    const [to] = await getCandidates().contactEmails(ctx, request.candidateId);
    // Its reminders still to come go with the new link (AIV-P2-163), sealed as a held email: nothing is sent now.
    const sealReminders =
      email && to && job && request.message
        ? requestEmail(
            ctx,
            email,
            await senderFor(ctx),
            { address: to, candidateId: request.candidateId, jobTitle: job.title, message: request.message },
            true,
          )
        : undefined;
    const { portalToken } = await getEvidence().reissuePortalLink(ctx, requestId, sealReminders);
    return { status: 'linked', path: portalPath(portalToken) };
  },
  { input: reissueInput, resource: jobOfRequest },
);

/**
 * "Make a new link" (AIV-P1-204), only from a person's confirm: a link request still waiting, or an emailed one whose
 * link expired (AIV-P2-163), gets a new link, shown once for the person to send; the old one opens nothing. Audited by
 * the evidence module. Admins and recruiters; anyone else gets the 403 page. Another workspace's request, an emailed
 * one whose link still opens or a racing second press changes nothing.
 */
export async function reissueEvidenceRequestLink(input: { requestId: string }): Promise<ReissueOutcome> {
  try {
    return await reissue(input);
  } catch (error) {
    unstable_rethrow(error);
    if (error instanceof ForbiddenError) forbidden();
    failed('evidence request link reissue failed', error);
    return { status: 'failed' };
  }
}

const resend = workspaceAction(
  'candidate.create',
  async (
    ctx,
    { requestId, email: corrected }: { requestId: string; email?: string | undefined },
  ): Promise<ResendOutcome> => {
    const email = getNotifications();
    // Sending is off here (OUTBOUND): no email was sent, so none can be sent again.
    if (!email) return { status: 'failed' };
    const request = await getEvidence().getRequest(ctx, requestId);
    if (!request?.message) return { status: 'failed' };
    const job = await getJobs().getJob(ctx, request.jobId);
    const person = await getCandidates().getPerson(ctx, request.candidateId);
    if (!job || !person) return { status: 'failed' };
    // A corrected address is saved on the person in this transaction, so it rolls back if the send does not go through.
    if (corrected?.trim()) await getCandidates().correctEmail(ctx, person.id, corrected);
    // shortcut: the first email on record (hers, then a merged record's), as the first send; let the recruiter choose
    // another once a pilot candidate has several (AIV-P1-170 "Not in this ticket").
    const [address] = await getCandidates().contactEmails(ctx, person.id);
    if (!address) return { status: 'noEmail' };
    await getEvidence().resendRequest(
      ctx,
      requestId,
      requestEmail(ctx, email, await senderFor(ctx), {
        address,
        candidateId: person.id,
        jobTitle: job.title,
        message: request.message,
      }),
    );
    return { status: 'sent' };
  },
  { input: resendInput, resource: jobOfRequest },
);

/**
 * "Send again" on My desk (AIV-P1-170), only from a person's confirm in its preview (AGENTS.md 1.5): a sent request
 * whose email was not delivered gets one new email with the message it was sent with and a new link, and is no longer
 * "Not delivered". Audited by the evidence module. Admins and recruiters; anyone else gets the 403 page and nothing is
 * queued. A second press (a double click) or a request no longer undelivered sends nothing.
 */
export async function resendEvidenceRequest(input: { requestId: string; email?: string }): Promise<ResendOutcome> {
  try {
    return await resend(input);
  } catch (error) {
    unstable_rethrow(error);
    if (error instanceof ForbiddenError) forbidden();
    if (error instanceof CandidateError && error.code === 'invalid_identifier') return { status: 'invalidEmail' };
    if (error instanceof CandidateError && error.code === 'email_taken') return { status: 'emailTaken' };
    if (error instanceof EvidenceError && error.code === 'request_status') return { status: 'alreadySent' };
    failed('evidence request resend failed', error);
    return { status: 'failed' };
  }
}

/** "Ask to see" on a draft's claim or ask (AIV-P1-561), saved at once and audited; nothing is sent. */
export async function saveEvidenceRequestItemAsk(input: unknown): Promise<SaveAskOutcome> {
  const parsed = saveAskInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: 'failed' };
  const { requestId, competencyId, asksFor } = parsed.data;
  try {
    const result = await inActiveWorkspace((ctx) =>
      getEvidence().saveRequestItemAsk(ctx, requestId, competencyId, asksFor),
    );
    if (!result) forbidden();
    return { ok: true };
  } catch (error) {
    unstable_rethrow(error);
    if (error instanceof ForbiddenError) forbidden();
    if (error instanceof EvidenceError && error.code === 'request_status') return { ok: false, error: 'alreadySent' };
    failed('evidence request ask failed', error);
    return { ok: false, error: 'failed' };
  }
}
