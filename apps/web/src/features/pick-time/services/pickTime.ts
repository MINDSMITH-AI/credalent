'use server';

import { personLabel } from '@credalent/identity';
import type { Tx } from '@credalent/db';
import type { Picked } from '@credalent/interviews';
import { credalentSender } from '@credalent/notifications';
import { log } from '@credalent/observability';
import { recruitsAsSystem, workspaceNameAsSystem } from '@credalent/workspaces/composition';
import { unstable_rethrow } from 'next/navigation';
import { queueCalendarFile } from '@/features/interviews';
import { getIdentity } from '@/server/auth';
import { getTimePicks } from '@/server/interviews';
import { getNotifications } from '@/server/notifications';
import { publicEntry } from '@/server/publicEntry';
import { pickSchema, type PickResult } from '../domain/pickTime.ts';
import { pickAllowed } from './limit.ts';
import { toPickView } from './loadPick.ts';

/**
 * The interviewer's calendar file, as when a recruiter books, and "the candidate chose a time" to the recruiter who
 * offered it. In the pick's transaction; nothing where sending is off (My desk and the Interviews page show it either
 * way). The candidate is emailed nothing: the invitation is the recruiter's own send.
 */
async function tellTheTeam(
  scope: { tx: Tx; workspaceId: string },
  { offerId, interview, at, offeredBy, jobTitle }: Picked,
) {
  const email = getNotifications();
  if (!email) return;
  const credalent = credalentSender((await workspaceNameAsSystem(scope.tx, scope.workspaceId)) ?? 'Credalent');
  // SAFETY: whoever offered the times may have left the workspace or changed role since: they are then neither told nor
  // named, the file comes from Credalent, and My desk tells the other recruiters. The candidate's booking stands.
  const recruiter = (await recruitsAsSystem(scope.tx, scope.workspaceId, offeredBy))
    ? await getIdentity().getUser(offeredBy, scope)
    : null;
  const name = recruiter && personLabel(recruiter);
  await queueCalendarFile(scope, {
    interview,
    jobTitle,
    sender: name ? { ...credalent, name, shortName: name.split(' ')[0] ?? name, email: recruiter.email } : credalent,
  });
  if (!recruiter) return;
  await email.notifications.queueMemberEmail(scope, offeredBy, {
    template: 'interview-time-picked',
    to: recruiter.email,
    causedBy: offerId,
    jobId: interview.jobId,
    sender: credalent,
    data: { jobTitle, round: interview.round, scheduledAt: at, link: `${email.origin}/app/interviews` },
  });
}

/**
 * "Book this time" (AIV-P1-312). Next's server actions refuse a cross-site post (their Origin check), so no cookie is
 * needed. Nothing about the candidate, the time or the token reaches a log (AGENTS.md 1.2).
 */
export const pickTime = publicEntry(
  "the link's token is the only credential: it books only its own interview, at a time offered to it, in its workspace",
  async (input: unknown): Promise<PickResult> => {
    if (!(await pickAllowed())) return { status: 'limited' };
    const parsed = pickSchema.safeParse(input);
    if (!parsed.success) return { status: 'gone' };
    try {
      const outcome = await getTimePicks().pickTime(parsed.data.token, new Date(parsed.data.at), tellTheTeam);
      if (!outcome) return { status: 'gone' };
      return outcome.status === 'booked'
        ? { status: 'booked', at: outcome.at.toISOString() }
        : { status: 'taken', page: toPickView(outcome.page) };
    } catch (error) {
      unstable_rethrow(error);
      log.error(
        { area: 'pick-time', 'error.type': error instanceof Error ? error.name : 'unknown' },
        'interview time not booked',
      );
      return { status: 'failed' };
    }
  },
);
