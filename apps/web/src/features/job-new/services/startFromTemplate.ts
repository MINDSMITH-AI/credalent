'use server';

import { z } from 'zod';
import { getLibrary } from '@/server/jobs';
import { workspaceAction } from '@/server/workspace';
import { templateCompetency, type DraftCompetency } from '../domain/draft.ts';

// "Start from a template" (AIV-P1-559). Admins and recruiters of the active workspace (`library.read`; anyone else gets
// the 403 page), and only a template that workspace holds: another workspace's id is not found, under row-level
// security. Reads the template's competencies and saves nothing: they become rows of the draft the recruiter reviews and
// saves as the job's first, unapproved rubric. Nothing is approved here.
const draft = workspaceAction(
  'library.read',
  async (ctx, id): Promise<{ name: string; competencies: DraftCompetency[]; skipped: number } | null> => {
    const found = await getLibrary().templateDraft(ctx, id);
    return found && { ...found, competencies: found.competencies.map(templateCompetency) };
  },
  { input: z.uuid() },
);

/** The template's competencies as rows for a new draft; null when the template is not found. */
export async function startFromTemplate(id: string) {
  return draft(id);
}
