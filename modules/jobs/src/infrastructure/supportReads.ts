import type { Tx } from '@credalent/db/client';
import { asc, desc, eq, sql } from 'drizzle-orm';
import { job, rubricVersion } from './schema.ts';

// The setup of a workspace's jobs, for support while its admin allows it (AIV-P5-083, ADR-030 point 3): never
// applications, and never a scoring guide's content. The job scope is all for this transaction only (ADR-012 point 6).

const wholeWorkspace = (tx: Tx) => tx.execute(sql`select set_config('app.job_scope', 'all', true)`);

export async function supportJobsAsSystem(tx: Tx, workspaceId: string) {
  await wholeWorkspace(tx);
  return tx
    .select({
      id: job.id,
      title: job.title,
      description: job.description,
      stage: job.stage,
      clientId: job.clientId,
      hiringOwnerUserId: job.hiringOwnerUserId,
      published: job.published,
      publishedAt: job.publishedAt,
    })
    .from(job)
    .where(eq(job.workspaceId, workspaceId))
    .orderBy(desc(job.createdAt), desc(job.id));
}

export async function supportGuidesAsSystem(tx: Tx, workspaceId: string) {
  await wholeWorkspace(tx);
  return tx
    .select({
      jobId: rubricVersion.jobId,
      version: rubricVersion.version,
      status: rubricVersion.status,
      approvedBy: rubricVersion.approvedBy,
      approvedAt: rubricVersion.approvedAt,
    })
    .from(rubricVersion)
    .where(eq(rubricVersion.workspaceId, workspaceId))
    .orderBy(asc(rubricVersion.jobId), desc(rubricVersion.version));
}
