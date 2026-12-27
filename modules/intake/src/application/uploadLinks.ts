import { createHash, randomBytes } from 'node:crypto';
import type { Tx } from '@credalent/db';
import { ForbiddenError, type Action, type JobResource, type WorkspaceContext } from '@credalent/workspaces';
import { IntakeError } from '../domain/application.ts';
import { addingTo } from './applications.ts';

// A recruiter's one-time CV upload link (AIV-P1-231, ADR-021 point 1): CVs go to Credalent through a page of its own,
// never through the chat. The link is bound to the member it was issued to, its workspace and its job, works for 30
// minutes, and is used once, by the transaction that confirms its first batch. Its token is 32 random bytes, stored as
// its hash only: unguessable, and a database read never yields a working link (as invitations' tokens).

const UPLOAD_LINK_TTL_MS = 30 * 60_000;

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

export type UploadLinkRow = {
  id: string;
  workspaceId: string;
  userId: string;
  jobId: string;
  tokenHash: string;
  expiresAt: Date;
};

export type UploadLinkStore = {
  insert(link: UploadLinkRow): Promise<void>;
  /** The job of the member's link with this hash, unused and unexpired at `at`; null otherwise. */
  findOpen(workspaceId: string, match: { userId: string; tokenHash: string; at: Date }): Promise<string | null>;
  /** As `findOpen`, and marks it used in the same statement: of two concurrent calls only one gets the job. */
  use(workspaceId: string, match: { userId: string; tokenHash: string; at: Date }): Promise<string | null>;
};

export type UploadLinkPorts = {
  storeFor(tx: Tx): UploadLinkStore;
  authorize(ctx: WorkspaceContext, action: Action, resource?: JobResource): Promise<void>;
  jobResource(ctx: WorkspaceContext, jobId: string): Promise<JobResource | null>;
  /** Throws `JobClosedError` when the job is closed (the jobs contract's `assertJobOpen`, AIV-P1-478). */
  jobOpen(ctx: WorkspaceContext, jobId: string): Promise<void>;
  newId(): string;
  now(): Date;
};

export function uploadLinkUseCases(p: UploadLinkPorts) {
  const adding = addingTo(p);
  const match = (ctx: WorkspaceContext, token: string) => ({
    userId: ctx.userId,
    tokenHash: hashToken(token),
    at: p.now(),
  });
  return {
    async issueUploadLink(ctx: WorkspaceContext, jobId: string): Promise<{ token: string; expiresAt: Date }> {
      const resource = await adding(ctx, jobId);
      await p.jobOpen(ctx, resource.jobId);
      const token = randomBytes(32).toString('base64url');
      const expiresAt = new Date(p.now().getTime() + UPLOAD_LINK_TTL_MS);
      await p.storeFor(ctx.tx).insert({
        id: p.newId(),
        workspaceId: ctx.workspaceId,
        userId: ctx.userId,
        jobId: resource.jobId,
        tokenHash: hashToken(token),
        expiresAt,
      });
      return { token, expiresAt };
    },
    async openUploadLink(ctx: WorkspaceContext, token: string): Promise<string | null> {
      // A member whose role no longer adds candidates reads the link as gone, not as a page that refuses on save; so
      // does a recruiter in a group who no longer works on the link's job (ADR-029 point 11).
      try {
        if (!ctx.reach) await p.authorize(ctx, 'candidate.create');
        const jobId = await p.storeFor(ctx.tx).findOpen(ctx.workspaceId, match(ctx, token));
        if (jobId && ctx.reach) await adding(ctx, jobId);
        return jobId;
      } catch (error) {
        if (error instanceof ForbiddenError || (error instanceof IntakeError && error.code === 'job_not_found'))
          return null;
        throw error;
      }
    },
    async useUploadLink(ctx: WorkspaceContext, token: string): Promise<string | null> {
      const jobId = await p.storeFor(ctx.tx).use(ctx.workspaceId, match(ctx, token));
      // The job is checked again for a recruiter in a group: the throw rolls the use back, so the link stays unused.
      if (jobId && ctx.reach) await adding(ctx, jobId);
      return jobId;
    },
  };
}
