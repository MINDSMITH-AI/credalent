import { createHash } from 'node:crypto';
import type { NewEntry } from '@credalent/audit';
import type { Tx } from '@credalent/db/client';
import { JOBS_IN_REACH, type Action, type JobResource, type WorkspaceContext } from '@credalent/workspaces';
import {
  blobName,
  checkUpload,
  cvExtension,
  FileError,
  finalContainer,
  QUARANTINE,
  READ_LINK_TTL_MS,
  UPLOAD_TTL_MS,
  type FileStatus,
  type Owner,
  type Purpose,
  type UploadRequest,
} from '../domain/files.ts';

export type FileRecord = {
  id: string;
  workspaceId: string | null;
  candidateAccountId: string | null;
  purpose: Purpose;
  contentType: string;
  /** As uploaded (AIV-P1-165); it can name the candidate, so it is shown on screen only, never logged. */
  fileName?: string | null;
  sizeBytes: number;
  sha256: string | null;
  status: FileStatus;
  blobPath: string;
  uploadedBy: string;
  createdAt: Date;
};

/** The store over one owner-scoped transaction. `find` filters by owner (the first layer; RLS is the second). */
export type FileStore = {
  insert(file: FileRecord): Promise<void>;
  /** How many files `uploadedBy` has uploaded for the owner, whatever their status. */
  countUploads(owner: Owner, uploadedBy: string): Promise<number>;
  /** Every file `uploadedBy` uploaded for the owner, locked to the transaction's end (AIV-P1-042). */
  uploadsOf(owner: Owner, uploadedBy: string): Promise<FileRecord[]>;
  /** Deletes the owner's file records with these ids. */
  remove(owner: Owner, ids: string[]): Promise<void>;
  clearName(owner: Owner, id: string): Promise<void>;
  /** Of `uploaders`, how many files each had refused by the scan (infected or rejected); none are left out as 0. */
  refusedCounts(owner: Owner, uploaders: string[]): Promise<Map<string, number>>;
  /** The owner's files' names, by id; a file with no stored name is left out. */
  names(owner: Owner, ids: string[]): Promise<Map<string, string>>;
  /** `forUpdate` locks the row to the transaction's end, so two scan results for one file settle it once. */
  find(owner: Owner, id: string, forUpdate?: boolean): Promise<FileRecord | null>;
  /** Filters by owner too, so a file id from elsewhere changes nothing. */
  settle(
    owner: Owner,
    id: string,
    change: Pick<FileRecord, 'status'> & Partial<Pick<FileRecord, 'sha256' | 'blobPath'>>,
  ): Promise<void>;
};

/** Blob storage. Paths are `<container>/<blob name>`. */
export type BlobStore = {
  /**
   * A URL that may create the one blob at `path` until `expiresOn`, and nothing else: no read, no other blob, and no
   * overwrite once it exists, so the bytes Defender scanned are the bytes that are settled.
   */
  uploadUrl(path: string, expiresOn: Date): Promise<string>;
  /**
   * A URL that may read the one blob at `path` until `expiresOn`, and nothing else; the answer is an attachment of
   * `contentType`, so the browser saves it and never renders it, under `downloadName` when given (never the uploaded name).
   */
  readUrl(path: string, expiresOn: Date, contentType: string, downloadName?: string): Promise<string>;
  /**
   * The blob's size and stored content type, and its bytes when it is no bigger than `maxBytes` (null data otherwise,
   * so an oversized upload is never loaded into memory); null when there is no such blob.
   */
  read(
    path: string,
    maxBytes: number,
  ): Promise<{ size: number; contentType: string | undefined; data: Buffer | null } | null>;
  write(path: string, data: Buffer, contentType: string): Promise<void>;
  /** Deletes the blob if it exists. */
  delete(path: string): Promise<void>;
};

