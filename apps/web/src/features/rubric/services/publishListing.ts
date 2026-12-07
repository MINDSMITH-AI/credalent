'use server';

import { JobError, PUBLIC_DESCRIPTOR_MAX } from '@credalent/jobs';
import { log } from '@credalent/observability';
import { revalidatePath } from 'next/cache';
import { forbidden, redirect, unstable_rethrow } from 'next/navigation';
import { z } from 'zod';
import { NO_ACCESS } from '@/features/shell/domain/saveFailure.ts';
import { getJobs } from '@/server/jobs';
import { refusedToNoAccess } from '@/server/noAccess';
import { outboundOn } from '@/server/notifications';
import { inActiveWorkspace } from '@/server/workspace';
import type { PublishResult } from '../domain/rubric.ts';

const input = z.object({
  jobId: z.uuid(),
  // Present to publish, absent to unpublish; the jobs module trims it and checks it does not name the client.
  publicDescriptor: z.string().max(PUBLIC_DESCRIPTOR_MAX).optional(),
});

/**
 * "Publish" in the preview and "Unpublish" (AIV-P1-015), each in one transaction with its audit entry and its
 * JobPublished.v1 or JobUnpublished.v1 event. The jobs module authorises `job.publish` (admins and recruiters) and needs
 * an approved rubric to publish. Anyone else: "Unpublish" redirects to the 403 page; "Publish" fails in its preview,
 * which keeps the descriptor typed (AIV-P1-302). Where sending is off (the pilot, AIV-P1-165) nothing is published;
 * unpublishing still works.
 */
export async function publishListing(raw: z.input<typeof input>): Promise<PublishResult> {
  const parsed = input.safeParse(raw);
  if (!parsed.success) return { error: 'failed' };
  const { jobId, publicDescriptor } = parsed.data;
  if (publicDescriptor !== undefined && !outboundOn()) return { error: 'failed' };
  const unpublish = publicDescriptor === undefined;
  let result;
  try {
    result = await inActiveWorkspace((ctx) =>
      publicDescriptor === undefined
        ? getJobs().unpublishJob(ctx, jobId)
        : getJobs().publishJob(ctx, jobId, { publicDescriptor }),
    );
  } catch (error) {
    if (unpublish) {
      refusedToNoAccess(error);
      // Row-level security hides a job the member is not granted, so a refusal can read as not found.
      if (error instanceof JobError && error.code === 'not_found') redirect(NO_ACCESS);
    }
    unstable_rethrow(error);
    if (error instanceof JobError && error.code === 'public_descriptor') return { error: 'descriptor' };
    // The name and code only: an error's detail can repeat what was typed (AGENTS.md 1.2).
    log.error(
      {
        area: 'rubric',
        'error.type': error instanceof Error ? error.name : 'unknown',
        'error.code': error instanceof JobError ? error.code : undefined,
      },
      'publish failed',
    );
    return { error: 'failed' };
  }
  if (!result) {
    if (unpublish) redirect(NO_ACCESS);
    forbidden();
  }
  revalidatePath(`/app/jobs/${jobId}`, 'layout');
  return { ok: true };
}
