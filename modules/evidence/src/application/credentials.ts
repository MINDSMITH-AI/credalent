import type { Tx } from '@credalent/db';
import type { WorkspaceContext } from '@credalent/workspaces';
import { credentialSchema } from '../domain/credentials.ts';
import { EvidenceError } from '../domain/evidence.ts';
import type { Ports } from './evidence.ts';
import { candidateAccess } from './reach.ts';

/** Over one workspace-scoped transaction; every method filters by `workspaceId`. */
export type CredentialStore = {
  /** True once a person confirmed it on the issuer's page; locks the row. */
  confirmed(workspaceId: string, sourceId: string): Promise<boolean>;
  save(row: {
    workspaceId: string;
    sourceId: string;
    candidateId: string;
    issuer: string;
    name: string;
    awardedOn: string | null;
    verificationUrl: string | null;
    confirmedBy: string | null;
    confirmedAt: Date | null;
    supportsItemId: string | null;
    recordedAt: Date;
  }): Promise<void>;
  /** Marks the source "Confirmed by the issuer" and its read items with what that shows. */
  confirmSource(workspaceId: string, sourceId: string, at: Date): Promise<void>;
};

export type CredentialPorts = Pick<
  Ports,
  'storeFor' | 'authorize' | 'candidateJob' | 'peopleInReach' | 'audit' | 'publishMappingRequested' | 'now'
> & { credentialStoreFor(tx: Tx): CredentialStore };

export function credentialUseCases(p: CredentialPorts) {
  return {
    /**
     * What a person records of a received assessment or certificate (AIV-P1-561): issuer or provider, what it names,
     * its date and, for a certificate, the issuer's verification link and that they checked it there, which makes it
     * one independent source for the certificate and, at most, the one claim named. Admins and recruiters on the
     * candidate's job. Audited `credential.recorded` with ids only, last (never an issuer or a name).
     */
    async recordCredential(
      ctx: WorkspaceContext,
      where: { candidateId: string; jobId: string; sourceId: string },
      input: unknown,
    ): Promise<void> {
      const { candidateId, jobId, sourceId } = where;
      const job = await p.candidateJob(ctx, candidateId, jobId);
      // SAFETY: mutation check: removed this authorize -> portal-submissions.test.ts "a hiring owner granted another job records and reads nothing" failed
      await p.authorize(ctx, 'candidate.create', job ?? undefined);
      if (!job) throw new EvidenceError('not_found');
      const parsed = credentialSchema.safeParse(input);
      if (!parsed.success) throw new EvidenceError('credential');
      const { confirmed, supportsItemId, ...facts } = parsed.data;
      const evidence = p.storeFor(ctx.tx);
      const [source] = await evidence.describe(ctx.workspaceId, [sourceId]);
      // SAFETY: what answered another job's request is not this recruiter's to record on (ADR-029 point 11).
      if ((await candidateAccess(p).otherJobSources(ctx, [candidateId])).has(sourceId.toLowerCase()))
        throw new EvidenceError('not_found');
      if (source?.candidateId !== candidateId || (source.kind !== 'assessment' && source.kind !== 'certification'))
        throw new EvidenceError('not_found');
      // SAFETY: only an issuer confirms a certificate; a test result has no verification page to check.
      if (confirmed && source.kind !== 'certification') throw new EvidenceError('credential');
      if (supportsItemId) {
        const [item] = await evidence.list(ctx.workspaceId, { candidateId, itemIds: [supportsItemId] }, jobId);
        if (!item || item.sourceId === sourceId) throw new EvidenceError('not_found');
      }
      const store = p.credentialStoreFor(ctx.tx);
      // What the issuer confirmed stays as recorded.
      if (await store.confirmed(ctx.workspaceId, sourceId)) throw new EvidenceError('credential_confirmed');
      const at = p.now();
      await store.save({
        ...facts,
        workspaceId: ctx.workspaceId,
        sourceId,
        candidateId,
        confirmedBy: confirmed ? ctx.userId : null,
        confirmedAt: confirmed ? at : null,
        supportsItemId,
        recordedAt: at,
      });
      if (confirmed) {
        await store.confirmSource(ctx.workspaceId, sourceId, at);
        await p.publishMappingRequested(ctx.tx, { workspaceId: ctx.workspaceId, candidateId, jobId }, at);
      }
      await p.audit(ctx, {
        action: 'credential.recorded',
        subject: { type: 'evidence_source', id: sourceId },
        after: { candidateId, jobId, confirmed, ...(supportsItemId && { supportsItemId }) },
      });
    },
  };
}
