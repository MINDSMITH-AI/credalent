import { featureState } from '@/server/features';
import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { notFound } from 'next/navigation';
import { distinctTitles, loadDesk } from '@/features/desk';
import { loadJobFacts } from '@/features/job-header/server.ts';
import { toJobRow } from '@/features/jobs-list/domain/jobsList.ts';
import { requireScreen } from '@/features/shell/services/request.ts';
import { getDecisions } from '@/server/decisions';
import { getJobs } from '@/server/jobs';
import { getWorkspaces, inActiveWorkspace, workspaceTimeZone } from '@/server/workspace';
import { screenMetadata } from '../../Placeholder.tsx';
import { JobsListClient } from './JobsListClient.tsx';
import { recruits } from '@credalent/workspaces';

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
    const clients = agency && recruits(ctx.role) ? await getWorkspaces().listClients(ctx) : [];
    const jobs = await getJobs().listJobsForDesk(ctx);
    const ids = jobs.map((job) => job.id);
    // The job header's facts, in the same transaction, so a row's counts are the header's (AIV-P1-283).
    const facts = await loadJobFacts(ctx, ids);
    // The shortlist is the people in the job's decision packs (AIV-P1-268); an interviewer may not read packs (`pack.view`): null, so no figure.
    const packs = ctx.role === 'interviewer' ? null : await getDecisions().listPacksForJobs(ctx, ids);
    return {
      jobs,
      facts,
      packs,
      clients,
      timeZone: await workspaceTimeZone(ctx),
      canAdd: recruits(ctx.role),
      active: ctx.status === 'active',
      // My desk does not apply a group's reach yet (AIV-P2-220): a recruiter in one sees the list without its scores.
      grouped: ctx.reach !== undefined,
      // AIV-P5-070: only who may add a job is told about the limit.
      full: recruits(ctx.role) ? await featureState(ctx, 'core.jobs') : null,
    };
  });
  if (!result) notFound();
  const { jobs, facts, packs, clients, timeZone, canAdd, active, grouped, full } = result.value;
  // The highest score comes from My desk's own cards, read after the list's transaction has ended.
  // shortcut: reads the whole desk again; share one read with My desk when the Jobs list must load faster.
  // A workspace an operator paused refuses the desk's new-work reads (AIV-P2-037): no score is shown then.
  const desk = active && !grouped ? await loadDesk() : null;
  const clientName = new Map(clients.map((c) => [c.id, c.name]));
  // AIV-P1-489: open jobs with one title are named apart, as My desk names them.
  const titles = distinctTitles(
    jobs.filter((job) => job.stage !== 'closed'),
    timeZone,
  );
  const rows = jobs.flatMap((job) => {
    const read = facts.get(job.id);
    if (!read) return [];
    const card = desk?.jobs?.find((each) => each.jobId === job.id);
    const shortlisted = packs && new Set((packs.get(job.id) ?? []).flatMap((pack) => pack.candidateIds)).size;
    return [
      toJobRow(
        { ...job, title: titles.get(job.id) ?? job.title },
        {
          imported: read.imported,
          assessed: read.assessed,
          backed: read.backed,
          shortlisted,
          interviews: read.interviews,
        },
        clientName.get(job.clientId ?? '') ?? null,
        card?.best,
      ),
    ];
  });
  return (
    <JobsListClient
      header={{
        title: t('shell.nav.jobs'),
        intro: t('jobsList.intro'),
        add: canAdd ? t('jobsList.add') : null,
        addLocked: full?.lock ? t('featureLock.jobsReason', { used: full.used ?? 0, limit: Number(full.limit) }) : null,
      }}
      rows={rows}
      canImport={canAdd}
    />
  );
}
