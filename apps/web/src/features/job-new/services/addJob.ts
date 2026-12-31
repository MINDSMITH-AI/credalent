'use server';

import { featureLock } from '@/server/features';
import { log } from '@credalent/observability';
import { revalidatePath } from 'next/cache';
import { forbidden, unstable_rethrow } from 'next/navigation';
import { z } from 'zod';
import { getFiles } from '@/server/files';
import { getCatalogue, getJobs } from '@/server/jobs';
import { inActiveWorkspace } from '@/server/workspace';
import { askedByCompetencies, nameKey } from '@credalent/jobs';
import { parseRubric, parseSkills } from '../domain/draft.ts';
import { CONTENT_TYPE_OF, fileKind, MAX_JOB_FILE_BYTES } from '../domain/jobFile.ts';
import { formValues, parseNewJobForm, type NewJobState } from '../domain/jobNew.ts';
import { newJobOptions } from './newJobOptions.ts';

const offered = (list: { value: string }[], id: string | null) => !id || list.some((o) => o.value === id);

/**
 * "Save job and rubric" (AIV-P1-010): validates the job fields and the kept competencies (AGENTS.md 3.7), then, as an
 * admin or recruiter of the active workspace (`newJobOptions` authorises `job.create`; anyone else gets the 403 page),
 * saves the job at stage "defining rubric" with rubric version 1 as a draft, in one transaction. The workspace, the
 * creator and whether the job is synthetic come from the server, never from the form. Nothing is assessed from a draft.
 */
export async function addJob(_previous: NewJobState, form: FormData): Promise<NewJobState> {
  const failed: NewJobState = { errors: {}, error: 'failed', saved: false, values: formValues(form) };
  let catalogue;
  try {
    // The job type is checked against the published catalogue here and again by the jobs module.
    catalogue = await getCatalogue().getPublishedCatalogue();
  } catch (error) {
    log.error({ area: 'job-new', 'error.type': error instanceof Error ? error.name : 'unknown' }, 'catalogue failed');
    return failed;
  }
  const parsed = parseNewJobForm(form, catalogue);
  if ('state' in parsed) return parsed.state;
  const { input } = parsed;
  // The page blocks a save with a field to fix, so a rubric or request id refused here was not sent by it.
  const competencies = parseRubric(form.get('rubric'));
  // The page's id for this save (AIV-P1-481): a double submit or a retry returns the job it already created.
  const requestId = z.uuid().safeParse(form.get('requestId'));
  const kept = parseSkills(form.get('skills'));
  // The PDF or Word file the description was read from, posted again with the save (AIV-P1-670): stored only here, with the job.
  const upload = form.get('sourceFile');
  const file = upload instanceof File && upload.size > 0 ? upload : null;
  if (file && file.size > MAX_JOB_FILE_BYTES) return failed;
  const storage = file ? getFiles() : null;
  if (!competencies || !requestId.success || !kept || (file && !storage)) return failed;
  // The skills the recruiter kept as tags (AIV-P1-560, AIV-P1-670), each under every competency it sits under (AIV-P1-696),
  // or the first when they were all renamed or removed.
  const first = competencies[0]?.name ?? '';
  const skills = kept.map((s) => {
    const under = competencies.filter((c) => s.competencies.some((n) => nameKey(n) === nameKey(c.name)));
    const known = s.source === 'platform' ? catalogue.skills.find((k) => k.key === s.key) : undefined;
    return {
      skillKey: s.key,
      source: s.source,
      competencies: under.length ? under.map((c) => c.name) : [first],
      // One need has one level (AIV-P1-781): a skill its competency names starts at that competency's.
      // shortcut: any other kept skill, and a workspace's own one, starts at level 3, desirable; the recruiter adjusts it on
      // the guide, which points out a competency that asks otherwise. Let the draft set them if that is a chore.
      ...((known && askedByCompetencies([known.name, ...known.aliases.map((a) => a.alias)], under)) ?? {
        levelNeeded: 3,
        type: 'desirable' as const,
      }),
      weightPercent: null,
    };
  });
  let result;
  try {
    result = await inActiveWorkspace(async (ctx) => {
      const options = await newJobOptions(ctx);
      // Only an active hiring owner the page offered; the jobs module checks the client is the workspace's.
      if (!offered(options.hiringOwners, input.hiringOwnerUserId)) return null;
      // AIV-P5-070: `newJobOptions` has authorised `job.create`; then the live jobs limit.
      const lock = await featureLock(ctx, 'core.jobs');
      // A double submit of the job that filled the limit is saved already: the save below returns it, writing nothing.
      if (lock && !(await getJobs().savedForRequest(ctx, requestId.data))) return lock;
      // Only after `job.create` is checked above: the kind comes from the file's own first bytes, never the name or type the
      // browser sent, and a file that is neither PDF nor Word is refused unsaved.
      // shortcut: the save trusts the browser's read, so a forged post of a corrupt PDF or any zip is stored as one; run readDocument here if that matters.
      const bytes = file ? new Uint8Array(await file.arrayBuffer()) : null;
      const kind = bytes && fileKind(bytes);
      if (bytes && !kind) return 'refused';
      return getJobs().createJobWithDraftRubric(ctx, {
        ...input,
        synthetic: options.synthetic,
        competencies,
        skills,
        requestId: requestId.data,
        ...(storage &&
          kind &&
          bytes && {
            // Stored in this transaction, only when a new job is made; the audit entry names the file's id alone.
            sourceFile: () =>
              storage.files.storeUpload(ctx, {
                purpose: 'job_description',
                fileName: `job-description.${kind}`,
                contentType: CONTENT_TYPE_OF[kind],
                data: Buffer.from(bytes),
              }),
          }),
      });
    });
  } catch (error) {
    unstable_rethrow(error);
    // The name only: an error's detail can repeat what was typed (AGENTS.md 1.2).
    log.error({ area: 'job-new', 'error.type': error instanceof Error ? error.name : 'unknown' }, 'create failed');
    return failed;
  }
  if (!result) forbidden();
  if (result.value === 'refused' || !result.value) return failed;
  if ('feature' in result.value) return { ...failed, ...result.value };
  revalidatePath('/app/jobs');
  return {
    errors: {},
    error: null,
    saved: true,
    jobId: result.value.job.id,
    rubricVersionId: result.value.rubricVersion.id,
    values: failed.values,
  };
}
