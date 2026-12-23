// AIV-P2-172: the public page for the inbound API's one call, on the website's text-page pattern (the legal notices').
// Deviation: no artboard draws it. It reads no session and no data; the key in the example is a shell variable.
import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { Metadata } from 'next';
import { LegalPage } from '@/features/legal-pages/components/LegalPage.tsx';
import { policyLinks } from '@/features/marketing-home/domain/links.ts';
import { siteOrigin } from '@/server/seo';
import { ThemeControl } from '../../../ThemeControl.tsx';

// The origin in the example is read per request: the build has no environment of the deployment.
export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: t('apiDocs.title'), alternates: { canonical: '/developers/api' } };
}

/** When the description last changed. */
const UPDATED = '2026-12-23';
const ANSWERS = ['202', '401', '403', '404', '405', '409', '413', '415', '422', '429', '500'] as const;

export default async function ApiDocsPage() {
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  const request = [
    `curl -X POST ${siteOrigin()}/api/v1/jobs/JOB_ID/applications \\`,
    '  -H "Authorization: Bearer $CREDALENT_API_KEY" \\',
    '  -H "Idempotency-Key: application-0001" \\',
    '  -F "file=@cv.pdf"',
    '',
    '202 {"id":"0190d4a2-0000-7000-8000-000000000000"}',
  ].join('\n');
  return (
    <LegalPage
      labels={{
        wordmark: t('app.title'),
        home: t('home.nav.home'),
        menu: t('home.nav.menu'),
        nav: t('legal.nav'),
        footerNav: t('publicShell.footer.label'),
        // shortcut: the year is read from the system clock, as on the website.
        copyright: t('publicShell.footer.copyright', { year: new Date().getUTCFullYear() }),
        residency: t('publicShell.footer.residency'),
      }}
      nav={policyLinks.map(({ key }) => ({
        key,
        label: t(`publicShell.footer.${key}`),
        href: `/${key}`,
        current: false,
      }))}
      title={t('apiDocs.title')}
      updated={t('legal.updated', { date: new Date(UPDATED) })}
      sections={[
        { key: 'start', title: t('apiDocs.start.title'), body: t('apiDocs.start.body') },
        { key: 'request', title: t('apiDocs.request.title'), body: t('apiDocs.request.body'), code: request },
        {
          key: 'answers',
          title: t('apiDocs.answers.title'),
          body: t('apiDocs.answers.body'),
          items: ANSWERS.map((status) => t(`apiDocs.answers.${status}`)),
        },
        { key: 'limits', title: t('apiDocs.limits.title'), body: t('apiDocs.limits.body') },
      ]}
      themeControl={<ThemeControl />}
    />
  );
}
