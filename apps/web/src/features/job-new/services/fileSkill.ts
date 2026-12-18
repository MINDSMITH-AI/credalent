'use server';

import { log } from '@credalent/observability';
import { z } from 'zod';
import { getSkillReview } from '@/server/jobs';
import { getWorkspaces, inActiveWorkspace } from '@/server/workspace';

const typed = z.string().trim().min(2).max(120);

/**
 * A skill name the recruiter typed that the catalogue lacks goes to the operator's review queue, as the description's own
 * proposals do (AIV-P1-558, AIV-P1-670). Only an admin or recruiter of the active workspace (`job.create`); anyone else is
 * refused. Nothing proposed is a skill, and the queue holds no workspace, job or person.
 * shortcut: filed with no category guess and the name as its excerpt; an operator sets the category when reviewing it.
 */
export async function fileSkillForReview(name: string): Promise<void> {
  const parsed = typed.safeParse(name);
  if (!parsed.success) return;
  const allowed = await inActiveWorkspace(async (ctx) => {
    await getWorkspaces().authorize(ctx, 'job.create');
    return true;
  });
  if (!allowed) return;
  try {
    await getSkillReview().proposeSkills([{ name: parsed.data, categoryGuess: null, excerpt: parsed.data }]);
  } catch (error) {
    log.warn(
      { area: 'job-new', 'error.type': error instanceof Error ? error.name : 'unknown' },
      'skill proposal failed',
    );
  }
}
