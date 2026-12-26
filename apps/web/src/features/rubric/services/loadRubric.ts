import 'server-only';
import { approvesAs } from '@credalent/jobs';
import { z } from 'zod';
import { getIdentity } from '@/server/auth';
import { getJobs, getLibrary } from '@/server/jobs';
import { inActiveWorkspace } from '@/server/workspace';
import { rubricView, type RubricView, type SkillOption } from '../domain/rubric.ts';

/**
 * The rubric page (AIV-P1-012): every version through `listRubricVersions`, which checks `job.view` and the member's
 * job scope, with approvers' names. Null when the job is not visible or there is no workspace.
 */
export async function loadRubric(jobId: string): Promise<{
  rubric: RubricView;
  canEdit: boolean;
  /** Whether this member decides on the version awaiting approval (AIV-P1-014); the jobs module checks again. */
  approver: ReturnType<typeof approvesAs>;
  /** The job's code reading switch (AIV-P1-194); null where no competency has code anchors. */
  codeReading: { on: boolean } | null;
} | null> {
  // The layout runs alongside this page, so a malformed id must not reach the database from here either.
  if (!z.uuid().safeParse(jobId).success) return null;
  const result = await inActiveWorkspace(async (ctx) => {
    const versions = await getJobs().listRubricVersions(ctx, jobId);
    // Only a superseded version is never shown, so its guides are not read.
    // shortcut: one read per shown version (at most the approved and the open one); batch it if that grows.
    const guides = Object.fromEntries(
      await Promise.all(
        (versions ?? [])
          .filter((v) => v.status !== 'superseded')
          .map(async (v) => [
            v.version,
            Object.fromEntries(
              (await getJobs().competencyGuidesFor(ctx, v.id)).map(({ name, guide }) => [name, guide]),
            ),
          ]),
      ),
    );
    // Skills (AIV-P1-560): every viewer reads what each version requires (the snapshot, once approved); only an editor
    // reads the library to pick from and the upgrade preview, which the jobs module authorises again.
    const editor = ctx.role === 'admin' || ctx.role === 'recruiter';
    const skills = await getJobs().listRubricSkills(ctx, jobId);
    const upgrade = editor && versions ? await getJobs().previewSkillUpgrade(ctx, jobId) : null;
    const options: SkillOption[] = editor
      ? (await getLibrary().getLibrary(ctx)).skills
          .filter((s) => !s.orphan)
          .map((s) => ({
            key: s.key,
            source: s.origin === 'new' ? ('workspace' as const) : ('platform' as const),
            name: s.name,
          }))
      : [];
    return {
      versions,
      guides,
      skills,
      upgrade,
      options,
      // Who sees edit mode; saving checks rubric.edit again in the jobs module.
      canEdit: ctx.role === 'admin' || ctx.role === 'recruiter',
      job: await getJobs().getJob(ctx, jobId),
      role: ctx.role,
      userId: ctx.userId,
    };
  });
  const versions = result?.value.versions;
  const job = result?.value.job;
  if (!result || !versions || !job) return null;
  const approvers = [...new Set(versions.flatMap((v) => v.approvedBy ?? []))];
  const names = new Map(
    await Promise.all(
      approvers.map(async (id) => {
        const user = await getIdentity().getUser(id);
        return [id, user ? (user.displayName ?? user.email) : ''] as const;
      }),
    ),
  );
  const { role, userId, guides, skills, upgrade, options } = result.value;
  // A closed job's guide is read only until it is reopened (AIV-P1-725); the jobs module refuses each change too.
  const open = job.stage !== 'closed';
  const canEdit = result.value.canEdit && open;
  const rubric = rubricView(versions, names, guides, { versions: skills ?? [], options, upgrade });
  const anchored = Object.values(rubric.guides).some((byName) => Object.values(byName).some((g) => g.anchors));
  return {
    codeReading: anchored && open ? { on: job.codeReading === true } : null,
    rubric,
    canEdit,
    approver: open ? approvesAs(role, userId, job) : null,
  };
}
