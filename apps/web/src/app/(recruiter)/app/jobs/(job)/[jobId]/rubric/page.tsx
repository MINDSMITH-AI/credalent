import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { applicationsNotice, roleLabel } from '@credalent/jobs';
import type { Route } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { applicationLinks } from '@/features/application-links/domain/applicationLinks.ts';
import { Rubric } from '@/features/rubric/components/Rubric.tsx';
import { reviewLink } from '@/features/rubric/domain/rubric.ts';
import { loadRubric } from '@/features/rubric/services/loadRubric.ts';
import { env } from '@/server/env';
import { getCatalogue } from '@/server/jobs';
import { pilotMode } from '@/server/flags';
import { outboundOn } from '@/server/notifications';
import { loadJob } from '../loadJob.ts';
import { jobPageMetadata } from '../metadata.ts';
import { RubricEditable } from './RubricEditable.tsx';

export const generateMetadata = jobPageMetadata('rubric');

// Loading and error states: loading.tsx and error.tsx beside this page. Hiring owners and interviewers granted the job
// read it too; listRubricVersions checks job.view itself, not only the layout. Admins and recruiters also edit it; the
// admins and recruiters approve it, a draft directly; the job's hiring owner approves or returns a version sent to
// them (AIV-P1-014, ADR-014).
export default async function RubricPage({ params, searchParams }: PageProps<'/app/jobs/[jobId]/rubric'>) {
  const [{ jobId }, query] = await Promise.all([params, searchParams]);
  const [loaded, job, t, catalogue] = await Promise.all([
    loadRubric(jobId),
    loadJob(jobId),
    getTranslations(defaultLocale, defaultTimeZone),
    getCatalogue().getPublishedCatalogue(),
  ]);
  if (!loaded) notFound();
  const loadedJob = job && 'header' in job ? job : null;
  const shown = loadedJob?.header?.job;
  // "AI and LLM engineering · Applied AI engineer · Seniority: Senior (Individual contributor)" (AIV-P1-556). Deviation:
  // the Rubric artboard draws no such line; the ticket asks the job to show its role and seniority. Labels from
  // the latest version, which keeps archived entries, so an older job keeps its role.
  const roleLine = shown && (
    <p className="text-meta text-text-2">
      {t('seniority.roleLine', {
        role: roleLabel(catalogue, shown.jobType),
        seniority: shown.seniority
          ? t('seniority.value', {
              level: t(`seniority.levels.${shown.seniority.level}`),
              track: t(`seniority.tracks.${shown.seniority.track}`),
            })
          : t('seniority.notSet'),
      })}
    </p>
  );
  // The text the rubric was drafted from, no longer a stage of its own (AIV-P1-100). Deviation: the Rubric artboard
  // draws no such link.
  const withDescription = (page: ReactNode) => (
    <>
      {roleLine}
      <p className="text-body">
        <Link
          href={`/app/jobs/${jobId}/description` as Route}
          className="text-text underline underline-offset-2 hover:text-text-2"
        >
          {t('jobHeader.descriptionPage')}
        </Link>
      </p>
      {page}
    </>
  );
  if (!loaded.canEdit && !loaded.approver)
    return withDescription(
      <Rubric
        state={{ status: 'ready', rubric: loaded.rubric }}
        hiringOwner={loadedJob?.hiringOwner ?? null}
        invitedOwner={loadedJob?.invitedOwner?.name ?? null}
      />,
    );
  const header = loadedJob?.header;
  return withDescription(
    <RubricEditable
      jobId={jobId}
      jobTitle={header?.job.title ?? ''}
      rubric={loaded.rubric}
      hiringOwner={loadedJob?.hiringOwner ?? null}
      invitedOwner={loadedJob?.invitedOwner?.name ?? null}
      canEdit={loaded.canEdit}
      approver={loaded.approver}
      link={reviewLink(query)}
      // Add a job moved here after its save (AIV-P1-481): "Job saved", once.
      saved={query['saved'] === '1'}
      // A closed job is neither listed again nor sent anywhere from here (AIV-P1-478); the server refuses it too.
      outbound={outboundOn() && header?.job.stage !== 'closed'}
      publication={{
        published: header?.job.published ?? false,
        approved: Boolean(header?.approved),
        // No "View public listing" into the candidate site while the pilot keeps it closed (AIV-P2-094).
        slug: pilotMode() ? null : (header?.publicSlug ?? null),
        links: pilotMode() ? null : applicationLinks(env().AUTH_URL, header?.publicSlug ?? null),
        descriptor: header?.job.publicDescriptor ?? null,
        competencies: loaded.rubric.approvedCompetencies,
        applicationsOpenOn: header?.job.applicationsOpenOn ?? '',
        applicationsCloseOn: header?.job.applicationsCloseOn ?? '',
        // shortcut: the system clock, not the injected Clock port (AGENTS.md 3.9); take it from the port when the web
        // app has one.
        applications: header ? applicationsNotice(header.job, new Date()) : null,
      }}
    />,
  );
}
