import 'server-only';
import { createAudit } from '@credalent/audit/composition';
import { createApplyUploads } from '@credalent/files/composition';
import { SLUG, type ApplyReads } from '@credalent/jobs';
import { createApplyReads } from '@credalent/jobs/composition';
import type { CandidateSite } from '@credalent/workspaces';
import { createCandidateSite } from '@credalent/workspaces/composition';
import { getDb } from './db';
import { env } from './env';
import { blobStore } from './files';

// The candidate site's apply form (AIV-P3-008): no member. Server-side only; the form's actions check the candidate
// session and that the slug names an open job before anything here runs.

let reads: ApplyReads | undefined;
/** The open job at a public slug, with the two competencies the form asks links for; read as aivera_public then as the workspace. */
export const getApplyReads = (): ApplyReads => (reads ??= createApplyReads(getDb()));

/**
 * The job someone is on their way to apply to, for the sign-up and sign-in pages they pass (AIV-P1-788): the title of the
 * open job whose apply form `next` is, else null. `next` is already sanitised by its page; the title is read here, so no
 * address can make a page name another job.
 */
export async function applyingTo(next: string): Promise<string | null> {
  const slug = /^\/jobs\/([^/?#]{1,100})\/apply(?:[?#]|$)/.exec(next)?.[1];
  const found = slug && SLUG.test(slug) ? await getApplyReads().findApplyTarget(slug) : null;
  return found && 'title' in found ? found.title : null;
}

let site: CandidateSite | undefined;
/** The workspace's scoped transaction for an application: a fixed actor, never a member. */
export const getCandidateSite = (): CandidateSite => (site ??= createCandidateSite(getDb(), createAudit(getDb())));

let uploads: ReturnType<typeof createApplyUploads> | null | undefined;
/** CV uploads of the apply form; null when this environment has no storage account, so no upload is offered. */
export function getApplyUploads(): ReturnType<typeof createApplyUploads> | null {
  if (uploads !== undefined) return uploads;
  const blobs = blobStore();
  uploads = blobs ? createApplyUploads({ db: getDb(), blobs, malwareScanning: env().MALWARE_SCANNING === 'on' }) : null;
  return uploads;
}
