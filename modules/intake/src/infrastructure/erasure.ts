import type { Tx } from '@credalent/db';
import type { ErasureParticipant } from '@credalent/db/consumer';
import { and, eq, inArray } from 'drizzle-orm';
import { application, applicationSource, jobInvitation } from './schema.ts';

const applicationsOf = async (tx: Tx, workspaceId: string, personId: string) =>
  (
    await tx
      .select({ id: application.id })
      .from(application)
      .where(and(eq(application.workspaceId, workspaceId), eq(application.personId, personId)))
  ).map((a) => a.id);

/** The files the person's applications arrived with (their CVs), for the files participant to delete (AIV-P1-406). */
export async function personFileIds(tx: Tx, workspaceId: string, personId: string): Promise<string[]> {
  const ids = await applicationsOf(tx, workspaceId, personId);
  if (!ids.length) return [];
  const rows = await tx
    .select({ fileIds: applicationSource.fileIds })
    .from(applicationSource)
    .where(and(eq(applicationSource.workspaceId, workspaceId), inArray(applicationSource.applicationId, ids)));
  return rows.flatMap((r) => r.fileIds);
}

/** Intake's erasure participant (AIV-P1-406): the person's applications and what each arrived with, and the
 * invitations sent to them (AIV-P2-023). After `files`. */
export const intakeErasure: ErasureParticipant = {
  name: 'intake',
  after: ['files'],
  async erase(tx, workspaceId, personId) {
    const invitations = await tx
      .delete(jobInvitation)
      .where(and(eq(jobInvitation.workspaceId, workspaceId), eq(jobInvitation.personId, personId)))
      .returning({ id: jobInvitation.id });
    const ids = await applicationsOf(tx, workspaceId, personId);
    if (!ids.length) return { application: 0, application_source: 0, job_invitations: invitations.length };
    const sources = await tx
      .delete(applicationSource)
      .where(and(eq(applicationSource.workspaceId, workspaceId), inArray(applicationSource.applicationId, ids)))
      .returning({ id: applicationSource.id });
    const applications = await tx
      .delete(application)
      .where(and(eq(application.workspaceId, workspaceId), inArray(application.id, ids)))
      .returning({ id: application.id });
    return {
      application: applications.length,
      application_source: sources.length,
      job_invitations: invitations.length,
    };
  },
};
