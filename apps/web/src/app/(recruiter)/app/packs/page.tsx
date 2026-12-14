import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { PacksList } from '@/features/decision-pack/components/PacksList.tsx';
import { loadPacksList } from '@/features/decision-pack/services/loadPacksList.ts';
import { PageHeader } from '@credalent/ui';
import Link from 'next/link';
import { requireScreen } from '@/features/shell/services/request.ts';
import { screenMetadata } from '../Placeholder.tsx';

export const generateMetadata = screenMetadata('packs');

// Decision packs across jobs (AIV-P1-219). Loading and error states: loading.tsx and error.tsx beside this page. A
// recruiter section: requireScreen (in layout.tsx too, so the 404 status comes before loading.tsx streams) answers 404
// to a hiring owner or interviewer, and the decisions contract authorises each job again (`pack.view`).
// `?decision=waiting` lists only the packs awaiting a decision (the Value dashboard's "packs are waiting", AIV-P1-491).
// shortcut: no other filter, search or paging (a pilot workspace has a handful of packs); add them past a few dozen.
export default async function PacksPage({ searchParams }: { searchParams: Promise<{ decision?: string }> }) {
  await requireScreen('packs');
  const waiting = (await searchParams).decision === 'waiting';
  const [t, rows] = await Promise.all([getTranslations(defaultLocale, defaultTimeZone), loadPacksList()]);
  // No workspace: the recruiter layout shows the create-workspace page instead.
  if (!rows) return null;
  return (
    <>
      <PageHeader title={t('shell.nav.packs')} />
      {waiting && (
        <p className="mb-3 text-meta text-text-2">
          {t('packsList.waitingOnly')}{' '}
          <Link href="/app/packs" className="underline underline-offset-2">
            {t('packsList.allPacks')}
          </Link>
        </p>
      )}
      <PacksList view={{ status: 'ready', rows: waiting ? rows.filter((row) => row.waiting) : rows }} />
    </>
  );
}
