import 'server-only';
import type { LiveTaskView } from '@credalent/interviews';
import { ForbiddenError } from '@credalent/workspaces';
import { z } from 'zod';
import { getInterviews } from '@/server/interviews';
import { inActiveWorkspace } from '@/server/workspace';

/**
 * The interview's revealed live tasks (AIV-P2-055) for the scorecard page; null for a member who does not hold its
 * scorecard (its interviewer or an admin, on the job), who gets no panel, and with no workspace. Stored reads only.
 */
export async function loadLiveTasks(interviewId: string): Promise<LiveTaskView[] | null> {
  if (!z.uuid().safeParse(interviewId).success) return null;
  const result = await inActiveWorkspace(async (ctx) => {
    try {
      return await getInterviews().getLiveTasks(ctx, interviewId);
    } catch (error) {
      if (error instanceof ForbiddenError) return null;
      throw error;
    }
  });
  return result && result.value;
}
