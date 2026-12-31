import type { WholeText } from '@credalent/documents';
import type { FilesContract } from '@credalent/files';
import type { CvCheck as Known, IntakeContract, Source } from '@credalent/intake';
import type { WorkspaceContext } from '@credalent/workspaces';
import {
  RIGHT_TO_PROCESS_KEY,
  soleEmails,
  type AddApplicantsInput,
  type AddApplicantsResult,
  type CheckCvsInput,
  type CheckCvsResult,
} from './addApplicants.ts';
import { emailsIn } from '@credalent/evidence';
import { isOwner, textOf } from './knownByEmail.ts';

// Over injected ports, with no I/O of its own, so it sits in domain/ for other features to reuse (the MCP tool
// add_cvs_from_chat, AIV-P1-232). Never a 'use server' file: it trusts its ports.

export type LinkPorts = {
  files: Pick<FilesContract, 'findCleanUpload'>;
  intake: Pick<IntakeContract, 'receiveBatch' | 'checkBatch' | 'checkCvEmails'>;
  /**
   * The clean CVs' whole text by file id, null for one that cannot be read (AIV-P1-782), read before the transaction
   * this runs in: a slow file never holds a connection. Left out by a caller that shows nobody whose CV it is before
   * adding (the MCP tool add_cvs_from_chat): its CVs are known by their file only.
   */
  texts?: ReadonlyMap<string, WholeText | null>;
};

type CleanCv = { fileId: string; sha256: string };

/** Per CV, its addresses (null: unreadable) and the one person on record it is, by knownByEmail.ts among `cvs`. */
async function knownByEmail(
  { intake, texts }: LinkPorts,
  ctx: WorkspaceContext,
  jobId: string,
  cvs: readonly CleanCv[],
): Promise<Map<string, { emails: string[] | null; person: Known | null }>> {
  const read = cvs.map((cv) => {
    const text = texts?.get(cv.fileId) ?? null;
    return { ...cv, text, emails: text ? emailsIn(textOf(text)) : [] };
  });
  const sole = soleEmails(read);
  const people = sole.size
    ? await intake.checkCvEmails(ctx, { jobId, emails: [...new Set(sole.values())] })
    : new Map();
  return new Map(
    read.map((cv) => {
      const { text, emails } = cv;
      const email = sole.get(cv) ?? '';
      // Two records that both fit are for a person to merge first: neither is picked.
      const [person, another] = (people.get(email) ?? []).filter(
        (p: Known) => text !== null && p.displayName !== null && isOwner(text, email, p.displayName),
      );
      return [cv.fileId, { emails: text === null ? null : emails, person: (!another && person) || null }];
    }),
  );
}

/** Each file's hash, re-read from the files module, or null when any one is not a clean CV. */
async function readCleanCvs(files: LinkPorts['files'], ctx: WorkspaceContext, fileIds: string[], jobId: string) {
  const hashes = new Map<string, string>();
  // Each read locks its row: in sorted order, as `discardUploads` locks them, so the two cannot deadlock.
  for (const fileId of fileIds.toSorted()) {
    // SAFETY: the browser's word that a file is clean is never trusted; the files module's own record decides.
    // The job, which a recruiter in a group's own upload is read with (ADR-029 point 11).
    const clean = await files.findCleanUpload(ctx, fileId, jobId);
    if (clean?.purpose !== 'cv') return null;
    hashes.set(fileId, clean.sha256);
  }
  // In the caller's order: its results are matched to the files by position. Every id was read above.
  return fileIds.map((fileId) => ({ fileId, sha256: hashes.get(fileId) as string }));
}

/**
 * The check before adding (AIV-P1-102): per clean CV, who it already belongs to and where they are. Nothing is added
 * or stored. A file that is not a clean CV checks nothing.
 */
