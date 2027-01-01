'use server';

import { log } from '@credalent/observability';
import { forbidden, unstable_rethrow } from 'next/navigation';
import { z } from 'zod';
import { offJob } from '@/features/ranking/domain/ranking.ts';
import { getDecisions } from '@/server/decisions';
import { getIntake } from '@/server/intake';
import { getJobs } from '@/server/jobs';
import { survivorsOf } from '@/server/people';
import { getWorkspaces, inActiveWorkspace } from '@/server/workspace';
import type { Undecided } from '../domain/closeJob.ts';

/**
 * Who on the job still has no answer, read when "Close job" opens (AIV-P1-785): everyone on it whose latest
 * recorded decision is no final answer. Do not advance and a hire are final; a Hold, an Advance and no decision are not. Admins and recruiters on the job (`candidate.message`); anyone else
 * gets the 403 page. Opaque application ids only, never a name. Writes nothing and contacts nobody. Null when the read
 * failed or the job is not theirs.
 */
export async function loadUndecided(input: unknown): Promise<Undecided | null> {
  const parsed = z.uuid().safeParse(input);
  if (!parsed.success) return null;
  let result;
  try {
    result = await inActiveWorkspace(async (ctx) => {
      const job = await getJobs().getJob(ctx, parsed.data);
      if (!job) return null;
      await getWorkspaces().authorize(ctx, 'candidate.message', { jobId: job.id, clientId: job.clientId });
      const hired = (await getDecisions().listHiresForJobs(ctx, [job.id])).get(job.id);
      const decided: { candidateId: string; decision: string; decidedAt: Date }[] = [];
      // shortcut: reads each decided pack in full, as the job header does; add the decided ids to listPacks' summary when
      // the decisions contract next changes.
      for (const { id, status } of await getDecisions().listPacks(ctx, job.id)) {
        const pack = status === 'decided' ? await getDecisions().getPack(ctx, id) : null;
        decided.push(...(pack?.decisions ?? []));
      }
      // A decision keeps the id it was recorded with; it is read as the person's who holds it now (AIV-P1-799).
      const now = await survivorsOf(
        ctx,
        decided.map((d) => d.candidateId),
      );
      const latest = new Map<string, (typeof decided)[number]>();
      for (const d of decided) {
        const who = now.get(d.candidateId) ?? d.candidateId;
        if (d.decidedAt >= (latest.get(who)?.decidedAt ?? d.decidedAt)) latest.set(who, d);
      }
      const answered = (personId: string) => personId === hired || latest.get(personId)?.decision === 'do_not_advance';
      const waiting = (await getIntake().listApplicationsForJob(ctx, job.id)).filter(
        (a) => !offJob(a.stage) && !answered(a.personId),
      );
      return { applicationIds: waiting.map((a) => a.applicationId) };
    });
  } catch (error) {
    unstable_rethrow(error);
    log.error(
      { area: 'job-header', 'error.type': error instanceof Error ? error.name : 'unknown' },
      'undecided people load failed',
    );
    return null;
  }
  if (!result) forbidden();
  return result.value;
}
