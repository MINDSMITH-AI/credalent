import type { Tx } from '@credalent/db';
import type { ErasureParticipant } from '@credalent/db/consumer';
import { and, eq, inArray, ne, or } from 'drizzle-orm';
import { ERASED_SHA256 } from '../domain/channel.ts';
import { application, applicationSource, channelArrival, jobInvitation } from './schema.ts';

const applicationsOf = async (tx: Tx, workspaceId: string, personId: string) =>
  (
    await tx
      .select({ id: application.id })
      .from(application)
      .where(and(eq(application.workspaceId, workspaceId), eq(application.personId, personId)))
  ).map((a) => a.id);

/** The channel arrivals that are the person's: filed as one of their sources, or the same CV as one of them. */
async function arrivalsOf(tx: Tx, workspaceId: string, applicationIds: string[]) {
  const sources = await tx
    .select({ id: applicationSource.id, cvHash: applicationSource.cvHash, fileIds: applicationSource.fileIds })
    .from(applicationSource)
    .where(
      and(eq(applicationSource.workspaceId, workspaceId), inArray(applicationSource.applicationId, applicationIds)),
    );
  const hashes = sources.flatMap((s) => s.cvHash ?? []);
  // shortcut: an unfiled arrival of a different file from the same person (an image, another CV) names nobody, so it is
  // not found here; a person dismisses it, or a retention purge of the Needs review list covers it before the pilot.
  const arrivals = await tx
    .select({ id: channelArrival.id, fileId: channelArrival.fileId })
    .from(channelArrival)
    .where(
      and(
        eq(channelArrival.workspaceId, workspaceId),
        or(
          inArray(
            channelArrival.sourceId,
            sources.map((s) => s.id),
          ),
          inArray(channelArrival.sha256, hashes),
        ),
      ),
    );
  return { arrivals, sourceFileIds: sources.flatMap((s) => s.fileIds) };
}

/**
 * Deletes the arrivals. An Outlook one stays as a tombstone (ADR-034): the mail is still in the recruiter's folder, so
 * without it the next read would file the erased person again. Only the job's and the hashed message and attachment
 * ids are left, none of which comes from the person; an empty `sha256` marks it.
 */
async function eraseArrivals(tx: Tx, workspaceId: string, arrivalIds: string[]) {
  const these = and(eq(channelArrival.workspaceId, workspaceId), inArray(channelArrival.id, arrivalIds));
  // SAFETY: mutation check: deleted Outlook arrivals too -> outlook-import.test.ts "is not filed again" failed
  await tx.delete(channelArrival).where(and(these, ne(channelArrival.channel, 'outlook')));
  await tx
    .update(channelArrival)
    .set({
      status: 'dismissed',
      reason: null,
      fileId: null,
      sha256: ERASED_SHA256,
      fileName: null,
      fileType: '',
      sizeBytes: 0,
      receivedAt: new Date(0),
      acceptedAt: null,
      sourceId: null,
    })
    .where(these);
}

/** The files the person's applications arrived with (their CVs), for the files participant to delete (AIV-P1-406). */
export async function personFileIds(tx: Tx, workspaceId: string, personId: string): Promise<string[]> {
  const ids = await applicationsOf(tx, workspaceId, personId);
  if (!ids.length) return [];
  const { arrivals, sourceFileIds } = await arrivalsOf(tx, workspaceId, ids);
  return [...new Set([...sourceFileIds, ...arrivals.flatMap((a) => a.fileId ?? [])])];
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
    if (!ids.length)
      return { application: 0, application_source: 0, job_invitations: invitations.length, channel_arrivals: 0 };
    // Before the sources go: they are what names the person's arrivals.
    const { arrivals } = await arrivalsOf(tx, workspaceId, ids);
    if (arrivals.length)
      await eraseArrivals(
        tx,
        workspaceId,
        arrivals.map((a) => a.id),
      );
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
      channel_arrivals: arrivals.length,
    };
  },
};