export async function checkCleanCvs(
  ports: LinkPorts,
  ctx: WorkspaceContext,
  input: CheckCvsInput,
): Promise<CheckCvsResult> {
  const { files, intake } = ports;
  const cvs = await readCleanCvs(files, ctx, input.fileIds, input.jobId);
  if (!cvs) return { ok: false, error: 'notAccepted' };
  const read = await knownByEmail(ports, ctx, input.jobId, cvs);
  const checks = await intake.checkBatch(ctx, { jobId: input.jobId, cvHashes: cvs.map((cv) => cv.sha256) });
  return {
    ok: true,
    checks: cvs.map(({ fileId, sha256 }, i) => {
      const byFile = checks[i];
      if (!byFile) throw new Error('the check answered fewer CVs than it was asked');
      // The same file comes first: the address is asked only when nobody holds the file.
      const found = read.get(fileId);
      const byEmail = byFile.personId === null && !!found?.person;
      const { personId, displayName, ...places } = (byEmail && found.person) || byFile;
      return {
        fileId,
        sha256,
        emails: found?.emails ?? [],
        byEmail,
        key: personId ?? sha256,
        known: personId !== null,
        name: displayName,
        ...places,
      };
    }),
  };
}

/**
 * One application per clean CV the caller uploaded, from `input.source`. A person with only a CV is known by its hash
 * until parsing (AIV-P1-025) reads their name, so the same CV again adds a source to their application. Every file is
 * re-read first, and one that is not a clean CV links nothing. Intake throws `IntakeError('job_not_found')` for a job
 * outside the workspace, and `batch_already_added` when this save's key was confirmed already (AIV-P1-102).
 *
 * `matched` are the CVs the check showed as someone already on record by their address (AIV-P1-782). Each is read again
 * and must still be that person's: the one address, on no other matched CV, on their record, and their name. That no
 * other CV of the upload holds the address rests on the check, which compared every CV it could read; a request that hides one gains
 * nothing, as the same member could add this CV alone. One that no longer fits is filed as someone new.
 */
// shortcut: each matched CV is read again before the save, one at a time (about half a second): a save of 200 new CVs of
// people already known takes minutes; move the re-read to the worker if a pilot does that.
export async function linkCleanCvs(
  ports: LinkPorts,
  ctx: WorkspaceContext,
  input: Omit<AddApplicantsInput, 'source'> & { source: Source },
  person: { displayName: string; synthetic: boolean },
): Promise<AddApplicantsResult> {
  const { files, intake } = ports;
  const cvs = await readCleanCvs(files, ctx, input.fileIds, input.jobId);
  if (!cvs) return { ok: false, error: 'notAccepted' };
  const shown = new Map(input.matched?.map((m) => [m.fileId, m.personId]));
  const again = await knownByEmail(
    ports,
    ctx,
    input.jobId,
    cvs.filter((cv) => shown.has(cv.fileId)),
  );
  // Storage or the reader failed just now: refused, to be tried again, so nobody is doubled after being shown as known.
  if ([...again.values()].some((found) => found.emails === null)) return { ok: false, error: 'failed' };
  // SAFETY: the browser's word that a CV is someone's is never enough.
  // SAFETY: mutation check: used `shown.get(fileId)` as it came -> linkCleanCvs.test.ts "asks again whose it is" failed
  const personOf = (fileId: string) => {
    const personId = again.get(fileId)?.person?.personId;
    return personId && personId === shown.get(fileId) ? { personId } : {};
  };
  // One save is one batch, whatever its size (AIV-P1-104).
  const { applications } = await intake.receiveBatch(ctx, {
    jobId: input.jobId,
    rightToProcessConfirmed: input.rightToProcessConfirmed,
    wordingKey: RIGHT_TO_PROCESS_KEY,
    batchId: input.batchId,
    arrivals: cvs.map((cv) => ({
      person: { ...person, ...personOf(cv.fileId), identifiers: [{ type: 'cv_hash' as const, value: cv.sha256 }] },
      source: input.source,
      fileIds: [cv.fileId],
    })),
  });
  return { ok: true, applications: applications.map(({ applicationId, created }) => ({ applicationId, created })) };
}
