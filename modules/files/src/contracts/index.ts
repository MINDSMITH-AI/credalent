// The only public surface of @credalent/files (ADR-002). Pure values only here: the web app's browser code reads the
// limits from this entry too.
import type { EventDefinition } from '@credalent/db/outbox';
import type { WorkspaceContext } from '@credalent/workspaces';
import { z } from 'zod';
import type { ReadLink, UploadTicket } from '../application/files.ts';
import type { FileStatus, Purpose, UploadRequest } from '../domain/files.ts';

export { checkUpload, contentTypeFor, FileError, PURPOSES, UPLOAD_LIMITS } from '../domain/files.ts';
export type { FileErrorCode, FileStatus, LimitMessage, Purpose, UploadRequest } from '../domain/files.ts';
export type { ReadLink, UploadTicket } from '../application/files.ts';

/** The ticket's "file.clean": a workspace's upload passed the scan and sits in its final container. Opaque ids only. */
export const FileCleanV1 = {
  type: 'FileClean.v1',
  payload: z.strictObject({ fileId: z.uuid() }),
} satisfies EventDefinition<{ fileId: string }>;

/** The ticket's "file.rejected": the upload was deleted, as infected or as not what was asked for. */
export const FileRejectedV1 = {
  type: 'FileRejected.v1',
  payload: z.strictObject({ fileId: z.uuid(), reason: z.enum(['infected', 'rejected']) }),
} satisfies EventDefinition<{ fileId: string; reason: 'infected' | 'rejected' }>;

/**
 * Every call takes the request context from `WorkspacesContract.withWorkspace`, so the workspace never comes from
 * client input (ADR-005). Uploading and reading one's own upload status is `file.upload` (admins and recruiters);
 * opening a file (`issueReadLink`) is `file.download`, for admins and recruiters only: hiring owners and interviewers see summaries and
 * sources, not raw candidate files (AGENTS.md 1.9).
 * A recruiter in a group (ADR-029 point 11) passes `jobId` with every call on their own uploads, a job they work on
 * (refused without it), and opens, names and counts only the files of people on the jobs they see: any other file
 * reads as a missing one.
 */
export interface FilesContract {
  /**
   * Checks the purpose's limits (`FileError('limits.cv' | 'limits.evidence')`, the uploader's message), records a
   * pending file and returns a SAS URL that may create that one blob in uploads-quarantine, once and never overwrite it, for 10 minutes.
   * A `workspace_logo` is for admins only (`workspace.settings`, AIV-P2-077): anyone else gets `ForbiddenError`.
   */
  requestUpload(ctx: WorkspaceContext, input: UploadRequest, jobId?: string): Promise<UploadTicket>;
  /**
   * Deletes, blob and record, those of `fileIds` that are the caller's own `cv` uploads, pending or clean, and that
   * `attached` does not name (AIV-P1-530: Add CVs closed without saving). Anything else is left alone. `attached` is
   * asked in the same transaction, after the rows are locked. Audited per file (`file.discarded`), last. `file.upload`.
   */
  discardUploads(
    ctx: WorkspaceContext,
    fileIds: string[],
    attached: (ids: string[]) => Promise<ReadonlySet<string>>,
    jobId?: string,
  ): Promise<number>;
  /**
   * A file whose bytes the server holds (the job description saved with a new job, AIV-P1-670): checks the purpose's limits
   * (`FileError('limits.*')`), records a pending file in `ctx.tx` and writes the blob to quarantine, where the scan settles it
   * (at once, without one, in dev). Returns the file's id, for the caller to link. `file.upload`: admins and recruiters.
   */
  storeUpload(
    ctx: WorkspaceContext,
    input: Omit<UploadRequest, 'size'> & { data: Buffer },
    jobId?: string,
  ): Promise<string>;
  /**
   * The workspace's files' names as uploaded, by id (AIV-P1-165): shown on screen in place of a candidate's name until
   * one is read from the CV, never logged or put in a URL (AGENTS.md 1.2). `file.upload`: admins and recruiters. A file
   * uploaded before the name was kept, or another workspace's, is left out.
   */
  fileNames(ctx: WorkspaceContext, fileIds: string[]): Promise<Map<string, string>>;
  /**
   * How many uploads of each uploader the malware scan refused, infected or not what was asked for (AIV-P1-042: an
   * evidence request's portal uploads, by the request's id); an uploader with none is left out. `file.upload`: admins
   * and recruiters.
   */
  refusedUploadCounts(ctx: WorkspaceContext, uploaders: string[]): Promise<Map<string, number>>;
  /** The caller's own upload's status; null when it is not theirs or not in the workspace. */
  getStatus(ctx: WorkspaceContext, fileId: string, jobId?: string): Promise<FileStatus | null>;
  /**
   * The caller's own upload's purpose and hash once it is clean, for the caller to link it to a record (AIV-P1-019);
   * null when it is pending, infected, rejected, not theirs or not in the workspace. `file.upload`.
   */
  findCleanUpload(
    ctx: WorkspaceContext,
    fileId: string,
    jobId?: string,
  ): Promise<{ purpose: Purpose; sha256: string } | null>;
  /**
   * Dev only: once the browser reports the upload done, re-checks the blob's size and stored content type and settles it clean
   * (or rejected) without a scan. Throws `FileError('scanning_required')` wherever malware scanning is on.
   */
  markCleanWithoutScan(ctx: WorkspaceContext, fileId: string, jobId?: string): Promise<FileStatus>;
  /**
   * A link that reads one clean file of the context's workspace for 5 minutes, as an attachment (AIV-P1-045): the way
   * a recruiter opens a candidate's uploaded evidence. `file.download`: admins and recruiters; a hiring owner or
   * interviewer gets `ForbiddenError` (AGENTS.md 1.9). Audited (`file.link_issued`: actor, time, the file id) as the
   * last statement. Null, with nothing audited, for another workspace's file, a missing one, or one not clean.
   */
  issueReadLink(ctx: WorkspaceContext, fileId: string): Promise<ReadLink | null>;
  /**
   * The scan status of each of these files of the workspace, for a "Download" action to be offered or not (AIV-P1-707);
   * a missing file is left out. `file.download`: admins and recruiters. Writes nothing.
   */
  downloadStates(ctx: WorkspaceContext, fileIds: string[]): Promise<Map<string, FileStatus>>;
  /**
   * The worker's handler for one Defender for Storage scan result (an Event Grid event): "No threats found" settles the
   * file clean, "Malicious" infected; a result for a blob outside quarantine is ignored. Throws `ZodError` on a body
   * that is not a scan result (dead-letter it), and any other error to be retried.
   */
  handleScanResult(body: unknown): Promise<void>;
}
