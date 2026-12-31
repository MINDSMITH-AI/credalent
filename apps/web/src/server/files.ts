import 'server-only';
import { createAudit } from '@credalent/audit/composition';
import { limiter } from '@credalent/db/consumer';
import { readWholeText } from '@credalent/documents';
import type { FilesContract } from '@credalent/files';
import { createBlobStore, createCleanFileReader, createCvLinkFetcher, createFiles } from '@credalent/files/composition';
import { createFilesInReach } from '@credalent/evidence/composition';
import { createPeopleInReach, readFilesOnJobsAsSystem } from '@credalent/intake/composition';
import { log } from '@credalent/observability';
import type { WorkspaceContext } from '@credalent/workspaces';
import { getDb } from './db';
import { env } from './env';
import { getWorkspaces } from './workspace';

let files: FilesContract | undefined;
let store: ReturnType<typeof createBlobStore> | null | undefined;

/**
 * The app's Blob storage, or null when this environment has no storage account. Signed in with the app identity on
 * Azure; with Azurite's development account when the emulator is on (AIV-P1-214, local only, env.ts).
 */
export function blobStore() {
  if (store !== undefined) return store;
  const { AZURE_STORAGE_BLOB_URL: url, AZURE_STORAGE_EMULATOR } = env();
  // The identity's client id comes from AZURE_CLIENT_ID, which DefaultAzureCredential reads itself.
  store = url ? createBlobStore({ url, developmentStorage: AZURE_STORAGE_EMULATOR === 'on' }) : null;
  return store;
}

/**
 * The app's files module (AIV-P0-016), signed in to Blob storage with the app identity; null when this environment
 * has no storage account, so no upload or download is offered.
 */
export function getFiles(): { files: FilesContract; malwareScanning: boolean } | null {
  const blobs = blobStore();
  if (!blobs) return null;
  const malwareScanning = env().MALWARE_SCANNING === 'on';
  files ??= createFiles({
    db: getDb(),
    workspaces: getWorkspaces(),
    audit: createAudit(getDb()),
    blobs,
    malwareScanning,
    // A recruiter in a group opens and names only the files of people on the jobs they see (ADR-029 point 11).
    inReach: createFilesInReach(getWorkspaces(), createPeopleInReach(getWorkspaces()), readFilesOnJobsAsSystem),
  });
  return { files, malwareScanning };
}

let logoReader: ReturnType<typeof createCleanFileReader> | undefined;

/**
 * Reads a clean file's bytes in the request's workspace-scoped transaction (AIV-P2-077): the workspace logo, checked
 * before a save and served by /api/branding/logo. Null when this environment has no storage account.
 */
export function getCleanFileReader() {
  const blobs = blobStore();
  if (!blobs) return null;
  logoReader ??= createCleanFileReader(blobs);
  return logoReader;
}

// One CV at a time in a process: each may take the thread's 256 MB, and the replica has 1 GB for everyone.
const oneAtATime = limiter(1);
/** An honest CV reads well inside this; a hostile one holds the line no longer. */
const CV_TEXT_MS = 5_000;

/**
 * A clean CV's whole text, in a thread with time and memory limits (AIV-P1-782: is this someone already on record). Null
 * when it cannot be read. The caller has checked that the member may use the file. Never logged.
 */
export async function readCvText(ctx: WorkspaceContext, fileId: string): Promise<string | null> {
  try {
    const file = await getCleanFileReader()?.(ctx.tx, ctx.workspaceId, fileId);
    if (!file || typeof file === 'string' || file.purpose !== 'cv') return null;
    return await oneAtATime(() => readWholeText(new Uint8Array(file.data), CV_TEXT_MS));
  } catch (error) {
    log.warn({ area: 'files', fileId, 'error.type': error instanceof Error ? error.name : 'unknown' }, 'cv not read');
    return null;
  }
}

let cvLinkFetcher: ReturnType<typeof createCvLinkFetcher> | undefined;

/**
 * Fetches a CV from a URL behind the files module's SSRF guard (`CV_FETCH_LIMITS`) and stores it in quarantine as a
 * pending `cv` uploaded by the given user (AIV-P1-232: CVs attached in ChatGPT). Null when this environment has no
 * storage account.
 */
export function getCvLinkFetcher() {
  const blobs = blobStore();
  if (!blobs) return null;
  cvLinkFetcher ??= createCvLinkFetcher({
    db: getDb(),
    blobs,
    malwareScanning: env().MALWARE_SCANNING === 'on',
  });
  return cvLinkFetcher;
}
