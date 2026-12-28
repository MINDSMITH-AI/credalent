// A jobs.job row for a suite that names a job id with no job behind it: a member's job scope reads the job (AIV-P1-410).
import type { Db } from '@credalent/db';
import { sql } from 'drizzle-orm';

export async function seedJobRow(admin: Db, workspaceId: string, jobId: string): Promise<void> {
  await admin.execute(sql`insert into jobs.job (id, workspace_id, title, job_type, description, stage, published,
      synthetic, created_by, created_at)
    values (${jobId}, ${workspaceId}, 'Backend Engineer', 'engineering', '', 'defining_rubric', false, true, ${workspaceId}, now())`);
}
