import 'server-only';
import type { Action, WorkspaceContext } from '@credalent/workspaces';
import type { ReactNode } from 'react';
import { getWorkspaces, inActiveWorkspace, settingsLocked } from '@/server/workspace';

/**
 * A layout of the team pages (AIV-P2-208, AIV-P2-209) that authorises `action` above the pages' loading states, so a
 * role without it gets a real 403 response, not a streamed 200. Where the role alone does not decide (a group's leader,
 * AIV-P2-216) `allowed` is the module's own check. Each page still authorises in its loader.
 */
export const teamGate = (allowed: Action | ((ctx: WorkspaceContext) => Promise<unknown>)) =>
  async function TeamGate({ children }: { children: ReactNode }) {
    // An admin with no second factor reads nothing here: the Settings layout above says why (AIV-P1-480), and each
    // page returns nothing. With no workspace the recruiter layout shows the create-workspace page.
    if (!(await settingsLocked()))
      await inActiveWorkspace((ctx) =>
        typeof allowed === 'function' ? allowed(ctx) : getWorkspaces().authorize(ctx, allowed),
      );
    return children;
  };
