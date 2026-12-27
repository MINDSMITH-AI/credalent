import 'server-only';
import { createAudit } from '@credalent/audit/composition';
import { displayNamesInWorkspace } from '@credalent/candidates/composition';
import { defaultLocale, getTranslations } from '@credalent/i18n';
import { applicationPeople } from '@credalent/intake/composition';
import { readJobAsSystem } from '@credalent/jobs/composition';
import type { WorkspaceContext } from '@credalent/workspaces';
import { getAssessment } from '@/server/assessment';
import { getIdentity } from '@/server/auth';
import { getDb } from '@/server/db';
import { featureLock } from '@/server/features';
import { getJobs } from '@/server/jobs';
import { getWorkspaces, workspaceTimeZone } from '@/server/workspace';
import { auditCsv, auditFileName } from '../domain/auditCsv.ts';

/**
 * One job's audit trail as a CSV file (AIV-P2-133), for its admins and recruiters (`audit.export`; anyone else throws
 * `ForbiddenError`). Null for a job the workspace does not have. The export is audited as the transaction's last
 * statement, so a refused request or a file that could not be built leaves no entry.
 */
export async function exportAuditTrail(ctx: WorkspaceContext, id: string, at: Date) {
  const job = await getJobs().getJob(ctx, id);
  // Another workspace's job is not found whatever the role (AIV-P5-082). Read as the system, because `getJob` is also
  // null for a job of this workspace that a job-scoped role is not granted, and that member is refused, not told 404.
  // A recruiter in a group learns nothing of a job outside it (AIV-P2-215): for them it is not found, like any other.
  const own = job ?? (ctx.reach ? null : await readJobAsSystem(ctx.tx, ctx.workspaceId, id));
  if (!own) return null;
  await getWorkspaces().authorize(ctx, 'audit.export', { jobId: job?.id ?? id, clientId: own.clientId });
  if (!job) return null;
  // AIV-P5-070: after `audit.export` on the job. Only the download is gated: the trail is still written and kept.
  const lock = await featureLock(ctx, 'export.audit');
  if (lock) return lock;
  // The stored id from here on: the log's values compare as text, and the address may spell the id in capitals.
  const jobId = job.id;
  const audit = createAudit(getDb());
  // shortcut: result ids and entries are two statements, so a score change committed between them is only in the next
  // export; read both from one snapshot (repeatable read) if an export must be exact to the moment.
  const resultIds = await getAssessment().resultIdsForJob(ctx, jobId);
  const entries = await audit.listForJob(ctx.workspaceId, { jobId, resultIds }, ctx);

  const applicants = new Map(
    (await applicationPeople(ctx.tx, ctx.workspaceId, jobId)).map((a) => [a.applicationId, a.personId]),
  );
  // A request or an interview names its candidate in `after` (AIV-P1-476).
  const candidateIds = entries.flatMap((e) =>
    e.subject.type === 'candidate'
      ? [e.subject.id]
      : typeof e.after?.['candidateId'] === 'string'
        ? [e.after['candidateId']]
        : [],
  );
  const people = await displayNamesInWorkspace(ctx.tx, ctx.workspaceId, [
    ...new Set([...candidateIds, ...applicants.values()]),
  ]);
  const members = new Map<string, string>();
  // shortcut: one identity read per person in the trail, as the members screen does; batch it with identity.
  for (const userId of new Set([
    ctx.userId,
    ...entries.flatMap((e) => (e.actor.type === 'user' ? [e.actor.id] : [])),
  ])) {
    const user = await getIdentity().getUser(userId, ctx);
    // The name is the sign-in's claim, which may be an email address: the file holds none, so that counts as no name.
    if (user?.displayName && !user.displayName.includes('@')) members.set(userId, user.displayName);
  }

  const timeZone = await workspaceTimeZone(ctx);
  const csv = auditCsv(await getTranslations(defaultLocale, timeZone), {
    jobId,
    exportedAt: at,
    timeZone,
    exportedBy: ctx.userId,
    entries,
    members,
    people: new Map(people.map((p) => [p.id, p.displayName])),
    applicants,
  });
  await audit.record(
    { tx: ctx.tx, workspaceId: ctx.workspaceId, actor: { type: 'user', id: ctx.userId } },
    { action: 'audit_trail.exported', subject: { type: 'job', id: jobId }, after: { rows: entries.length } },
  );
  return { jobId, csv, rows: entries.length, fileName: auditFileName(jobId, at, timeZone) };
}
