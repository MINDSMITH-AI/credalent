'use server';

import { UNNAMED_APPLICANT } from '@credalent/candidates';
import { IntakeError } from '@credalent/intake';
import { log } from '@credalent/observability';
import { ForbiddenError, type WorkspaceContext } from '@credalent/workspaces';
import { ZodError } from 'zod';
import { getFiles, readCvTexts, type CvTexts } from '@/server/files';
import { getIntake } from '@/server/intake';
import { jobAddedTo } from '@/server/reachJob';
import { getJobs } from '@/server/jobs';
import { getWorkspaces, workspaceAction, workspaceSteps } from '@/server/workspace';
import {
  addApplicantsByLinkSchema,
  addApplicantsSchema,
  checkCvsSchema,
  discardCvsSchema,
  type AddApplicantsByLinkInput,
  type AddApplicantsInput,
  type AddApplicantsResult,
  type CheckCvsInput,
  type CheckCvsResult,
  type DiscardCvsInput,
} from '../domain/addApplicants.ts';
import { checkCleanCvs, linkCleanCvs } from '../domain/linkCleanCvs.ts';

/** The member may read these CVs: clean, uploaded for this job, by the same gate as adding. Their workspace, or null. */
const mayRead = workspaceAction(
  'candidate.create',
  async (ctx, { jobId, fileIds }: CheckCvsInput): Promise<string | null> => {
    const files = getFiles()?.files;
    if (!files) return null;
    for (const fileId of fileIds.toSorted())
      if ((await files.findCleanUpload(ctx, fileId, jobId))?.purpose !== 'cv') return null;
    return ctx.workspaceId;
  },
  { input: checkCvsSchema, resource: jobAddedTo },
);

/**
 * The CVs' text (AIV-P1-782), read between transactions: a file waits its turn and is read with no connection held.
 * SAFETY: mutation check: read the files inside the action's transaction -> addApplicants.test.ts "with no transaction open" failed
 */
async function readFor(input: CheckCvsInput): Promise<CvTexts> {
  const workspaceId = await mayRead(input);
  // Not theirs, or not clean: the action itself refuses, in its own words.
  if (!workspaceId) return new Map();
  const steps = workspaceSteps(workspaceId);
  return readCvTexts((work) => steps((ctx) => work(ctx.tx)), workspaceId, input.fileIds);
}

/** Only the CVs shown as someone already on record are read again. */
const readMatched = async (jobId: string, matched: AddApplicantsInput['matched']): Promise<CvTexts> =>
  matched?.length ? readFor({ jobId, fileIds: matched.map((m) => m.fileId) }) : new Map();

/**
 * "Add applicants" (AIV-P1-019): admins and recruiters (`candidate.create`; the files module checks `file.upload`
 * too); anyone else gets the 403 page, before anything else is looked at. The person is synthetic exactly when the
 * workspace is (AGENTS.md 1.1).
 */
const add = (texts: CvTexts) =>
  workspaceAction(
    'candidate.create',
    async (ctx, input: AddApplicantsInput): Promise<AddApplicantsResult> => {
      const files = getFiles()?.files;
      if (!files) return { ok: false, error: 'failed' };
      // shortcut: the placeholder is stored in English and shown untranslated; the CV parse names the applicant from the CV (AIV-P1-090).
      const displayName = UNNAMED_APPLICANT;
      const synthetic = (await getWorkspaces().getWorkspace(ctx))?.synthetic ?? false;
      return linkCleanCvs({ files, intake: getIntake(), texts }, ctx, input, { displayName, synthetic });
    },
    { input: addApplicantsSchema, resource: jobAddedTo },
  );

const REFUSALS = {
  confirmation_required: 'confirmationRequired',
  job_not_found: 'jobNotFound',
  batch_already_added: 'alreadyAdded',
} as const;

/** A save's refusal as the dialog shows it; anything else is thrown on. */
function refusal(error: unknown): AddApplicantsResult {
  // Thrown out of the transaction, so a refused job rolls back everything.
  if (error instanceof IntakeError) {
    const refused = REFUSALS[error.code as keyof typeof REFUSALS];
    // The code only, never a candidate value (AGENTS.md 1.2).
    if (!refused) log.warn({ area: 'intake', 'error.code': error.code }, 'add applicants refused');
    return { ok: false, error: refused ?? 'failed' };
  }
  // The schema's literal refuses a missing or false tick before anything is authorised or read.
  if (error instanceof ZodError && error.issues.some((i) => i.path[0] === 'rightToProcessConfirmed')) {
    return { ok: false, error: 'confirmationRequired' };
  }
  throw error;
}

export async function addApplicants(input: AddApplicantsInput): Promise<AddApplicantsResult> {
  try {
    // Parsed first, so a missing tick is refused before any file is read.
    const { jobId, matched } = addApplicantsSchema.parse(input);
    return await add(await readMatched(jobId, matched))(input);
  } catch (error) {
    return refusal(error);
  }
}

/**
 * Adding through a CV upload link (AIV-P1-231), as `addApplicants`, for the member the link was issued to: the job is
 * the link's stored job, never one from the request, and the link is used in the batch's transaction, so a refused or
 * failed batch leaves it unused and a second batch through it is refused.
 */
