import 'server-only';
import { recruits, type WorkspaceContext } from '@credalent/workspaces';
import { tellApart } from '@/features/ranking/domain/tellApart.ts';
import { getCandidates } from './people';

/** What tells people of one name apart: addresses for admins and recruiters only (AGENTS.md 1.9), else when they came. */
export async function apartOf(
  ctx: WorkspaceContext,
  applicants: readonly { personId: string; displayName: string | null; receivedAt: Date }[],
) {
  const people = applicants.map((a) => ({ personId: a.personId, name: a.displayName, addedAt: a.receivedAt }));
  const twins = [...tellApart(people).keys()];
  if (!twins.length || !recruits(ctx.role)) return tellApart(people);
  const known = await getCandidates().getPeople(ctx, twins);
  return tellApart(people.map((p) => ({ ...p, email: known.get(p.personId)?.emails[0] })));
}
