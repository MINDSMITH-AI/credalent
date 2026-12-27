import { answerFor, type WorkspaceEntitlementsContract } from '@credalent/billing';
import type { WorkspaceContext } from '@credalent/workspaces';

type Ports = {
  entitlements: Pick<WorkspaceEntitlementsContract, 'entitlementsFor'>;
  workspaces: {
    trialSeatLimit(ctx: WorkspaceContext): Promise<number | null>;
    seatsUsed(ctx: WorkspaceContext): Promise<number>;
  };
  claim(ctx: WorkspaceContext): Promise<void>;
  pilot: boolean;
};

/**
 * The places still free, as the web app's guard counts them (apps/web/src/server/features.ts), under the same lock: a
 * running trial's own places (AIV-P5-056), else the plan's. Null: no limit.
 */
export function placesFree({ entitlements, workspaces, claim, pilot }: Ports) {
  return async (ctx: WorkspaceContext): Promise<number | null> => {
    const trial = pilot ? null : await workspaces.trialSeatLimit(ctx);
    let limit = trial;
    if (limit === null) {
      const held = (await entitlements.entitlementsFor(ctx.workspaceId))['core.members'];
      if (!held || !('value' in held) || typeof held.value !== 'number')
        return answerFor(held) === 'allowed' ? null : 0;
      limit = held.value;
    }
    await claim(ctx);
    return Math.max(0, limit - (await workspaces.seatsUsed(ctx)));
  };
}
