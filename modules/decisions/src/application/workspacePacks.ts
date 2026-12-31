import type { Tx } from '@credalent/db';
import { ForbiddenError, type WorkspaceContext } from '@credalent/workspaces';
import type { DecisionPack } from '../domain/pack.ts';
import type { Ports } from './packs.ts';

/** A pack as the cross-job Decision packs page lists it (AIV-P1-219): no candidate id, score or decision. */
export type WorkspacePack = Pick<DecisionPack, 'id' | 'jobId' | 'name' | 'status' | 'preparedAt'> & {
  members: number;
  /** Its client links by state at `now` (`shareState`: revoked wins over expired). */
  links: { active: number; expired: number; revoked: number };
  /** How many of its members are recorded as hired (one opening per job); absent with none. A count, never an id. */
  hired?: number;
};

type WorkspacePacksPorts = Pick<Ports, 'jobsFor' | 'now'> & {
  /** Every pack of the workspace, newest first, in one query filtered by `workspaceId`. */
  listWorkspacePacks(tx: Tx, workspaceId: string, now: Date): Promise<WorkspacePack[]>;
};

export function workspacePacksUseCases(ports: WorkspacePacksPorts) {
  return {
    async listWorkspacePacks(ctx: WorkspaceContext): Promise<WorkspacePack[]> {
      // Mirrors pack.view's roles (workspaces permissions.ts): an interviewer is refused even with no pack to check.
      if (ctx.role === 'interviewer') throw new ForbiddenError();
      const packs = await ports.listWorkspacePacks(ctx.tx, ctx.workspaceId, ports.now());
      // A job hidden from the context (a hiring owner not granted it) keeps its packs off the list.
      const visible = await ports.jobsFor(ctx, 'pack.view', [...new Set(packs.map((p) => p.jobId))]);
      return packs.filter((p) => visible.has(p.jobId));
    },
  };
}