const addByLink = (texts: CvTexts) =>
  workspaceAction(
    'candidate.create',
    async (ctx, { token, ...input }: AddApplicantsByLinkInput): Promise<AddApplicantsResult> => {
      const files = getFiles()?.files;
      if (!files) return { ok: false, error: 'failed' };
      // SAFETY: see "the job is the link's, never the request's" in addApplicants.test.ts (AIV-P1-231).
      const jobId = await getIntake().useUploadLink(ctx, token);
      if (!jobId) return { ok: false, error: 'linkExpired' };
      const synthetic = (await getWorkspaces().getWorkspace(ctx))?.synthetic ?? false;
      const result = await linkCleanCvs(
        { files, intake: getIntake(), texts },
        ctx,
        { ...input, jobId },
        {
          displayName: UNNAMED_APPLICANT,
          synthetic,
        },
      );
      // A refused batch rolls back, so the link stays unused for the next try.
      if (!result.ok) throw new Refused(result);
      return result;
    },
    {
      input: addApplicantsByLinkSchema,
      // A recruiter in a group names the link's own job (ADR-029 point 11); a link no longer theirs reads as expired.
      resource: linkJobInReach,
    },
  );

/** The open link's job, to read its matched CVs before the save uses the link. */
const linkJob = workspaceAction(
  'candidate.create',
  async (ctx, { token }: Pick<AddApplicantsByLinkInput, 'token'>): Promise<string> => {
    const jobId = await getIntake().openUploadLink(ctx, token);
    if (!jobId) throw new Refused({ ok: false, error: 'linkExpired' });
    return jobId;
  },
  { input: addApplicantsByLinkSchema.pick({ token: true }), resource: linkJobInReach },
);

async function linkJobInReach(ctx: WorkspaceContext, { token }: Pick<AddApplicantsByLinkInput, 'token'>) {
  if (!ctx.reach) return undefined;
  const jobId = await getIntake().openUploadLink(ctx, token);
  if (!jobId) throw new Refused({ ok: false, error: 'linkExpired' });
  return jobAddedTo(ctx, { jobId });
}

/** Carries a refusal out of the transaction, which rolls it back. */
class Refused extends Error {
  readonly result: AddApplicantsResult;
  constructor(result: AddApplicantsResult) {
    super('refused');
    this.result = result;
  }
}

export async function addApplicantsByLink(input: AddApplicantsByLinkInput): Promise<AddApplicantsResult> {
  try {
    const { matched, token } = addApplicantsByLinkSchema.parse(input);
    const texts = matched?.length ? await readMatched(await linkJob({ token }), matched) : new Map();
    return await addByLink(texts)(input);
  } catch (error) {
    if (error instanceof Refused) return error.result;
    return refusal(error);
  }
}

/**
 * The check before adding (AIV-P1-102), behind the same gate as adding: anyone but an admin or recruiter gets the 403
 * page before a file is read. It reads only; nothing is added until the recruiter confirms with `addApplicants`.
 */
const check = (texts: CvTexts) =>
  workspaceAction(
    'candidate.create',
    async (ctx, input: CheckCvsInput): Promise<CheckCvsResult> => {
      const files = getFiles()?.files;
      if (!files) return { ok: false, error: 'failed' };
      return checkCleanCvs({ files, intake: getIntake(), texts }, ctx, input);
    },
    { input: checkCvsSchema, resource: jobAddedTo },
  );

export async function checkCvs(input: CheckCvsInput): Promise<CheckCvsResult> {
  try {
    return await check(await readFor(input))(input);
  } catch (error) {
    if (error instanceof IntakeError) {
      // The code only, never a candidate value or file name (AGENTS.md 1.2).
      if (error.code !== 'job_not_found') log.warn({ area: 'intake', 'error.code': error.code }, 'check refused');
      return { ok: false, error: error.code === 'job_not_found' ? 'jobNotFound' : 'failed' };
    }
    throw error;
  }
}

/**
 * Add CVs closed without saving (AIV-P1-530): deletes the caller's own uploads of this dialog that are on no
 * application. `candidate.create`, on a job of the workspace; the files module checks `file.upload` too.
 */
// shortcut: only intake.application_source counts as a reference, so a crafted call could delete the caller's own CV
// that a pending sheet import fetched or an MCP chat upload has not yet linked (the dialog never holds those ids);
// check those too if another caller of `discardUploads` appears.
const discard = workspaceAction(
  'candidate.create',
  async (ctx, { jobId, fileIds }: DiscardCvsInput): Promise<void> => {
    const files = getFiles()?.files;
    if (!files) return;
    // SAFETY: see "a job outside the workspace" in addApplicants.test.ts.
    if (!(await getJobs().getJob(ctx, jobId))) throw new ForbiddenError();
    await files.discardUploads(ctx, fileIds, (ids) => getIntake().attachedFiles(ctx, ids, jobId), jobId);
  },
  { input: discardCvsSchema, resource: jobAddedTo },
);

export async function discardCvs(input: DiscardCvsInput): Promise<void> {
  try {
    await discard(input);
  } catch (error) {
    // The browser ignores the failure, so this is its only trace: opaque file ids only (AGENTS.md 1.2).
    for (const fileId of discardCvsSchema.safeParse(input).data?.fileIds ?? [])
      log.warn(
        { area: 'files', fileId, 'error.type': error instanceof Error ? error.name : 'unknown' },
        'unadded cv not discarded',
      );
    throw error;
  }
}
