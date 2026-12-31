import 'server-only';
import { personLabel } from '@credalent/identity';
import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { assertJobOpen } from '@credalent/jobs';
import type { TemplateData } from '@credalent/notifications';
import type { WorkspaceContext } from '@credalent/workspaces';
import { packNextRound, recording } from '@/features/decision-pack/domain/pack.ts';
import { firstNameOf } from '@/features/evidence-requests/domain/request.ts';
import { getIdentity } from '@/server/auth';
import { getDecisions } from '@/server/decisions';
import { getIntake } from '@/server/intake';
import { getInterviews } from '@/server/interviews';
import { getJobs } from '@/server/jobs';
import { getWorkspaces } from '@/server/workspace';
import {
  DECISION_OF,
  fillFields,
  isHired,
  subjectProblem,
  TEMPLATE,
  type Field,
  type MessageError,
  type MessageInput,
} from '../domain/message.ts';

// The checks every action of Message candidates makes before anything is rendered, copied or queued (AIV-P2-073,
// AIV-P2-074). Server only: no 'use server', so none of these is a server action of its own.

/** Thrown inside an action's transaction, so a refusal writes nothing. */
export class MessageRefused extends Error {
  readonly error: MessageError;
  constructor(error: MessageError) {
    super(error);
    this.error = error;
  }
}

type Translator = Awaited<ReturnType<typeof getTranslations>>;
export const translator = () => getTranslations(defaultLocale, defaultTimeZone);

/** "[First name]", "[Job]", "[Round details]": how the page writes each personal field. */
const tokensOf = (t: Translator): Record<Field, string> => ({
  firstName: t('messageCandidates.tokens.firstName'),
  job: t('messageCandidates.tokens.job'),
  round: t('messageCandidates.tokens.round'),
});

/**
 * The job's next round as the pack names it (`packNextRound`, AIV-P1-287), by name or "Round 2"; null for "the next
 * stage". shortcut: as the pack page, lists the workspace's completed interviews to find the rounds held, on every
 * preview and send; add a per-job read to the interviews contract when a workspace holds thousands.
 */
export async function roundOf(
  ctx: WorkspaceContext,
  t: Translator,
  pack: { jobId: string; members: readonly { candidateId: string }[]; decisions: readonly { decidedAt: Date }[] },
): Promise<string | null> {
  const people = new Set(pack.members.map((m) => m.candidateId));
  const held = (await getInterviews().listInterviews(ctx, 'completed')).filter(
    (i) => i.jobId === pack.jobId && people.has(i.candidateId),
  );
  const next = packNextRound(
    await getInterviews().getRoundPlan(ctx, pack.jobId),
    held,
    recording(pack.decisions)?.decidedAt,
  );
  return next && (next.name ?? t('interviews.roundNumber', { n: next.n }));
}

/** Who recorded the pack's decisions, by display name, as the pack shows them. */
export const recorderOf = async (userId: string | undefined) => {
  const user = userId ? await getIdentity().getUser(userId) : null;
  return user ? personLabel(user) : null;
};

/**
 * The people `input` names, each checked, with their own subject and text: the member may email the job's candidates
 * (`candidate.message`: admins and recruiters on the job, else `ForbiddenError`), every one has an application on this
 * job, a decision email goes only to people whose recorded decision on the job's decided pack is that one, and no
 * subject holds a recipient's name or a score once the fields are filled. Throws `MessageRefused`, writing nothing.
 * `cause` is the decided pack for a decision email: one email per person and pack. `email` builds a person's template.
 */
export async function recipientsOf(ctx: WorkspaceContext, input: MessageInput) {
  const job = await getJobs().getJob(ctx, input.jobId);
  if (!job) throw new MessageRefused('recipients');
  await getWorkspaces().authorize(ctx, 'candidate.message', { jobId: job.id, clientId: job.clientId });
  // Nobody is contacted about a closed job (AIV-P1-478): the send, the copy and the preview all start here.
  assertJobOpen(job);
  const applicants = new Map((await getIntake().listApplicationsForJob(ctx, job.id)).map((a) => [a.applicationId, a]));
  const people = [...new Set(input.applicationIds)].map((id) => applicants.get(id));
  // SAFETY: someone with no application on this job refuses the whole send (AIV-P2-074).
  // SAFETY: mutation check: commented this check out -> tests/integration message-candidates.test.ts "Someone not on this job" failed
  if (people.some((p) => !p)) throw new MessageRefused('recipients');
  const t = await translator();
  let cause: string | null = null;
  let round: string | null = null;
  if (input.kind !== 'own') {
    const pack = input.packId ? await getDecisions().getPack(ctx, input.packId) : null;
    if (!pack || pack.jobId !== job.id) throw new MessageRefused('recipients');
    const decided = new Set(
      pack.decisions
        // SAFETY: someone hired is never told they are through to the next round (AIV-P1-785).
        .filter((d) => d.decision === DECISION_OF[input.kind as 'advance'] && !isHired(pack, d.candidateId))
        .map((d) => d.candidateId),
    );
    // SAFETY: a decision email goes only to a person whose recorded decision is that one; a Hold has none.
    // SAFETY: mutation check: commented this check out -> tests/integration message-candidates.test.ts "Only people with that recorded decision" (Priya, Sara) failed
    if (people.some((p) => !p || !decided.has(p.personId))) throw new MessageRefused('recipients');
    cause = pack.id;
    round = (await roundOf(ctx, t, pack)) ?? t('messageCandidates.nextStage');
  }
  const tokens = tokensOf(t);
  const names = people.map((p) => p?.displayName ?? null);
  const recipients = people.flatMap((p) => {
    if (!p) return [];
    const values = { firstName: firstNameOf(p.displayName), job: job.title, round };
    return [
      {
        personId: p.personId,
        applicationId: p.applicationId,
        firstName: values.firstName,
        subject: fillFields(input.subject, input.kind, tokens, values),
        text: fillFields(input.text, input.kind, tokens, values),
      },
    ];
  });
  // SAFETY: no name or score in the subject line, checked after each person's fields are filled.
  // SAFETY: mutation check: commented this check out -> tests/integration message-candidates.test.ts "refuses the subject" failed
  if (recipients.some((r) => subjectProblem(r.subject, names))) throw new MessageRefused('subject');
  const template = TEMPLATE[input.kind];
  /** One person's email: their own fields and the signed delete-data link only. */
  const email = (r: (typeof recipients)[number], deleteUrl: string) => {
    const base = { jobTitle: job.title, firstName: r.firstName, subject: r.subject, deleteUrl };
    return input.kind === 'own'
      ? {
          template: 'recruiter-message' as const,
          data: { ...base, body: r.text } satisfies TemplateData['recruiter-message'],
        }
      : input.kind === 'advance'
        ? {
            template: 'decision-advance' as const,
            data: { ...base, opening: r.text, round: round ?? '' } satisfies TemplateData['decision-advance'],
          }
        : {
            template: 'decision-not-advanced' as const,
            data: { ...base, opening: r.text } satisfies TemplateData['decision-not-advanced'],
          };
  };
  return { job, cause, template, recipients, email };
}
