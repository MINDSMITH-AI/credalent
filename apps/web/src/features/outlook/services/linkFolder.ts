'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { getOutlook } from '@/server/outlook';
import { jobAddedTo } from '@/server/reachJob';
import { workspaceAction, workspaceSteps } from '@/server/workspace';
import type { OutlookFolderAnswers } from '../domain/outlook.ts';

// The job page's "Link an Outlook folder" (AIV-P2-174). Microsoft is asked between transactions, so these run in steps:
// intake checks in each that the member is an admin or recruiter on the job, reads only their own mailbox, and audits.

const CHANNEL_WORDING_KEY = 'channels.rightToProcess.v1';
const jobSchema = z.uuid();
// Microsoft's own id, never a path (the module refuses anything else too).
const folderSchema = z
  .string()
  .max(600)
  .regex(/^[A-Za-z0-9_=-]+$/);

export async function listOutlookFolders(jobId: string): ReturnType<OutlookFolderAnswers['folders']> {
  return getOutlook().listOutlookFolders(workspaceSteps(), jobSchema.parse(jobId));
}

export async function previewOutlookFolder(
  jobId: string,
  folderId: string,
): ReturnType<OutlookFolderAnswers['preview']> {
  const found = await getOutlook().previewOutlookFolder(
    workspaceSteps(),
    jobSchema.parse(jobId),
    folderSchema.parse(folderId),
  );
  return 'problem' in found ? found : { emails: found.emailsWithAttachments, dailyCap: found.dailyCap };
}

/** The recruiter ticked the standing confirmation and chose "Import"; the wording key is the server's. */
export async function linkOutlookFolder(jobId: string, folderId: string): ReturnType<OutlookFolderAnswers['link']> {
  const answer = await getOutlook().linkOutlookFolder(workspaceSteps(), {
    jobId: jobSchema.parse(jobId),
    folderId: folderSchema.parse(folderId),
    rightToProcessConfirmed: true,
    wordingKey: CHANNEL_WORDING_KEY,
  });
  if (!answer) revalidatePath(`/app/jobs/${jobId}/import`);
  return answer;
}

const unlink = workspaceAction('candidate.create', (ctx, { jobId }) => getOutlook().unlinkOutlookFolder(ctx, jobId), {
  input: z.object({ jobId: jobSchema }),
  resource: jobAddedTo,
});

export async function unlinkOutlookFolder(jobId: string): Promise<void> {
  // After commit: Microsoft is asked to stop announcing the folder's mail.
  await (
    await unlink({ jobId })
  )();
  revalidatePath(`/app/jobs/${jobId}/import`);
}
