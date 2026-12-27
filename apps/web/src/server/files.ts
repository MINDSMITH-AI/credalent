import 'server-only';
import { createAudit } from '@credalent/audit/composition';
import type { FilesContract } from '@credalent/files';
import { createBlobStore, createCleanFileReader, createCvLinkFetcher, createFiles } from '@credalent/files/composition';
import { createFilesInReach } from '@credalent/evidence/composition';
import { createPeopleInReach, readFilesOnJobsAsSystem } from '@credalent/intake/composition';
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
