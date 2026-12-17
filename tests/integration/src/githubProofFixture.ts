import type { Tx } from '@credalent/db';
import { sql } from 'drizzle-orm';
import { createHash, randomUUID } from 'node:crypto';

/** Sign-in already completed. The callback and state checks have their own integration suite. */
export async function provenAccount(
  tx: Tx,
  workspaceId: string,
  candidateId: string,
  sourceId: string,
  login: string,
  jobId: string,
  requestedBy: string,
  at: Date,
) {
  const requestId = randomUUID();
  await tx.execute(sql`insert into evidence.request (workspace_id,id,candidate_id,requested_by,job_id,login_source_id,confirmed_login,status,created_at,sent_at) values
 (${workspaceId},${requestId},${candidateId},${requestedBy},${jobId},${sourceId},${login},'closed',${at.toISOString()},${at.toISOString()})`);
  await tx.execute(sql`insert into evidence.github_proof_state (workspace_id,request_id,state_hash,expires_at,used_at)
 values (${workspaceId},${requestId},${createHash('sha256').update(randomUUID()).digest('hex')},${at.toISOString()},${at.toISOString()})`);
  await tx.execute(sql`insert into evidence.github_proof (workspace_id,candidate_id,request_id,account_id,login,proven_at)
 values (${workspaceId},${candidateId},${requestId},4242,${login},${at.toISOString()})`);
}
