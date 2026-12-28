import { isAdmin } from '@credalent/workspaces';
import { getWorkspaces } from '@/server/workspace';
import { teamGate } from '../teamGate.ts';

// "Add people" is the owner's and admins' (`member.invite`), and a leader's for their own group (AIV-P2-216): anyone
// else gets a 403 before the form's data is read.
export default teamGate((ctx) =>
  isAdmin(ctx.role) ? getWorkspaces().authorize(ctx, 'member.invite') : getWorkspaces().listGroups(ctx),
);