export type Ports = {
  storeFor(tx: Tx): FileStore;
  blobs: BlobStore;
  /** Runs `work` in the owner's row-level security scope (a workspace, or a candidate account). */
  inScope<T>(owner: Owner, work: (tx: Tx) => Promise<T>): Promise<T>;
  /** Writes FileClean.v1 or FileRejected.v1 to the outbox in `tx`; only a workspace's file has a workspace to send to. */
  publishSettled(
    tx: Tx,
    file: FileRecord & { workspaceId: string },
    status: Exclude<FileStatus, 'pending'>,
  ): Promise<void>;
  authorize(ctx: WorkspaceContext, action: Action, resource?: JobResource): Promise<void>;
  /** The workspaces contract's `jobsInReach`: the jobs a recruiter in a group sees; null for anyone else. */
  jobsInReach?(ctx: WorkspaceContext): Promise<JobResource[] | null>;
  /**
   * For a recruiter in a group (ADR-029 point 11): which of these files, and which of these uploaders (evidence
   * requests), belong to a person on a job they see. A file carries no owner link here, so the app wires it from the
   * modules that hold one; without it such a recruiter reaches none: fails closed.
   */
  inReach?: Record<
    'files' | 'uploaders',
    (ctx: WorkspaceContext, ids: readonly string[]) => Promise<ReadonlySet<string>>
  >;
  /** Appends an audit entry in `ctx.tx`; the last statement before commit (AGENTS.md 3.6). */
  audit(ctx: WorkspaceContext, entry: NewEntry): Promise<void>;
  /** True wherever the environment requires Defender's scan (the pilot and production); never configurable per call. */
  malwareScanning: boolean;
  newId(): string;
  now(): Date;
};

/** Who uploads: the workspace's scoped transaction and the uploader's opaque id. A `WorkspaceContext` is one. */
export type Uploader = Pick<WorkspaceContext, 'tx' | 'workspaceId' | 'userId'>;

export type UploadTicket = { fileId: string; uploadUrl: string; expiresAt: Date };
export type ReadLink = { url: string; expiresAt: Date };
export type ScanVerdict = 'clean' | 'infected';

const sha256 = (data: Buffer) => createHash('sha256').update(data).digest('hex');

