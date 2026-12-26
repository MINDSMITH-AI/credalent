import 'server-only';
import { claimGroups, EvidenceError, followUpPolicy, inAskOrder, openClaims } from '@credalent/evidence';
import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { ForbiddenError, type WorkspaceContext } from '@credalent/workspaces';
import type { z } from 'zod';
import { profileHref } from '@/features/evidence-profile/domain/profile';
import {
  composeMessage,
  requestItems,
  sendsTemplateUnedited,
  templateAsk,
  type MessageText,
} from '@/features/evidence-requests/domain/request';
import { getEvidence } from '@/server/evidence';
import { getIntake } from '@/server/intake';
import { getApprovedRubricReads, getJobs } from '@/server/jobs';
import { McpRefusal, mcpOrigin as origin, mcpWriteTool } from '@/server/mcp';
import { requestEmail } from '@/server/evidenceRequestEmail';
import { getNotifications, senderFor } from '@/server/notifications';
import { getCandidates } from '@/server/people';
import { getWorkspaces, workspaceTimeZone } from '@/server/workspace';
import { citationOf } from '../domain/assessment';
import {
  repeatsClaim,
  requestEvidenceInput,
  requestEvidenceOutput,
  requestEvidenceResult,
} from '../domain/evidenceRequest';
import { confirmedInCredalent, shownName, untrusted, type McpClient } from '../domain/tools';

// request_evidence (AIV-P1-235): the app's "Request evidence" and its send (AIV-P1-038, AIV-P1-039) from ChatGPT or
// Claude, through the evidence module's own path: the candidate's open draft or a new one (`createDraftRequest`, naming
// their open claims, as in the app), its message drafted by the model, and `sendRequests` on the confirm. Every export
// here is one tool (entry-point architecture test).

type Input = z.output<typeof requestEvidenceInput>;
const TOOL = 'request_evidence';
// Words joined as the app's preview joins them (use-intl's `format.list`, the same locale).
const list = (items: string[], type: 'conjunction' | 'disjunction') =>
  new Intl.ListFormat('en-AE', { type }).format(items);

/**
 * The request as it will be sent, prepared once: sending on and an email on file, the candidate on the job, and the
 * draft's message: its saved one, else the model's (saved on it, audited `evidence_request.edited` with `via: connector`,
 * never the text), so the confirm sends exactly what the preview showed. A message that is still the template's ask
 * (no model, or a saved greeting-only edit) is never sent (AIV-P1-039): it refuses and points to Credalent.
 */
// shortcut: the model is asked inside the tool's transaction, holding one pooled connection for its few seconds (the
// app drafts with none open, AIV-P1-169); draft after a first commit if pilot traffic exhausts the pool.
async function prepared(ctx: WorkspaceContext, { candidateId, jobId }: Input, client: McpClient) {
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  const link = `${origin()}${profileHref(candidateId, jobId)}`;
  const applicant = (await getIntake().listApplicationsForJob(ctx, jobId)).find((a) => a.personId === candidateId);
  if (!applicant) throw new McpRefusal('mcp.notOnJob');
  const candidate = shownName(applicant.displayName, t('mcp.unnamed'));
  const email = getNotifications();
  // Her first email on record, or a merged record's (AIV-P1-296), as the app's send picks it.
  const [address] = await getCandidates().contactEmails(ctx, candidateId);
  // SAFETY: with sending off (OUTBOUND) the app would hand back the candidate's portal link; it never enters the chat.
  if (!email || !address) throw new McpRefusal('mcp.evidenceRequest.emailOff', { link });
  const job = await getJobs().getJob(ctx, jobId);
  if (!job) throw new ForbiddenError();
  let request;
  try {
    request =
      (await getEvidence().getOpenRequest(ctx, candidateId, jobId)) ??
      (await getEvidence().createDraftRequest(ctx, { candidateId, jobId }));
  } catch (error) {
    if (error instanceof EvidenceError && error.code === 'nothing_to_request')
      throw new McpRefusal('mcp.evidenceRequest.nothing', { candidate });
    if (error instanceof EvidenceError && error.code === 'not_assessed')
      throw new McpRefusal('mcp.evidenceRequest.notAssessed', { candidate });
    throw error;
  }
  if (request.status !== 'draft') throw new McpRefusal('mcp.evidenceRequest.alreadySent', { candidate, link });
  const rubric = await getApprovedRubricReads().approvedRubric(ctx.tx, ctx.workspaceId, jobId);
  const names = new Map(rubric?.competencies.map((c) => [c.id, c.name] as const));
  // One per claim sentence, and one per competency ask (AIV-P1-466), each named in Credalent's words below.
  const ordered = inAskOrder(request.items, rubric?.competencies ?? []);
  const groups = claimGroups(ordered).filter((g) => g.sourceId === null);
  // Claims quoted, competency asks named from the approved rubric, as the app's preview reads them (AIV-P1-466).
  const { claims, asks, links } = requestItems(ordered, rubric?.competencies ?? []);
  const listedProfile = request.listedProfile !== null;
  const confirmLogin = !!request.loginSourceId;
  const text: MessageText = (key, values) => t(`evidenceRequests.message.${key}`, values);
  // The saved message, else the model's around the house template, else the template (as the app's preview composes it).
  const drafted =
    request.message === null && (await getEvidence().draftRequestMessage((work) => work(ctx), request.id));
  const message = composeMessage(
    text,
    list,
    // The message goes to the chat too, so the name in its greeting is the cleaned one (ADR-021 point 1).
    { name: applicant.displayName && untrusted(applicant.displayName), jobTitle: job.title },
    {
      requestId: request.id,
      saved: request.message,
      claims,
      asks,
      links,
      drafted: drafted ? drafted.drafted : null,
      listedProfile,
      confirmLogin,
    },
  );
  // SAFETY: the app's own rule (AIV-P1-039): a message still holding the template's ask quotes each claim as recorded,
  // maybe from interview notes, and is never sent as it stands, saved or not.
  if (sendsTemplateUnedited(message, templateAsk(text, job.title, claims)))
    throw new McpRefusal('mcp.evidenceRequest.unedited', { link });
  // SAFETY: a message repeating 5 words of a claim is refused before anything is saved, in the preview and the confirm.
  if (repeatsClaim(message, claims)) throw new McpRefusal('mcp.evidenceRequest.quotes', { link });
  if (request.message === null)
    await getEvidence().saveRequestMessage(ctx, request.id, message, { client, tool: TOOL });
  const policy = followUpPolicy(await getWorkspaces().getSettings(ctx));
  // The items in Credalent's words: competency names and the source's citation; the claim itself stays in Credalent.
  const stored = await getEvidence().listEvidenceForCandidate(ctx, candidateId, jobId);
  const timeZone = await workspaceTimeZone(ctx);
  const shownGroups = groups.map(({ itemId, competencyIds }) => {
    const item = stored.find((i) => i.id === itemId);
    return {
      competencies: competencyIds.flatMap((id) => names.get(id) ?? []),
      citation: item ? citationOf(t, timeZone, origin(), jobId, item) : null,
    };
  });
  const shown = {
    candidate,
    title: job.title,
    groups: shownGroups,
    links: links.length,
    listedProfile,
    confirmLogin,
    message,
    policy,
    link,
  };
  return { t, shown, request, job, email, address };
}

