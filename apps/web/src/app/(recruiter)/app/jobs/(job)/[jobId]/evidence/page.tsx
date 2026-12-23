import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { Note } from '@credalent/ui';
import { featureState } from '@/server/features';
import { inActiveWorkspace } from '@/server/workspace';
import { notFound } from 'next/navigation';
import { loadAuthorshipChecks } from '@/features/evidence/services/loadAuthorshipChecks.ts';
import { loadFollowUpPolicy } from '@/features/evidence-requests/services/loadFollowUpPolicy.ts';
import { EvidenceAwaitingRubric } from '@/features/job-evidence/components/EvidenceMatrix.tsx';
import { loadJobEvidence } from '@/features/job-evidence/services/loadJobEvidence.ts';
import { outboundOn } from '@/server/notifications';
import { jobPageMetadata } from '../metadata.ts';
import { JobEvidence } from './JobEvidence.tsx';

export const generateMetadata = jobPageMetadata('evidence');

// This route also needs 'evidence.authorship', which is declared (src/featureRoutes.ts) and locks nothing: a score cites
// the authorship checks (ADR-023 point 14).
// The Evidence stage (AIV-P1-105). Loading and error states: loading.tsx and error.tsx beside this page. Assessment
// refuses interviewers and an ungranted job itself (the 403 page), not only the layout.
export default async function EvidencePage({ params }: PageProps<'/app/jobs/[jobId]/evidence'>) {
  const data = await loadJobEvidence((await params).jobId);
  // No workspace: the recruiter layout shows the create-workspace page instead.
  if (!data) return null;
  if (data === 'notFound') notFound();
  if (data.status === 'awaitingRubric') return <EvidenceAwaitingRubric />;
  // Off (the pilot), one drafted request is created by copied link and a bulk send is refused (AIV-P1-204).
  // The authorship checks load apart (AIV-P1-106): a failure shows the panel's own retry, not an error page.
  const authorship = await loadAuthorshipChecks(
    data.jobId,
    data.rows.map(({ personId, name, request }) => ({ personId, name, request })),
  );
  // AIV-P5-043: after `loadJobEvidence` authorised the page. A banner only: nothing shown is changed or hidden.
  const used = !!(await inActiveWorkspace((ctx) => featureState(ctx, 'evidence.checks')))?.value.lock;
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return (
    <>
      {used && (
        <Note tone="warn" lead={t('featureLock.quotaLead')} className="mb-4">
          {t('featureLock.quotaBanner')}
        </Note>
      )}
      <JobEvidence
        {...data}
        authorship={authorship}
        canSendEvidence={outboundOn()}
        followUpPolicy={await loadFollowUpPolicy()}
      />
    </>
  );
}
