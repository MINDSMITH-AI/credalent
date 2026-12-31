import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import {
  APPLICATIONS_TIME_ZONE,
  approvalListing,
  dayIn,
  listedLines,
  protectedLines,
  roleLabel,
} from '@credalent/jobs';
import type { Route } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { Rubric } from '@/features/rubric/components/Rubric.tsx';
import { reviewLink } from '@/features/rubric/domain/rubric.ts';
import { loadRubric } from '@/features/rubric/services/loadRubric.ts';
import { getCatalogue } from '@/server/jobs';
import { outboundOn } from '@/server/notifications';
import { currentMembership } from '@/server/workspace';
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
  const [loaded, job, t, catalogue, membership] = await Promise.all([
    loadRubric(jobId),
    loadJob(jobId),
    getTranslations(defaultLocale, defaultTimeZone),
    getCatalogue().getPublishedCatalogue(),
    currentMembership(),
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
  const deciding = loaded.rubric.review ?? loaded.rubric.approvable;
  return withDescription(
    <RubricEditable
      jobId={jobId}
      jobTitle={header?.job.title ?? ''}
      rubric={loaded.rubric}
      hiringOwner={loadedJob?.hiringOwner ?? null}
      invitedOwner={loadedJob?.invitedOwner?.name ?? null}
      canEdit={loaded.canEdit}
      codeReading={loaded.codeReading}
      approver={loaded.approver}
      link={reviewLink(query)}
      // Add a job moved here after its save (AIV-P1-481): "Job saved", once.
      saved={query['saved'] === '1'}
      // An approved job may be listed with its title and description as written: the approval preview quotes each line
      // that asks for a gender, an age, a marital status, a nationality or a photo (AIV-P1-773). A warning: nothing is
      // blocked.
      // The evidence reaches candidates with the approval (AIV-P1-781), except a client's job's, so its lines are read too.
      flagged={
        header
          ? [
              ...listedLines(header.job.title, header.job.description, header.job.clientId !== null),
              ...(header.job.clientId === null
                ? protectedLines((deciding?.competencies ?? []).map((c) => c.evidenceExpected).join('\n'))
                : []),
            ]
          : []
      }
      listing={
        header
          ? approvalListing(header.job, deciding?.competencies ?? [], {
              autoListing: outboundOn(),
              workspaceName: membership?.workspaceName ?? '',
              clientName: loadedJob?.client ?? null,
              today: dayIn(new Date(), APPLICATIONS_TIME_ZONE),
            })
          : null
      }
      forClient={header ? header.job.clientId !== null : false}
      outbound={outboundOn()}
    />,
  );
}
