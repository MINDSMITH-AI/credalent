import { MAX_BATCH_ARRIVALS, type Source } from '@credalent/intake';
import { z } from 'zod';
import type { SheetActionError } from '@/features/sheet-import/domain/sheetImport.ts';
import { checkUpload, uploadRequestFor, type DirectUpload } from '@/features/files/domain/files.ts';

// Adding applicants by hand (AIV-P1-019): one or more clean CVs and the channel they came through.

/** The sources in the order the dialog offers them, each with its label key under `addApplicants.sources`. */
export const SOURCE_OPTIONS = [
  'linkedin',
  'referral',
  'email',
  'whatsapp',
  'careers_page',
] as const satisfies readonly Source[];
export type UploadSource = (typeof SOURCE_OPTIONS)[number];

/**
 * The confirmation shown above the add button (AIV-P1-104), as a message key under `import.rightToProcess` with the job
 * title as a parameter. The batch stores this key and its version, so a changed wording is a new key (`.v2`), never an
 * edit of this one. The key is the app's, never the browser's.
 */
export const RIGHT_TO_PROCESS_KEY = 'import.rightToProcess.v1';

// One upload per CV; the same file twice would only add an empty second source. Up to 200 per save (AIV-P1-101, the
// Import artboard's batch size; intake refuses more too; the dialog sends more as several saves, AIV-P2-166); the files
// module limits each file, not a batch.
const fileIds = z
  .array(z.uuid())
  .min(1)
  .max(MAX_BATCH_ARRIVALS)
  .refine((ids) => new Set(ids).size === ids.length);

/** The server action's input, validated again on the server (AGENTS.md 3.7). Never the workspace: that is the session's. */
export const addApplicantsSchema = z.strictObject({
  jobId: z.uuid(),
  /** The recruiter's tick: responsible for the right to process these CVs for this job. */
  rightToProcessConfirmed: z.literal(true),
  source: z.enum(SOURCE_OPTIONS),
  // shortcut: every CV is filed in turn in one transaction: 200 CVs (10 exact duplicates) took 2,019 queries and 1.2 s on
  // local PostgreSQL (AIV-P1-111, tests/integration/src/add-applicants.test.ts, 30 s budget); queue the batch through
  // the outbox if Azure dev's latency takes a 200-CV save near that budget.
  fileIds,
  /** The CVs shown as someone on record by their address (AIV-P1-782), and who: read and decided again on the server. */
  matched: z
    .array(z.strictObject({ fileId: z.uuid(), personId: z.uuid() }))
    .max(MAX_BATCH_ARRIVALS)
    .optional(),
  /** The save's idempotency key (AIV-P1-102): confirming the same save twice adds once. */
  batchId: z.uuid(),
});
export type AddApplicantsInput = z.infer<typeof addApplicantsSchema>;

/**
 * Adding through a CV upload link (AIV-P1-231): the link's token instead of the job, which is the link's stored job,
 * never one from the request. The token is opaque; its shape is checked by intake's lookup, not here.
 */
export const addApplicantsByLinkSchema = addApplicantsSchema
  .omit({ jobId: true })
  .extend({ token: z.string().min(1).max(200) });
export type AddApplicantsByLinkInput = z.infer<typeof addApplicantsByLinkSchema>;

/** How many CVs one check reads (AIV-P1-782): each is opened, so a call stays a few seconds; the next takes the rest. */
export const CHECK_AT_ONCE = 10;

/** The check before adding (AIV-P1-102): the same job and clean CVs, read but not added. */
export const checkCvsSchema = z.strictObject({ jobId: z.uuid(), fileIds });
export type CheckCvsInput = z.infer<typeof checkCvsSchema>;

/** CVs uploaded in the dialog and never added (AIV-P1-530): deleted when it closes. */
export const discardCvsSchema = z.strictObject({ jobId: z.uuid(), fileIds: z.array(z.uuid()).min(1).max(1000) });
export type DiscardCvsInput = z.infer<typeof discardCvsSchema>;

/**
 * What the check says about one CV: `key` is the person it belongs to (their id, or the CV's hash for someone new), so
 * two CVs with one key are one person; `name` is their name on the record, null when new or still unnamed.
 */
export type CvCheck = {
  fileId: string;
  key: string;
  /** The file's hash, and the addresses read in it: what the rows are compared by (`settleMatches`). */
  sha256: string;
  emails: string[];
  /** Known by its one address and the name on record (AIV-P1-782), not by the file. */
  byEmail: boolean;
  /** The CV is already on a person's record: adding merges into it. */
  known: boolean;
  name: string | null;
  onJob: boolean;
  /** They left this job (AIV-P1-782): the CV joins their application, which stays off it until a person acts. */
  offJob?: 'removed' | 'withdrawn';
  alsoIn: string[];
  submitted: { client: string; at: Date } | null;
};

export type CheckCvsResult =
  { ok: true; checks: CvCheck[] } | { ok: false; error: 'notAccepted' | 'jobNotFound' | 'failed' };

