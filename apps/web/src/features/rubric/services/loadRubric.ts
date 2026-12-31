import 'server-only';
import { APPLICATIONS_TIME_ZONE, approvalListing, approvesAs, dayIn, type ApprovalListing } from '@credalent/jobs';
import { z } from 'zod';
import { getIdentity } from '@/server/auth';
import { getJobs, getLibrary } from '@/server/jobs';
import { outboundOn } from '@/server/notifications';
import { getWorkspaces, inActiveWorkspace } from '@/server/workspace';
import { rubricView, type RubricView, type SkillOption } from '../domain/rubric.ts';
import { recruits } from '@credalent/workspaces';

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
  /** What approving the open version does to the job's place on the Jobs page (AIV-P1-781). */
  listing: ApprovalListing;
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
    const editor = recruits(ctx.role);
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
    const job = await getJobs().getJob(ctx, jobId);
    return {
      versions,
      guides,
      skills,
      upgrade,
      options,
      // Who sees edit mode; saving checks rubric.edit again in the jobs module.
      canEdit: recruits(ctx.role),
      job,
      workspaceName: (await getWorkspaces().getWorkspace(ctx))?.name ?? '',
      // Read whatever the role, so a hiring owner is told right too; it stays here, and only `listing` leaves.
      client: job && (await getWorkspaces().clientName(ctx, { jobId: job.id, clientId: job.clientId })),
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
  const { role, userId, guides, skills, upgrade, options, workspaceName, client } = result.value;
  // A closed job's guide is read only until it is reopened (AIV-P1-725); the jobs module refuses each change too.
  const open = job.stage !== 'closed';
  const canEdit = result.value.canEdit && open;
  const rubric = rubricView(versions, names, guides, { versions: skills ?? [], options, upgrade });
  const anchored = Object.values(rubric.guides).some((byName) => Object.values(byName).some((g) => g.anchors));
  return {
    codeReading: anchored && open ? { on: job.codeReading === true } : null,
    rubric,
    canEdit,
    // SAFETY: the client's name decides this and is never returned: a hiring owner may not be told it (AGENTS.md 1.9).
    listing: approvalListing(job, (rubric.review ?? rubric.approvable)?.competencies ?? [], {
      autoListing: outboundOn(),
      workspaceName,
      clientName: client,
      today: dayIn(new Date(), APPLICATIONS_TIME_ZONE),
    }),
    approver: open ? approvesAs(role, userId, job) : null,
  };
}
