import { recording } from '@/features/decision-pack/domain/pack.ts';
import 'server-only';
import { randomUUID } from 'node:crypto';
import { isAdmin, JOB_SCOPED_ROLES, type WorkspaceContext } from '@credalent/workspaces';
import { z } from 'zod';
import { jobPageHref } from '@/features/job-header/domain/jobHeader.ts';
import { getDecisions } from '@/server/decisions';
import { getIntake } from '@/server/intake';
import { getJobs } from '@/server/jobs';
import { emailsByCause, outboundOn, senderFor } from '@/server/notifications';
import { getCandidates } from '@/server/people';
import { getWorkspaces, inActiveWorkspace } from '@/server/workspace';
import {
  DECISION_OF,
  DECISION_TEMPLATES,
  deliveryOf,
  isHired,
  type Kind,
  type MessagePage,
  type Recipient,
} from '../domain/message.ts';
import { recorderOf, roundOf, translator } from './recipients.ts';

// Bounded before it is split: the address bar is a trust boundary (AGENTS.md 3.7).
const idsParam = z
  .string()
  .max(2_000)
  .transform((value) => [...new Set(value.split(',').filter(Boolean))])
  .pipe(z.array(z.uuid()).min(1).max(50));

type Query = { pack?: unknown; selected?: unknown };
type Applicant = Awaited<ReturnType<ReturnType<typeof getIntake>['listApplicationsForJob']>>[number];
type Opened = {
  job: NonNullable<Awaited<ReturnType<ReturnType<typeof getJobs>['getJob']>>>;
  applicants: Applicant[];
  chosen: Applicant[] | undefined;
  /** The pack the address names; null when it names none. */
  named: Awaited<ReturnType<ReturnType<typeof getDecisions>['getPack']>>;
};

/**
 * Message candidates for a job (AIV-P2-073, AIV-P2-074): the decided pack's people by recorded decision (`?pack=`, else
 * the job's newest decided pack) and the people selected in the ranking (`?selected=`, application ids). Admins and
 * recruiters on the job only (`candidate.message`): anyone else gets the 403 page. 'notFound' for a job the workspace
 * does not have, a malformed address, a pack of another job, or a selected id that is not an application of this job;
 * null with no workspace. Writes nothing; no address leaves the server, only whether one is on record.
 */