export function filesUseCases(p: Ports) {
  /**
   * Moves a pending file out of quarantine. Clean, and the blob's size and stored content type match the request: copied to its
   * final container, hashed, `clean`. Infected, or not what was asked for: deleted, `infected` or `rejected`. Settling
   * an already settled file changes nothing, so a redelivered scan result is harmless.
   */
  async function settle(tx: Tx, owner: Owner, file: FileRecord, verdict: ScanVerdict): Promise<FileStatus> {
    if (file.status !== 'pending') return file.status;
    const store = p.storeFor(tx);
    const quarantine = file.blobPath;
    const final = `${finalContainer(file.purpose)}/${quarantine.slice(QUARANTINE.length + 1)}`;
    const publish = (status: Exclude<FileStatus, 'pending'>) =>
      file.workspaceId ? p.publishSettled(tx, { ...file, workspaceId: file.workspaceId }, status) : undefined;
    if (verdict === 'clean') {
      // The final copy too: a retry after a failed commit finds quarantine already emptied.
      const blob = (await p.blobs.read(quarantine, file.sizeBytes)) ?? (await p.blobs.read(final, file.sizeBytes));
      // shortcut: the content type checked is the one the browser stored with the blob, not a sniff of its bytes (an .exe sent as
      // application/pdf passes); download headers (attachment, nosniff, sandbox) limit the harm. CV parsing checks a CV's
      // magic bytes (AIV-P1-025); sniff here too when other purposes are read by the server.
      if (blob?.data && blob.size === file.sizeBytes && blob.contentType === file.contentType) {
        await p.blobs.write(final, blob.data, file.contentType);
        await store.settle(owner, file.id, { status: 'clean', sha256: sha256(blob.data), blobPath: final });
        await publish('clean');
        await p.blobs.delete(quarantine);
        return 'clean';
      }
    }
    // Deleted before the row changes, so a failed commit is retried with the blob already gone, never left behind.
    // shortcut: settling is recorded on the files.file row, not in the audit log, which needs a member's context the
    // worker does not have; audit it when the audit module takes a system actor (AIV-P5-E03, #34)
    await p.blobs.delete(quarantine);
    const status = verdict === 'infected' ? 'infected' : 'rejected';
    await store.settle(owner, file.id, { status });
    await publish(status);
    return status;
  }

  /**
   * The uploads of one uploader, unauthorised here: a member's (the calls below, after `file.upload`), or a non-member
   * the caller has already authorised, such as an evidence request whose portal link was used (AIV-P1-041), whose id
   * is then `userId`. Each runs in the uploader's workspace-scoped `tx` and sees only that uploader's own files.
   */
  const uploader = {
    async requestUpload(u: Uploader, input: UploadRequest): Promise<UploadTicket> {
      const refused = checkUpload(input);
      if (refused) throw new FileError(refused);
      const id = p.newId();
      const createdAt = p.now();
      const blobPath = `${QUARANTINE}/${blobName({ workspaceId: u.workspaceId }, id)}`;
      await p.storeFor(u.tx).insert({
        id,
        workspaceId: u.workspaceId,
        candidateAccountId: null,
        purpose: input.purpose,
        contentType: input.contentType,
        fileName: input.fileName,
        sizeBytes: input.size,
        sha256: null,
        status: 'pending',
        blobPath,
        uploadedBy: u.userId,
        createdAt,
      });
      const expiresAt = new Date(createdAt.getTime() + UPLOAD_TTL_MS);
      return { fileId: id, uploadUrl: await p.blobs.uploadUrl(blobPath, expiresAt), expiresAt };
    },

    countUploads: (u: Uploader) => p.storeFor(u.tx).countUploads({ workspaceId: u.workspaceId }, u.userId),

    /**
     * Deletes every file of the uploader, its blob first and then its record (AIV-P1-042, a candidate's deletion request
     * through the portal), and returns how many there were. A blob deleted before a failed commit is not restored; the
     * request is then refused and can be made again, which deletes the rest.
     */
    async deleteUploads(u: Uploader): Promise<number> {
      const owner = { workspaceId: u.workspaceId };
      const files = await p.storeFor(u.tx).uploadsOf(owner, u.userId);
      for (const file of files) await p.blobs.delete(file.blobPath);
      await p.storeFor(u.tx).remove(
        owner,
        files.map((f) => f.id),
      );
      return files.length;
    },

    async getStatus(u: Uploader, fileId: string): Promise<FileStatus | null> {
      const file = await p.storeFor(u.tx).find({ workspaceId: u.workspaceId }, fileId);
      return file?.uploadedBy === u.userId ? file.status : null;
    },

    async findCleanUpload(u: Uploader, fileId: string): Promise<{ purpose: Purpose; sha256: string } | null> {
      // Locked, so a discard of the same upload waits for this save to commit and then sees it attached.
      const file = await p.storeFor(u.tx).find({ workspaceId: u.workspaceId }, fileId, true);
      // SAFETY: only a clean file is offered for linking; a clean file always has its hash (settle sets both).
      if (file?.uploadedBy !== u.userId || file.status !== 'clean' || !file.sha256) return null;
      return { purpose: file.purpose, sha256: file.sha256 };
    },

    // shortcut: malware scanning off in dev (synthetic data, owner decision 20 Nov 2026); the pilot sets
    // MALWARE_SCANNING=on, and this path then refuses before reading anything.
    async markCleanWithoutScan(u: Uploader, fileId: string): Promise<FileStatus> {
      if (p.malwareScanning) throw new FileError('scanning_required');
      const file = await p.storeFor(u.tx).find({ workspaceId: u.workspaceId }, fileId, true);
      if (file?.uploadedBy !== u.userId) throw new FileError('not_found');
      return settle(u.tx, { workspaceId: u.workspaceId }, file, 'clean');
    },
  };

  /**
   * `file.upload`, for the caller's own uploads. A recruiter in a group names the job the upload is for, one they work
   * on (ADR-029 point 11): with no job, or one outside their reach, they are refused.
   */
  const uploading = async (ctx: WorkspaceContext, jobId?: string) => {
    const job =
      ctx.reach && jobId ? (await p.jobsInReach?.(ctx))?.find((j) => j.jobId === jobId.toLowerCase()) : undefined;
    await p.authorize(ctx, 'file.upload', job);
  };

  /**
   * Authorises a read of files or uploaders as `action`, and gives null: all of them. For a recruiter in a group it
   * is the read of the files they may open (`file.download`, narrowed), and gives those of `ids` they reach.
   */
  const narrowed = async (ctx: WorkspaceContext, action: Action, kind: 'files' | 'uploaders', ids: string[]) => {
    if (!ctx.reach) {
      await p.authorize(ctx, action);
      return null;
    }
    await p.authorize(ctx, 'file.download', JOBS_IN_REACH);
    const lower = ids.map((id) => id.toLowerCase());
    return (await p.inReach?.[kind](ctx, lower)) ?? new Set<string>();
  };

  return {
    uploader,
    async requestUpload(ctx: WorkspaceContext, input: UploadRequest, jobId?: string): Promise<UploadTicket> {
      // A workspace logo is for an admin only: only an admin saves the branding it is for (AIV-P2-077).
      if (input.purpose === 'workspace_logo') await p.authorize(ctx, 'workspace.settings');
      await uploading(ctx, jobId);
      return uploader.requestUpload(ctx, input);
    },
    async getStatus(ctx: WorkspaceContext, fileId: string, jobId?: string) {
      await uploading(ctx, jobId);
      return uploader.getStatus(ctx, fileId);
    },
    async findCleanUpload(ctx: WorkspaceContext, fileId: string, jobId?: string) {
      await uploading(ctx, jobId);
      return uploader.findCleanUpload(ctx, fileId);
    },
    async markCleanWithoutScan(ctx: WorkspaceContext, fileId: string, jobId?: string) {
      await uploading(ctx, jobId);
      return uploader.markCleanWithoutScan(ctx, fileId);
    },

    /**
     * How many uploads of each uploader the malware scan refused (AIV-P1-042: an evidence request's portal uploads, by
     * the request's id), for "1 file was rejected by the malware scan". `file.upload`: admins and recruiters.
     */
    async refusedUploadCounts(ctx: WorkspaceContext, uploaders: string[]): Promise<Map<string, number>> {
      const seen = await narrowed(ctx, 'file.upload', 'uploaders', uploaders);
      return p.storeFor(ctx.tx).refusedCounts(
        { workspaceId: ctx.workspaceId },
        // SAFETY: a recruiter in a group counts only for the requests on jobs they see (ADR-029 point 11).
        seen ? uploaders.filter((id) => seen.has(id.toLowerCase())) : uploaders,
      );
    },

    async discardUploads(
      ctx: WorkspaceContext,
      fileIds: string[],
      attached: (ids: string[]) => Promise<ReadonlySet<string>>,
      jobId?: string,
    ): Promise<number> {
      await uploading(ctx, jobId);
      const owner = { workspaceId: ctx.workspaceId };
      const store = p.storeFor(ctx.tx);
      const own = [];
      for (const id of [...new Set(fileIds)].toSorted()) {
        const file = await store.find(owner, id, true);
        // SAFETY: only the caller's own unrefused `cv` uploads; a refused file keeps its record (refusedUploadCounts).
        if (file?.uploadedBy !== ctx.userId || file.purpose !== 'cv') continue;
        if (file.status === 'pending' || file.status === 'clean') own.push(file);
        // A refused one keeps its record, without its name: that can name a person (AIV-P2-168).
        // SAFETY: mutation check: dropped this line -> channel-arrivals.test.ts "refused file is dismissed" failed
        else await store.clearName(owner, file.id);
      }
      // Asked after the rows are locked, so a save that held one has committed and is seen.
      const kept = await attached(own.map((f) => f.id));
      // SAFETY: a file on an application is never deleted.
      const unused = own.filter((f) => !kept.has(f.id));
      // shortcut: blob first, so a failed commit never leaves a blob with no row, but it can leave a row whose blob is
      // gone: the dialog does not retry (the web action logs the ids); sweep such rows if the log shows them.
      for (const file of unused) await p.blobs.delete(file.blobPath);
      await store.remove(
        owner,
        unused.map((f) => f.id),
      );
      for (const file of unused)
        await p.audit(ctx, { action: 'file.discarded', subject: { type: 'file', id: file.id } });
      return unused.length;
    },

    /**
     * A file the server already holds the bytes of (a job description saved with its job, AIV-P1-670), stored as an upload
     * would be: a pending file in quarantine, then Defender's scan, or settled at once where scanning is off (dev only).
     * The row is written in `ctx.tx`, so it commits or rolls back with the caller's own writes. `file.upload`, or
     * `job.create` for a job's description.
     * shortcut: the blob is written before the caller's transaction commits, so with scanning on a very quick scan result could
     * miss the uncommitted row and leave the file pending (`storeFetchedCv` commits first); write the blob after the commit
     * when the pilot's scan timing shows it. A rollback after the blob is written leaves a blob with no row, as `discardUploads` does; sweep
     * quarantine and the final container for blobs with no row if storage shows it matters.
     */
    async storeUpload(
      ctx: WorkspaceContext,
      input: Omit<UploadRequest, 'size'> & { data: Buffer },
      jobId?: string,
    ): Promise<string> {
      // A job's description is the job's, not a candidate's: `job.create`, which the same roles hold, so a recruiter in
      // a group, who uploads no candidate file without a job (ADR-029 point 11), can still add a job from a file.
      if (input.purpose === 'job_description') await p.authorize(ctx, 'job.create');
      else await uploading(ctx, jobId);
      const { data, ...request } = input;
      const refused = checkUpload({ ...request, size: data.length });
      if (refused) throw new FileError(refused);
      const owner = { workspaceId: ctx.workspaceId };
      const id = p.newId();
      const blobPath = `${QUARANTINE}/${blobName(owner, id)}`;
      const file: FileRecord = {
        id,
        workspaceId: ctx.workspaceId,
        candidateAccountId: null,
        purpose: request.purpose,
        contentType: request.contentType,
        fileName: request.fileName,
        sizeBytes: data.length,
        sha256: null,
        status: 'pending',
        blobPath,
        uploadedBy: ctx.userId,
        createdAt: p.now(),
      };
      await p.storeFor(ctx.tx).insert(file);
      await p.blobs.write(blobPath, data, request.contentType);
      // shortcut: malware scanning off in dev (synthetic data, owner decision 20 Nov 2026); the pilot sets MALWARE_SCANNING=on.
      if (!p.malwareScanning) await settle(ctx.tx, owner, file, 'clean');
      return id;
    },

    async fileNames(ctx: WorkspaceContext, fileIds: string[]): Promise<Map<string, string>> {
      const seen = await narrowed(ctx, 'file.upload', 'files', fileIds);
      return p.storeFor(ctx.tx).names(
        { workspaceId: ctx.workspaceId },
        // SAFETY: a name can name a person: a recruiter in a group reads it only of a file they may open (ADR-029 point 11).
        seen ? fileIds.filter((id) => seen.has(id.toLowerCase())) : fileIds,
      );
    },

    async issueReadLink(ctx: WorkspaceContext, fileId: string): Promise<ReadLink | null> {
      // SAFETY: raw candidate files are for admins and recruiters; a hiring owner or interviewer is refused (AGENTS.md 1.9).
      const seen = await narrowed(ctx, 'file.download', 'files', [fileId]);
      const file = await p.storeFor(ctx.tx).find({ workspaceId: ctx.workspaceId }, fileId);
      // SAFETY: only a clean file leaves storage; pending, infected and rejected files read as not found.
      if (file?.status !== 'clean') return null;
      // SAFETY: for a recruiter in a group, a file of nobody on a job they see reads as a missing one (ADR-029 point 11).
      if (seen && !seen.has(file.id.toLowerCase())) return null;
      const expiresAt = new Date(p.now().getTime() + READ_LINK_TTL_MS);
      // A CV is saved as `cv.pdf`, `cv.docx` or a photo's `cv.jpg`: its uploaded name can name the candidate (AIV-P1-707).
      const isCv = file.purpose === 'cv';
      const url = await p.blobs.readUrl(
        file.blobPath,
        expiresAt,
        file.contentType,
        isCv ? `cv.${cvExtension(file.contentType)}` : undefined,
      );
      // SAFETY: no link leaves without its audit entry: a failed write rolls back and the link is never returned.
      await p.audit(ctx, {
        action: 'file.link_issued',
        subject: { type: 'file', id: file.id },
        ...(isCv && { note: 'cv.download' }),
      });
      return { url, expiresAt };
    },

    // SAFETY: mutation check: removed `await p.authorize(ctx, 'file.download')` from downloadStates -> the interviewer integration test failed
    // shortcut: one lookup per id; a candidate has a handful of CVs. Batch the read if a list ever asks for many.
    async downloadStates(ctx: WorkspaceContext, fileIds: string[]): Promise<Map<string, FileStatus>> {
      const seen = await narrowed(ctx, 'file.download', 'files', fileIds);
      const states = new Map<string, FileStatus>();
      // A recruiter in a group reads the state only of a file they may open (ADR-029 point 11).
      for (const id of seen ? fileIds.filter((f) => seen.has(f.toLowerCase())) : fileIds) {
        const file = await p.storeFor(ctx.tx).find({ workspaceId: ctx.workspaceId }, id);
        if (file) states.set(id, file.status);
      }
      return states;
    },

    /** Applies one Defender scan result to the file its blob URL names; a URL naming no file is ignored. */
    async applyScanResult(target: { owner: Owner; fileId: string }, verdict: ScanVerdict): Promise<FileStatus | null> {
      return p.inScope(target.owner, async (tx) => {
        const file = await p.storeFor(tx).find(target.owner, target.fileId, true);
        return file ? settle(tx, target.owner, file, verdict) : null;
      });
    },

    /**
     * A CV the worker fetched from an imported sheet's link (AIV-P1-103), stored as an upload by `uploadedBy` would be:
     * a pending `cv` file in quarantine, then Defender's scan, or settled at once where scanning is off (dev only).
     * Null, storing nothing, when it is outside the CV limits. The row commits before the blob is written, so a scan
     * result never arrives for a file it cannot find.
     */
    async storeFetchedCv(
      workspaceId: string,
      uploadedBy: string,
      data: Buffer,
      contentType: string,
    ): Promise<string | null> {
      if (checkUpload({ purpose: 'cv', fileName: `cv.${cvExtension(contentType)}`, contentType, size: data.length }))
        return null;
      const owner = { workspaceId };
      const id = p.newId();
      const blobPath = `${QUARANTINE}/${blobName(owner, id)}`;
      const file: FileRecord = {
        id,
        workspaceId,
        candidateAccountId: null,
        purpose: 'cv',
        contentType,
        sizeBytes: data.length,
        sha256: null,
        status: 'pending',
        blobPath,
        uploadedBy,
        createdAt: p.now(),
      };
      await p.inScope(owner, (tx) => p.storeFor(tx).insert(file));
      await p.blobs.write(blobPath, data, contentType);
      // shortcut: malware scanning off in dev (synthetic data, owner decision 20 Nov 2026); the pilot sets MALWARE_SCANNING=on.
      if (!p.malwareScanning) await p.inScope(owner, (tx) => settle(tx, owner, file, 'clean'));
      return id;
    },
  };
}

