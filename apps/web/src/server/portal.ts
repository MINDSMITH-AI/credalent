import 'server-only';
import { createAudit } from '@credalent/audit/composition';
import { readPersonAsSystem } from '@credalent/candidates/composition';
import type { EvidencePortal } from '@credalent/evidence';
import { createEvidencePortal } from '@credalent/evidence/composition';
import { createPortalUploads } from '@credalent/files/composition';
import { createApprovedRubricReads, readJobTitleAsSystem } from '@credalent/jobs/composition';
import { createAnswerNotice } from '@credalent/notifications/composition';
import { recruitsAsSystem, workspaceActiveAsSystem, workspaceNameAsSystem } from '@credalent/workspaces/composition';
import { getIdentity } from './auth';
import { exchangeGitHubCode, githubSettings } from './githubProof';
import { getDb } from './db';
import { env } from './env';
import { blobStore } from './files';
import { getNotifications } from './notifications';

let portal: EvidencePortal | undefined;
let uploads: ReturnType<typeof createPortalUploads> | null | undefined;

/** The upload portal's uploads (AIV-P1-041); null when this environment has no storage account, so none is offered. */
export function getPortalUploads(): ReturnType<typeof createPortalUploads> | null {
  if (uploads !== undefined) return uploads;
  const blobs = blobStore();
  uploads = blobs
    ? createPortalUploads({ db: getDb(), blobs, malwareScanning: env().MALWARE_SCANNING === 'on' })
    : null;
  return uploads;
}

/** The candidate upload portal (AIV-P1-041): no session; the link's token is the only credential. */
export const getPortal = (): EvidencePortal =>
  (portal ??= createEvidencePortal({
    ...(githubSettings() && { exchangeGitHubCode }),
    db: getDb(),
    readPerson: readPersonAsSystem,
    readJobTitle: readJobTitleAsSystem,
    readCompetencies: async (tx, workspaceId, jobId) =>
      (await createApprovedRubricReads().approvedRubric(tx, workspaceId, jobId))?.competencies ?? [],
    cleanPortalFile: async (tx, workspaceId, requestId, fileId) =>
      (await getPortalUploads()?.isClean({ tx, workspaceId, userId: requestId }, fileId)) ?? false,
    workspaceActive: workspaceActiveAsSystem,
    // With no storage account nothing could be uploaded, so there is nothing to delete.
    deletePortalFiles: async (tx, workspaceId, requestId) =>
      (await getPortalUploads()?.deleteUploads({ tx, workspaceId, userId: requestId })) ?? 0,
    audit: createAudit(getDb()),
    // AIV-P2-163: the member who created the request hears by email, once, with the candidate's send, where sending is
    // on; My desk shows it either way. Never the candidate's name, answers or score.
    onAnswered: async (tx, request) => {
      const sending = getNotifications();
      if (!sending) return;
      await createAnswerNotice({
        ...sending,
        recruits: recruitsAsSystem,
        email: async (t, userId) => (await getIdentity().getUser(userId, { tx: t }))?.email ?? null,
        jobTitle: readJobTitleAsSystem,
        workspaceName: workspaceNameAsSystem,
      })(tx, request);
    },
  }));