export const loadMessage = (jobId: string, query: Query): Promise<MessagePage | 'notFound' | 'forbidden' | null> =>
  withMessage(jobId, query, async (ctx, { job, applicants, chosen, named }): Promise<MessagePage> => {
    const newest = named ?? (await getDecisions().listPacks(ctx, job.id)).find((p) => p.status === 'decided');
    const pack = named ?? (newest ? await getDecisions().getPack(ctx, newest.id) : null);
    const byPerson = new Map(applicants.map((a) => [a.personId, a]));
    const decided = pack?.status === 'decided' ? pack : null;
    const sent = decided ? await emailsByCause(ctx, decided.id, DECISION_TEMPLATES) : new Map();
    const t = await translator();
    // shortcut: one contact read per person (up to 50) to say whether an address is on record; add a batch read to the
    // candidates contract if selections grow.
    const recipient = async (a: (typeof applicants)[number], delivery: Recipient['delivery']): Promise<Recipient> => ({
      applicationId: a.applicationId,
      name: a.displayName,
      reachable: (await getCandidates().contactEmails(ctx, a.personId)).length > 0,
      delivery,
    });
    const decidedAs = async (kind: 'advance' | 'not_advanced' | 'hold') => {
      const value = kind === 'hold' ? 'hold' : DECISION_OF[kind];
      const people = decided?.decisions.filter((d) => d.decision === value && !isHired(decided, d.candidateId)) ?? [];
      const rows: Recipient[] = [];
      for (const d of people) {
        const a = byPerson.get(d.candidateId);
        const email = sent.get(d.candidateId);
        if (a) rows.push(await recipient(a, email ? deliveryOf(email) : null));
      }
      return rows;
    };
    // One at a time: a person read lifts the group's scope for its own read and must not interleave with another.
    let selection: Recipient[] | null = null;
    if (chosen) {
      selection = [];
      for (const a of chosen) selection.push(await recipient(a, null));
    }
    const decisions = decided && {
      packId: decided.id,
      recordedBy: await recorderOf(recording(decided.decisions)?.decidedBy),
      recordedAt: recording(decided.decisions)?.decidedAt ?? decided.preparedAt,
      advance: await decidedAs('advance'),
      not_advanced: await decidedAs('not_advanced'),
      hold: await decidedAs('hold'),
    };
    const round = decided ? await roundOf(ctx, t, decided) : null;
    const roundText = round ?? t('messageCandidates.nextStage');
    const kind: Kind = selection
      ? 'own'
      : decisions?.advance.length || !decisions?.not_advanced.length
        ? 'advance'
        : 'not_advanced';
    const subject = t('emails.decisionAdvance.subject', { jobTitle: job.title });
    return {
      jobId: job.id,
      job: job.title,
      workspace: (await getWorkspaces().getWorkspace(ctx))?.name ?? '',
      mayBrand: isAdmin(ctx.role),
      sender: (await senderFor(ctx)).name,
      outbound: outboundOn(),
      kind,
      decisions,
      selection,
      round,
      drafts: {
        advance: { subject, text: t('emails.decisionAdvance.opening', { jobTitle: job.title, round: roundText }) },
        not_advanced: { subject, text: t('emails.decisionNotAdvanced.opening', { jobTitle: job.title }) },
        own: { subject: '', text: '' },
      },
      sendId: randomUUID(),
      rankingHref: `${jobPageHref(job.id, 'candidates')}${chosen?.length ? `?selected=${chosen.map((a) => a.applicationId).join(',')}` : ''}`,
    };
  });

/** `loadMessage`'s 404 and 403 alone, for the page's title: Next runs it for every prefetched link (AIV-P1-709). */
export const loadMessageAccess = (jobId: string, query: Query): Promise<'ok' | 'notFound' | 'forbidden' | null> =>
  withMessage(jobId, query, async () => 'ok' as const);

/** Opens the page for the member as `loadMessage` describes, then `read`s it in the same context. */
async function withMessage<T>(
  jobId: string,
  query: Query,
  read: (ctx: WorkspaceContext, opened: Opened) => Promise<T>,
): Promise<T | 'notFound' | 'forbidden' | null> {
  const selectedIds = query.selected === undefined ? null : idsParam.safeParse(query.selected);
  const packParam = query.pack === undefined ? null : z.uuid().safeParse(query.pack);
  if (!z.uuid().safeParse(jobId).success || selectedIds?.success === false || packParam?.success === false)
    return 'notFound';
  const result = await inActiveWorkspace(async (ctx): Promise<T | 'notFound' | 'forbidden'> => {
    const job = await getJobs().getJob(ctx, jobId);
    // Row-level security hides an ungranted job, so a job-scoped member learns nothing about a job they cannot see.
    if (!job) return JOB_SCOPED_ROLES.includes(ctx.role) ? 'forbidden' : 'notFound';
    // Refused here renders the 403 page (`inActiveWorkspace`): interviewers and hiring owners get no Message.
    await getWorkspaces().authorize(ctx, 'candidate.message', { jobId: job.id, clientId: job.clientId });
    const applicants = await getIntake().listApplicationsForJob(ctx, job.id);
    const byApplication = new Map(applicants.map((a) => [a.applicationId, a]));
    const chosen = selectedIds?.data?.flatMap((id) => byApplication.get(id) ?? []);
    // SAFETY: someone who is not an applicant of this job is never read.
    if (chosen?.length !== selectedIds?.data?.length) return 'notFound';
    const named = packParam ? await getDecisions().getPack(ctx, packParam.data) : null;
    if (packParam && named?.jobId !== job.id) return 'notFound';
    return read(ctx, { job, applicants, chosen, named });
  });
  return result && result.value;
}