/**
 * A clean workspace file's purpose, content type and bytes, read as the system in a workspace-scoped transaction (CV
 * parsing, AIV-P1-025). `pending` while it waits for its scan; `rejected` when it will never be clean (infected,
 * rejected, missing, or its blob gone), so a reader can stop waiting.
 */
export async function readCleanFile(
  p: Pick<Ports, 'storeFor'> & { blobs: Pick<BlobStore, 'read'> },
  tx: Tx,
  workspaceId: string,
  fileId: string,
): Promise<{ purpose: Purpose; contentType: string; data: Buffer } | 'pending' | 'rejected'> {
  return readCleanBlob(p.blobs, await findCleanFile(p, tx, workspaceId, fileId));
}

/** The database half of `readCleanFile`: the clean file's row, or why it cannot be read. */
export async function findCleanFile(
  p: Pick<Ports, 'storeFor'>,
  tx: Tx,
  workspaceId: string,
  fileId: string,
): Promise<FileRecord | 'pending' | 'rejected'> {
  const file = await p.storeFor(tx).find({ workspaceId }, fileId);
  if (file?.status === 'pending') return 'pending';
  // SAFETY: only a clean file is read; a file in quarantine is never parsed.
  if (file?.status !== 'clean') return 'rejected';
  return file;
}

/** The Blob half of `readCleanFile`, which needs no transaction (AIV-P1-422). */
export async function readCleanBlob(
  blobs: Pick<BlobStore, 'read'>,
  file: FileRecord | 'pending' | 'rejected',
): Promise<{ purpose: Purpose; contentType: string; data: Buffer } | 'pending' | 'rejected'> {
  if (typeof file === 'string') return file;
  const blob = await blobs.read(file.blobPath, file.sizeBytes);
  if (!blob?.data) return 'rejected';
  return { purpose: file.purpose, contentType: file.contentType, data: blob.data };
}
