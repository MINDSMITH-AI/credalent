import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { notFound } from 'next/navigation';
import { distinctTitles, loadDesk, needsYouFor } from '@/features/desk';
import { loadJobFacts } from '@/features/job-header/server.ts';
import { filterJobs, jobProgress, toJobRow } from '@/features/jobs-list/domain/jobsList.ts';
import { requireScreen } from '@/features/shell/services/request.ts';
import { getIdentity } from '@/server/auth';
import { getJobs } from '@/server/jobs';
import { getWorkspaces, inActiveWorkspace, workspaceTimeZone } from '@/server/workspace';
import { screenMetadata } from '../../Placeholder.tsx';
import { JobsListClient } from './JobsListClient.tsx';

export const generateMetadata = screenMetadata('jobs');

// Loading and error states: loading.tsx and error.tsx beside this page, inside the (list) group so /app/jobs/new and
// the job pages keep their own.
export default async function JobsPage() {
  await requireScreen('jobs');
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  // Workspace and job scope come from the request context and row-level security, never from the browser (ADR-005).
  const result = await inActiveWorkspace(async (ctx) => {
    const agency = (await getWorkspaces().getWorkspace(ctx))?.type === 'agency';
    // Archived clients too: their existing jobs keep showing the client's name (AIV-P1-056).
    // Only admins and recruiters may list clients (`client.manage`); hiring owners and interviewers see no client names.
    const clients =
      agency && (ctx.role === 'admin' || ctx.role === 'recruiter') ? await getWorkspaces().listClients(ctx) : [];
    const jobs = await getJobs().listJobsForDesk(ctx);
    // The job header's facts, in the same transaction, so a row's stage and counts are the header's (AIV-P1-283).
    const facts = await loadJobFacts(
      ctx,
      jobs.map((job) => job.id),
    );
    return {
      jobs,
      facts,
      agency,
      clients,
      timeZone: await workspaceTimeZone(ctx),
      canAdd: ctx.role === 'admin' || ctx.role === 'recruiter',
      active: ctx.status === 'active',
    };
  });
  if (!result) notFound();
  const { jobs, facts, agency, clients, timeZone, canAdd, active } = result.value;
  // "Needs your action" counts My desk's own cards (AIV-P1-283), read after the list's transaction has ended.
  // shortcut: reads the whole desk again; share one read with My desk when the Jobs list must load faster.
  // A workspace an operator paused refuses the desk's new-work reads (AIV-P2-037): nothing can be acted on, so none counts.
  const desk = active ? await loadDesk() : null;
  const clientName = new Map(clients.map((c) => [c.id, c.name]));
  // shortcut: one identity read per distinct hiring owner; batch it if agency workspaces list hundreds of jobs.
  const ownerIds = [...new Set(jobs.flatMap((job) => job.hiringOwnerUserId ?? []))];
  const owners = new Map(
    await Promise.all(
      ownerIds.map(async (id) => {
        const user = await getIdentity().getUser(id);
        return [id, user ? (user.displayName ?? user.email) : null] as const;
      }),
    ),
  );
  // AIV-P1-489: open jobs with one title are named apart, as My desk names them.
  const titles = distinctTitles(
    jobs.filter((job) => job.stage !== 'closed'),
    timeZone,
  );
  const rows = jobs.flatMap((job) => {
    const read = facts.get(job.id);
    if (!read) return [];
    const progress = jobProgress(job.rubric.approved, read, desk ? needsYouFor(desk, job) : 0);
    const card = desk?.jobs?.find((each) => each.jobId === job.id);
    return [
      toJobRow(
        { ...job, title: titles.get(job.id) ?? job.title },
        progress,
        owners.get(job.hiringOwnerUserId ?? '') ?? null,
        clientName.get(job.clientId ?? '') ?? null,
        card?.next ?? null,
        card?.best,
      ),
    ];
  });
  return (
    <>
      <JobsListClient
        header={{
          title: t('shell.nav.jobs'),
          intro: t('jobsList.introCount', { count: filterJobs(rows, 'active').length }),
          add: canAdd ? t('jobsList.add') : null,
        }}
        rows={rows}
        // The filter offers every active client, and an archived one while a job still names it; null for an in-house team.
        clients={
          agency
            ? clients
                .filter((c) => !c.archivedAt || jobs.some((job) => job.clientId === c.id))
                .map(({ id, name }) => ({ id, name }))
                .toSorted((a, b) => a.name.localeCompare(b.name))
            : null
        }
        canImport={canAdd}
      />
    </>
  );
}