/**
 * Per CV, whether it opened a new application or added a source to one this person already has for the job. `failed`
 * is the files message for a storage or server failure; `notAccepted` is the files module's own message for a CV that
 * is not clean.
 */
export type AddApplicantsResult =
  | { ok: true; applications: { applicationId: string; created: boolean }[] }
  | {
      ok: false;
      // linkExpired: a CV upload link expired, used or not this member's (AIV-P1-231).
      error: 'notAccepted' | 'jobNotFound' | 'confirmationRequired' | 'alreadyAdded' | 'linkExpired' | 'failed';
    };

/**
 * One file of the Add CVs dialog, listed by its name with its own result (AIV-P1-165): its upload, then whether the
 * save opened an application for it or added a source to one. The name stays in the browser, for this list only.
 */
export type CvRow = {
  key: string;
  name: string;
  upload: DirectUpload;
  added?: 'created' | 'sourceAdded';
  /** The check before adding, once its CV is clean (AIV-P1-102). */
  check?: CvCheck;
};

/** Of these CVs, the address each may be known by: its only one, held by no other CV (the same file twice is one CV). */
export function soleEmails<T extends { sha256: string; emails: readonly string[] }>(cvs: readonly T[]): Map<T, string> {
  const holders = new Map<string, Set<string>>();
  for (const { sha256, emails } of cvs)
    for (const email of emails) holders.set(email, (holders.get(email) ?? new Set()).add(sha256));
  return new Map(
    cvs.flatMap((cv) => {
      const [email, ...more] = cv.emails;
      return email && more.length === 0 && holders.get(email)?.size === 1 ? [[cv, email] as const] : [];
    }),
  );
}

/**
 * The list is checked a few CVs at a time, so an address can turn out to be on another CV of the upload only later: a CV
 * known by it is then someone new after all (AIV-P1-782; knownByEmail.ts has the rule).
 */
export function settleMatches(rows: readonly CvRow[]): CvRow[] {
  const sole = soleEmails(rows.flatMap((r) => (r.check ? [r.check] : [])));
  return rows.map((row) => {
    if (!row.check?.byEmail || row.added || sole.has(row.check)) return row;
    const { offJob: _left, ...check } = row.check;
    const nobody = { known: false, byEmail: false, name: null, onJob: false, alsoIn: [], submitted: null };
    return { ...row, check: { ...check, ...nobody, key: check.sha256 } };
  });
}

/**
 * The check before adding over the rows not yet added (AIV-P1-102): how many files are read, how many people they are,
 * how many CVs merge into a person listed above them, and how many of those people this job's client has seen.
 * `adds` are the people not on the job yet: what the button counts.
 * `repeats` are the row keys of those merged CVs, each shown "Duplicate merged".
 */
export function summariseCheck(rows: readonly CvRow[]) {
  const people = new Map<string, CvCheck>();
  const repeats = new Set<string>();
  let files = 0;
  for (const row of rows) {
    if (row.added || !row.check) continue;
    files++;
    if (people.has(row.check.key)) repeats.add(row.key);
    else people.set(row.check.key, row.check);
  }
  const submitted = [...people.values()].filter((c) => c.submitted).length;
  const adds = [...people.values()].filter((c) => !c.onJob && !c.offJob).length;
  return { files, people: people.size, adds, merged: repeats.size, submitted, repeats };
}

/**
 * The files of one pick that go on the list, in pick order: every file the limits refuse (listed with its reason) and
 * the files that fit while the rows waiting to be added stay within `max`. `over` is how many were left out.
 */
export function withinList(files: File[], rows: CvRow[], max: number): { take: File[]; over: number } {
  let left = max - rows.filter((r) => !r.added && r.upload.phase !== 'error').length;
  const take = files.filter((file) => checkUpload(uploadRequestFor('cv', file)) !== null || left-- > 0);
  return { take, over: files.length - take.length };
}

/** More than a save holds (MAX_BATCH_ARRIVALS) goes as several saves, each a batch of its own (AIV-P2-166). */
export function inSaves<T>(items: readonly T[]): T[][] {
  const saves: T[][] = [];
  for (let at = 0; at < items.length; at += MAX_BATCH_ARRIVALS) saves.push(items.slice(at, at + MAX_BATCH_ARRIVALS));
  return saves;
}

/**
 * The results to show for a save that committed and whose answer was lost: intake does not repeat them, so they follow
 * the check before adding (a new application per person not yet on the job). No application id is known.
 */
export function alreadyFiled(part: readonly CvRow[]) {
  const seen = new Set<string>();
  return part.map(({ check }) => {
    const created = !check?.onJob && !check?.offJob && !seen.has(check?.key ?? '');
    if (check) seen.add(check.key);
    return { applicationId: '', created };
  });
}

/** The dialog's "CSV / Excel" tab: its one file (AIV-P1-103). */
export type SheetPick = {
  accept: string;
  upload: DirectUpload;
  error: SheetActionError | null;
  pending: boolean;
  onSelectFile: (file: File) => void;
};
