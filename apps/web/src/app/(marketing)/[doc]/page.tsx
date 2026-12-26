import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { LegalPage } from '@/features/legal-pages/components/LegalPage.tsx';
import { connectorItems, isLegalDoc, legalDocs, legalUpdated } from '@/features/legal-pages/domain/documents.ts';
import { policyLinks } from '@/features/marketing-home/domain/links.ts';
import { env } from '@/server/env';
import { ThemeControl } from '../../ThemeControl.tsx';

// Only the three notices exist under this segment; every other address is the app's 404.
export const dynamicParams = false;
export const generateStaticParams = () => policyLinks.map(({ key }) => ({ doc: key }));

export async function generateMetadata({ params }: PageProps<'/[doc]'>): Promise<Metadata> {
  const { doc } = await params;
  if (!isLegalDoc(doc)) return {};
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: t(`legal.${doc}.title`), alternates: { canonical: `/${doc}` } };
}

// Public: Privacy, Terms and Contact (AIV-P1-492). They read no session and no candidate data.
export default async function LegalDocPage({ params }: PageProps<'/[doc]'>) {
  const { doc } = await params;
  if (!isLegalDoc(doc)) notFound();
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  // The contact address is the team inbox, set per environment; without it the page says to ask the hiring team (not set on Azure yet).
  const inbox = env().TEAM_INBOX;
  return (
    <LegalPage
      labels={{
        wordmark: t('app.title'),
        home: t('home.nav.home'),
        menu: t('home.nav.menu'),
        nav: t('legal.nav'),
        footerNav: t('publicShell.footer.label'),
        // shortcut: the year is read from the system clock, as on the website; take it from the Clock port when the web app has one.
        copyright: t('publicShell.footer.copyright', { year: new Date().getUTCFullYear() }),
        residency: t('publicShell.footer.residency'),
      }}
      nav={policyLinks.map(({ key }) => ({
        key,
        label: t(`publicShell.footer.${key}`),
        href: `/${key}`,
        current: key === doc,
      }))}
      title={t(`legal.${doc}.title`)}
      updated={t('legal.updated', { date: new Date(legalUpdated) })}
      sections={legalDocs[doc].map((key) => ({
        key,
        // The cast: the key is a doc's section, never another doc's; documents.test.ts checks every pair exists.
        title: t(`legal.${doc}.${key}.title` as 'legal.privacy.collect.title'),
        body: t(
          `legal.${doc}.${key}.${doc === 'contact' && key === 'general' && !inbox ? 'bodyNoInbox' : 'body'}` as 'legal.privacy.collect.body',
        ),
        items: key === 'connector' ? connectorItems.map((item) => t(`legal.privacy.connector.${item}`)) : undefined,
        mailto: doc === 'contact' && key === 'general' ? inbox : undefined,
      }))}
      themeControl={<ThemeControl />}
    />
  );
}
