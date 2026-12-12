'use server';

import { parseRepositoryUrl } from '@credalent/evidence';
import { IntakeError } from '@credalent/intake';
import { log } from '@credalent/observability';
import { revalidatePath } from 'next/cache';
import { forbidden, unstable_rethrow } from 'next/navigation';
import { getIntake } from '@/server/intake';
import { inActiveWorkspace } from '@/server/workspace';
import { addLinkSchema, type AddLinkResult } from '../domain/addLink.ts';

const REFUSED = { link_exists: 'exists', link_not_readable: 'notReadable' } as const;

/**
 * A member adds a work link on a candidate's application (AIV-P1-076, AIV-P1-469). The intake module checks the
 * application's job (admins and recruiters only; anyone else gets the 403 page), refuses a link already on it, keeps
 * the link with who added it, queues its read and audits `evidence.link_added` last. Nothing about the link reaches a
 * log, a toast or an address (AGENTS.md 1.2).
 */
export async function addLink(input: unknown): Promise<AddLinkResult> {
  const parsed = addLinkSchema.safeParse(input);
  if (!parsed.success)
    return { ok: false, error: parsed.error.issues.some((i) => i.path[0] === 'url') ? 'invalidUrl' : 'failed' };
  const { applicationId, origin } = parsed.data;
  // One spelling per GitHub repository (case, a trailing slash, `?tab=`), so the same repository is caught as already added.
  const repo = parseRepositoryUrl(parsed.data.url);
  const url = repo ? `https://github.com/${repo.owner}/${repo.name}` : parsed.data.url;
  try {
    const result = await inActiveWorkspace((ctx) => getIntake().addLink(ctx, applicationId, url, origin));
    if (!result) forbidden();
  } catch (error) {
    unstable_rethrow(error);
    // Another workspace's application is not found under row-level security: the 403 page, saying nothing of it.
    if (error instanceof IntakeError && error.code === 'application_not_found') forbidden();
    if (error instanceof IntakeError && error.code in REFUSED)
      return { ok: false, error: REFUSED[error.code as keyof typeof REFUSED] };
    log.error({ area: 'evidence', 'error.type': error instanceof Error ? error.name : 'unknown' }, 'add link failed');
    return { ok: false, error: 'failed' };
  }
  // The profile lists the link with "Reading…" (its page is rendered on the server).
  revalidatePath('/app/candidates', 'layout');
  return { ok: true };
}