/**
 * Previews an evidence request and sends it only on the member's own click in Credalent (AIV-P1-235,
 * `candidate.create`: admins and recruiters). The preview sends nothing and issues no portal link; the click sends
 * through `sendRequests` as the app's send does:
 * the email queued in the transaction, the workspace's follow-ups, audited `evidence_request.sent` with `via: connector`
 * last. The confirmation is bound to the saved message and the open claims, so either changing meanwhile sends nothing.
 */
export const requestEvidence = mcpWriteTool(
  'candidate.create',
  {
    preview: async (ctx, input, client) => {
      const { t, shown } = await prepared(ctx, input, client);
      return requestEvidenceResult(t, shown);
    },
    apply: async (ctx, input, client) => {
      const { t, shown, request, job, email, address } = await prepared(ctx, input, client);
      try {
        await getEvidence().sendRequests(ctx, [
          {
            requestId: request.id,
            message: shown.message,
            followUp: true,
            // The click gives no reason of its own (AIV-P1-517): it says where it was made and prepared.
            reason: confirmedInCredalent(t, client),
            channel: 'email',
            queueEmail: requestEmail(ctx, email, await senderFor(ctx), {
              address,
              candidateId: input.candidateId,
              jobTitle: job.title,
              message: shown.message,
            }),
            connector: { client, tool: TOOL },
          },
        ]);
      } catch (error) {
        // Two sends racing for one draft: the second finds it sent and sends nothing.
        if (error instanceof EvidenceError && error.code === 'request_status')
          throw new McpRefusal('mcp.evidenceRequest.alreadySent', { candidate: shown.candidate, link: shown.link });
        // An open draft made in Credalent that asks nothing, or asks about the work of someone held (AIV-P2-163).
        if (error instanceof EvidenceError && error.code === 'nothing_to_request')
          throw new McpRefusal('mcp.evidenceRequest.nothing', { candidate: shown.candidate });
        if (error instanceof EvidenceError && error.code === 'not_assessed')
          throw new McpRefusal('mcp.evidenceRequest.notAssessed', { candidate: shown.candidate });
        throw error;
      }
      return requestEvidenceResult(t, shown, true);
    },
  },
  {
    name: TOOL,
    input: requestEvidenceInput,
    output: requestEvidenceOutput,
    // The preview saves a draft in Credalent (as the app's "Request evidence" does); what waits is the email.
    confirmedBy: 'person',
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true },
    // The stored job, read in the member's scope: an ungranted job reads as none and is refused.
    resource: async (ctx, { jobId }) => {
      const job = await getJobs().getJob(ctx, jobId);
      if (!job) throw new ForbiddenError();
      return { jobId: job.id, clientId: job.clientId };
    },
    previewAudit: async (_ctx, { candidateId, jobId }) => ({
      subject: { type: 'candidate', id: candidateId },
      after: { jobId },
    }),
    // SAFETY: bound to the message the preview saved and the claims then open: an edit in Credalent, or evidence that
    // answers a claim, after the preview makes the confirm stale.
    confirms: async (input, ctx) => ({
      ...input,
      message: (await getEvidence().getOpenRequest(ctx, input.candidateId, input.jobId))?.message ?? null,
      openClaims: openClaims(
        input.jobId,
        await getEvidence().listEvidenceForCandidate(ctx, input.candidateId, input.jobId),
      ).map(({ competencyId, itemId }) => `${competencyId} ${itemId}`),
    }),
  },
);
