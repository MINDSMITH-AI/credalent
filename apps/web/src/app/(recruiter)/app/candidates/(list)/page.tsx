import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { buttonClassName, PageHeader } from '@credalent/ui';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { parseView } from '@/features/people/domain/viewParam.ts';
import { loadPeople } from '@/features/people/services/loadPeople.ts';
import { requireScreen } from '@/features/shell/services/request.ts';
import { screenMetadata } from '../../Placeholder.tsx';
import { AllPeopleClient } from './AllPeopleClient.tsx';
import { PeopleClient } from './PeopleClient.tsx';
import { ViewSwitchClient } from './ViewSwitchClient.tsx';

export const generateMetadata = screenMetadata('candidates');

// Candidates (all jobs), AIV-P1-048: admins and recruiters only (the screen's capability). Loading and error states:
// loading.tsx and error.tsx beside this page. The workspace comes from the request context, never the browser (ADR-005).
// "All people" (AIV-P2-139) is the same screen: its rows come from a server action as it opens and as a search runs, so
// only the live view loads data here.
export default async function CandidatesPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string | string[] }>;
}) {
  await requireScreen('candidates');
  const view = parseView((await searchParams).view);
  const data = view === 'live' ? await loadPeople() : null;
  if (view === 'live' && !data) notFound();
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return (
    <>
      <PageHeader
        title={t('shell.nav.candidates')}
        description={
          data
            ? t('people.description', { people: data.people.length, jobs: data.jobs.length })
            : t('people.descriptionAll')
        }
        actions={
          <Link href="/app/packs" className={buttonClassName('secondary')}>
            {t('shell.nav.packs')}
          </Link>
        }
      />
      {data ? (
        <PeopleClient data={data} show={<ViewSwitchClient value={view} />} />
      ) : (
        <AllPeopleClient show={<ViewSwitchClient value={view} />} />
      )}
    </>
  );
}
