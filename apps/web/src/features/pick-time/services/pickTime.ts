'use server';

import type { Tx } from '@credalent/db';
import type { Picked } from '@credalent/interviews';
import { credalentSender } from '@credalent/notifications';
import { log } from '@credalent/observability';
import { workspaceNameAsSystem } from '@credalent/workspaces/composition';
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
 * The interviewer's calendar file, as when a recruiter books, from the recruiter who offered the times, and that
 * recruiter's "the candidate chose a time". In the pick's transaction; nothing where sending is off (My desk and the
 * Interviews page show it either way). The candidate is emailed nothing: the invitation is the recruiter's own send.
 */
async function tellTheTeam(
  scope: { tx: Tx; workspaceId: string },
  { offerId, interview, at, offeredBy, jobTitle }: Picked,
) {
  const email = getNotifications();
  if (!email) return;
  const recruiter = await getIdentity().getUser(offeredBy, scope);
  const workspace = await workspaceNameAsSystem(scope.tx, scope.workspaceId);
  if (!recruiter || !workspace) throw new Error('recruiter or workspace not found');
  const name = recruiter.displayName ?? recruiter.email;
  await queueCalendarFile(scope, {
    interview,
    jobTitle,
    sender: { name, shortName: name.split(' ')[0] ?? name, email: recruiter.email, workspace },
  });
  await email.notifications.queueEmail(scope, {
    template: 'interview-time-picked',
    to: recruiter.email,
    causedBy: offerId,
    sender: credalentSender(workspace),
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
