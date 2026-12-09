import 'server-only';
import type { WorkspaceContext } from '@credalent/workspaces';
import { getIdentity } from '@/server/auth';
import { workspaceTimeZone } from '@/server/workspace';
import type { Profile } from '../domain/profile.ts';

/** The signed-in member's own profile, read in the request's transaction: the user is the session's (`ctx.userId`). */
export async function loadProfile(ctx: WorkspaceContext): Promise<Profile | null> {
  const user = await getIdentity().getUser(ctx.userId, ctx);
  return user && { displayName: user.displayName ?? '', email: user.email, timeZone: await workspaceTimeZone(ctx) };
}
